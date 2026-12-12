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
const MAX_USER_MESSAGE_CHARS = 1_200;
const MAX_ASSISTANT_MESSAGE_CHARS = 2_200;
const ASSISTANT_HEAD_CHARS = 400;

function trimConversationMessage(role: "user" | "assistant", text: string): string {
  const trimmed = text.trim();
  if (role === "user") {
    return trimmed.length <= MAX_USER_MESSAGE_CHARS
      ? trimmed
      : `${trimmed.slice(0, MAX_USER_MESSAGE_CHARS)}...`;
  }
  if (trimmed.length <= MAX_ASSISTANT_MESSAGE_CHARS) {
    return trimmed;
  }
  // Closing questions and offered next steps usually live at the end of assistant replies.
  const tailChars = MAX_ASSISTANT_MESSAGE_CHARS - ASSISTANT_HEAD_CHARS - 8;
  return `${trimmed.slice(0, ASSISTANT_HEAD_CHARS)}\n[...]\n${trimmed.slice(-tailChars)}`;
}

export function formatPromptSuggestionConversation(
  messages: ReadonlyArray<
    Pick<OrchestrationV2ConversationMessage, "role" | "text" | "attachments" | "streaming">
  >,
): {
  readonly conversation: string;
  readonly lastUserMessage:
    | Pick<OrchestrationV2ConversationMessage, "text" | "attachments">
    | undefined;
} {
  const settled = messages.filter(
    (message): message is typeof message & { readonly role: "user" | "assistant" } =>
      !message.streaming && (message.role === "user" || message.role === "assistant"),
  );
  const recent = settled.slice(-MAX_RECENT_MESSAGES);
  const lastUserMessage = [...recent].reverse().find((message) => message.role === "user");
  const lines: Array<string> = [];
  for (const message of recent) {
    const body = trimConversationMessage(message.role, message.text);
    const attachmentNote =
      message.attachments.length > 0
        ? `[${message.attachments.length} attachment${message.attachments.length === 1 ? "" : "s"}]`
        : "";
    const content = [body, attachmentNote].filter((part) => part.length > 0).join(" ");
    if (content.length === 0) continue;
    lines.push(`${message.role === "user" ? "User" : "Assistant"}: ${content}`);
  }
  return {
    conversation: lines.join("\n\n"),
    lastUserMessage,
  };
}
