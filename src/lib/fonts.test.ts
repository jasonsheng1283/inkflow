import { describe, expect, it } from "vitest";
import {
  BODY_FONT_STACKS,
  CODE_FONT_STACKS,
  applyFontSettings,
  isBodyFont,
  isCodeFont,
} from "./fonts";

function makeStyle() {
  const props = new Map<string, string>();
  return {
    props,
    setProperty: (name: string, value: string) => {
      props.set(name, value);
    },
    removeProperty: (name: string) => {
      const prev = props.get(name) ?? "";
      props.delete(name);
      return prev;
    },
  };
}

describe("applyFontSettings", () => {
  it("default 不写内联变量（观感 = tokens.css）", () => {
    const style = makeStyle();
    style.setProperty("--font-serif", "should-be-cleared");
    style.setProperty("--font-mono", "should-be-cleared");
    applyFontSettings("default", "default", style);
    expect(style.props.has("--font-serif")).toBe(false);
    expect(style.props.has("--font-mono")).toBe(false);
  });

  it("未知值回落到 default", () => {
    const style = makeStyle();
    applyFontSettings("comic-sans", "wingdings", style);
    expect(style.props.has("--font-serif")).toBe(false);
    expect(style.props.has("--font-mono")).toBe(false);
  });

  it("非 default 才覆盖对应 CSS 变量，且不碰 --font-ui", () => {
    const style = makeStyle();
    applyFontSettings("georgia", "cascadia", style);
    expect(style.props.get("--font-serif")).toBe(BODY_FONT_STACKS.georgia);
    expect(style.props.get("--font-mono")).toBe(CODE_FONT_STACKS.cascadia);
    expect(style.props.has("--font-ui")).toBe(false);
  });
});

describe("font id guards", () => {
  it("只接受已知 id", () => {
    expect(isBodyFont("default")).toBe(true);
    expect(isBodyFont("system")).toBe(true);
    expect(isBodyFont("")).toBe(false);
    expect(isCodeFont("cascadia")).toBe(true);
    expect(isCodeFont("jetbrains")).toBe(false);
  });
});
