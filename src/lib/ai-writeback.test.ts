import { describe, expect, it } from "vitest";
import { unwrapAiMarkdown } from "./ai-writeback";

describe("unwrapAiMarkdown", () => {
  it("unwraps markdown fences", () => {
    expect(unwrapAiMarkdown("```markdown\n# Hi\n\nbody\n```")).toBe("# Hi\n\nbody");
  });

  it("leaves plain text", () => {
    expect(unwrapAiMarkdown("# Hi")).toBe("# Hi");
  });
});
