import { describe, expect, it } from "vitest";
import { normalizeNewFileName } from "../lib/new-file";

describe("normalizeNewFileName", () => {
  it("appends .md when missing", () => {
    expect(normalizeNewFileName("笔记")).toBe("笔记.md");
  });

  it("keeps existing .md", () => {
    expect(normalizeNewFileName("a.md")).toBe("a.md");
  });

  it("strips path separators and illegal chars", () => {
    expect(normalizeNewFileName(`a/b:c*.md`)).toBe("a-b-c-.md");
  });

  it("falls back when empty", () => {
    expect(normalizeNewFileName("   ")).toBe("Untitled document.md");
  });
});
