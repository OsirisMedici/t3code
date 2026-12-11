import { describe, expect, it } from "vite-plus/test";

import { sanitizePromptSuggestion, sanitizeThreadTitle } from "./textGenerationUtils.ts";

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

  it("drops placeholders, delegated task echoes, and overly long text", () => {
    expect(sanitizePromptSuggestion("none")).toBe("");
    expect(sanitizePromptSuggestion("Delegated task: fix tests")).toBe("");
    expect(sanitizePromptSuggestion("a".repeat(201))).toBe("");
  });
});
