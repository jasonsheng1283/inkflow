import { Schema } from "@milkdown/prose/model";
import { EditorState, TextSelection } from "@milkdown/prose/state";
import { buildMarkVisibilityDecorations, findMarkRange } from "./mark-visibility-plugin";
import { describe, expect, it } from "vitest";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "inline*", group: "block", parseDOM: [{ tag: "p" }], toDOM: () => ["p", 0] },
    text: { group: "inline" },
  },
  marks: {
    strong: { parseDOM: [{ tag: "strong" }], toDOM: () => ["strong", 0] },
    emphasis: { parseDOM: [{ tag: "em" }], toDOM: () => ["em", 0] },
    link: {
      attrs: { href: {} },
      parseDOM: [{ tag: "a[href]", getAttrs: (d) => ({ href: (d as HTMLElement).getAttribute("href") }) }],
      toDOM: (m) => ["a", { href: m.attrs.href }, 0],
    },
  },
});

function stateWith(doc: ReturnType<typeof schema.node>, pos: number) {
  return EditorState.create({
    doc,
    selection: TextSelection.create(doc, pos),
    schema,
  });
}

describe("findMarkRange", () => {
  it("finds contiguous strong range", () => {
    const strong = schema.marks.strong.create();
    const p = schema.node("paragraph", null, [
      schema.text("aa"),
      schema.text("bold", [strong]),
      schema.text("bb"),
    ]);
    const doc = schema.node("doc", null, [p]);
    // pos inside "bold": paragraph starts at 1, "aa"=2 chars → bold from 3
    const range = findMarkRange(doc, 4, "strong");
    expect(range).not.toBeNull();
    expect(range!.from).toBe(3);
    expect(range!.to).toBe(7);
  });
});

describe("buildMarkVisibilityDecorations", () => {
  it("returns decorations when cursor inside strong", () => {
    const strong = schema.marks.strong.create();
    const p = schema.node("paragraph", null, [schema.text("bold", [strong])]);
    const doc = schema.node("doc", null, [p]);
    const state = stateWith(doc, 2);
    const set = buildMarkVisibilityDecorations(state);
    expect(set).not.toBeNull();
    expect(set!.find().length).toBeGreaterThan(0);
  });

  it("returns null when cursor outside marks", () => {
    const strong = schema.marks.strong.create();
    const p = schema.node("paragraph", null, [
      schema.text("plain"),
      schema.text("X", [strong]),
    ]);
    const doc = schema.node("doc", null, [p]);
    const state = stateWith(doc, 2); // in "plain"
    expect(buildMarkVisibilityDecorations(state)).toBeNull();
  });
});
