import { describe, expect, it } from "vite-plus/test";

import {
  limitSectionEnd,
  sanitizePromptSuggestion,
  sanitizeThreadTitle,
} from "./textGenerationUtils.ts";

describe("sanitizeThreadTitle", () => {
  it.each([{ raw: '"Fix login redirect"', expected: "Fix login redirect" }])(
    "unwraps only a quote pair around the whole title: $raw",
    ({ raw, expected }) => {
      expect(sanitizeThreadTitle(raw)).toBe(expected);
    },
  );

  it("does not split a flag at the truncation point", () => {
    const prefix = "a".repeat(115);
    expect(sanitizeThreadTitle(`${prefix}🇺🇸 and more words`)).toBe(`${prefix}...`);
  });
});

describe("sanitizePromptSuggestion", () => {
  it("normalizes whitespace and unwraps surrounding quotes", () => {
    expect(sanitizePromptSuggestion('  "Run the tests\nand push"  ')).toBe(
      "Run the tests and push",
    );
  });

  it("unwraps nested and fenced JSON-formatted suggestions", () => {
    expect(sanitizePromptSuggestion('{"suggestion": "Did the Haiku switch actually save?"}')).toBe(
      "Did the Haiku switch actually save?",
    );
    expect(
      sanitizePromptSuggestion('```json\n{"suggestion": "Check the logs and confirm"}\n```'),
    ).toBe("Check the logs and confirm");
    expect(
      sanitizePromptSuggestion(
        JSON.stringify({ suggestion: JSON.stringify({ suggestion: "Ship the hotfix" }) }),
      ),
    ).toBe("Ship the hotfix");
  });

  it("drops placeholders, delegated task echoes, and overly long text", () => {
    expect(sanitizePromptSuggestion("none")).toBe("");
    expect(sanitizePromptSuggestion('{"suggestion": ""}')).toBe("");
    expect(sanitizePromptSuggestion("Delegated task: fix tests")).toBe("");
    expect(sanitizePromptSuggestion("a".repeat(201))).toBe("");
  });
});

describe("limitSectionEnd", () => {
  it("preserves the newest tail of a conversation and avoids splitting surrogate pairs", () => {
    const oldest = "a".repeat(40);
    const newest = "Assistant: PR #265 is already merged.";
    const limited = limitSectionEnd(`${oldest}😀${newest}`, newest.length + 1);
    expect(limited).toBe(`[earlier content truncated]\n\n${newest}`);
  });
});
