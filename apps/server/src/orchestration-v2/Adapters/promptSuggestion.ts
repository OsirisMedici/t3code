import * as DateTime from "effect/DateTime";
import type { OrchestrationV2ConversationMessage } from "@t3tools/contracts";
import type { ProviderAdapterV2TurnInput } from "@t3tools/provider-core/server/ProviderAdapter";

// Accepting a suggestion inserts only text, so repeating this prompt drops its attachments.
export function repeatsAttachmentPrompt(
  turn: Pick<ProviderAdapterV2TurnInput, "message" | "inlineContextLength">,
  suggestion: string,
): boolean {
  return (
    turn.message.attachments.length > 0 &&
    turn.message.text.slice(turn.inlineContextLength).trim().toLowerCase() ===
      suggestion.toLowerCase()
  );
}

const MAX_RECENT_MESSAGES = 6;
const MAX_CONVERSATION_CHARS = 5_800;
const MAX_USER_MESSAGE_CHARS = 1_200;
const MAX_ASSISTANT_MESSAGE_CHARS = 2_200;
const ASSISTANT_HEAD_CHARS = 400;

function sliceSafePrefix(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  const last = value.charCodeAt(maxChars - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? maxChars - 1 : maxChars);
}

function sliceSafeSuffix(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  const start = value.length - maxChars;
  const first = value.charCodeAt(start);
  return value.slice(first >= 0xdc00 && first <= 0xdfff ? start + 1 : start);
}

function trimConversationMessage(role: "user" | "assistant", text: string): string {
  const trimmed = text.trim();
  if (role === "user") {
    return trimmed.length <= MAX_USER_MESSAGE_CHARS
      ? trimmed
      : `${sliceSafePrefix(trimmed, MAX_USER_MESSAGE_CHARS)}...`;
  }
  if (trimmed.length <= MAX_ASSISTANT_MESSAGE_CHARS) {
    return trimmed;
  }
  // Closing questions and offered next steps usually live at the end of assistant replies.
  const tailChars = MAX_ASSISTANT_MESSAGE_CHARS - ASSISTANT_HEAD_CHARS - 8;
  return `${sliceSafePrefix(trimmed, ASSISTANT_HEAD_CHARS)}\n[...]\n${sliceSafeSuffix(trimmed, tailChars)}`;
}

type PromptSuggestionConversationMessage = Pick<
  OrchestrationV2ConversationMessage,
  "role" | "text" | "attachments" | "streaming" | "createdAt"
> &
  Partial<
    Pick<
      OrchestrationV2ConversationMessage,
      "createdBy" | "delegatedCompletion" | "notification" | "idleCompaction" | "workflowScript"
    >
  >;

export function formatPromptSuggestionConversation(
  messages: ReadonlyArray<PromptSuggestionConversationMessage>,
): {
  readonly conversation: string;
  readonly lastUserMessage:
    | Pick<OrchestrationV2ConversationMessage, "text" | "attachments">
    | undefined;
} {
  const eligible = messages
    .filter(
      (message): message is typeof message & { readonly role: "user" | "assistant" } =>
        !message.streaming &&
        (message.role === "assistant" ||
          (message.role === "user" &&
            (message.createdBy === undefined || message.createdBy === "user") &&
            message.delegatedCompletion === undefined &&
            message.notification === undefined &&
            message.idleCompaction === undefined &&
            message.workflowScript !== true)),
    )
    // ProjectionStore sorts messages lacking turn items (such as synthetic wakes) after real turns.
    .toSorted(
      (left, right) =>
        DateTime.toEpochMillis(left.createdAt) - DateTime.toEpochMillis(right.createdAt),
    );
  const lastUserMessage = eligible.findLast((message) => message.role === "user");
  const reversedLines: Array<string> = [];
  let totalChars = 0;
  for (
    let index = eligible.length - 1;
    index >= 0 && reversedLines.length < MAX_RECENT_MESSAGES;
    index -= 1
  ) {
    const message = eligible[index]!;
    const body = trimConversationMessage(message.role, message.text);
    const attachmentNote =
      message.attachments.length > 0
        ? `[${message.attachments.length} attachment${message.attachments.length === 1 ? "" : "s"}]`
        : "";
    const content = [body, attachmentNote].filter((part) => part.length > 0).join(" ");
    if (content.length === 0) continue;
    const line = `${message.role === "user" ? "User" : "Assistant"}: ${content}`;
    const separatorChars = reversedLines.length > 0 ? 2 : 0;
    if (
      reversedLines.length > 0 &&
      totalChars + separatorChars + line.length > MAX_CONVERSATION_CHARS
    ) {
      break;
    }
    reversedLines.push(line);
    totalChars += separatorChars + line.length;
  }
  return {
    conversation: reversedLines.reverse().join("\n\n"),
    lastUserMessage,
  };
}
