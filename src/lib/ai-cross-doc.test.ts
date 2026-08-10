import { describe, expect, it } from "vitest";
import {
  appendCrossDocContext,
  CROSS_DOC_CHARS,
  crossDocLabel,
  truncateDocContent,
} from "./ai-cross-doc";

describe("ai-cross-doc", () => {
  it("truncates long content", () => {
    const long = "x".repeat(CROSS_DOC_CHARS + 10);
    const out = truncateDocContent(long);
    expect(out.length).toBeLessThan(long.length);
    expect(out).toContain("truncated");
  });

  it("appends extra docs", () => {
    const out = appendCrossDocContext("主文", [{ name: "b.md", content: "BBB" }]);
    expect(out).toContain("主文");
    expect(out).toContain("Attached doc: b.md");
    expect(out).toContain("BBB");
  });

  it("labels cross-doc", () => {
    expect(crossDocLabel(0, "full context")).toBe("full context");
    expect(crossDocLabel(2, "full context")).toBe("full context + cross-doc×2");
  });
});
