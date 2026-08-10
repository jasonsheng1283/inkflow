import { describe, expect, it } from "vitest";
import { Schema } from "@milkdown/prose/model";
import { EditorState } from "@milkdown/prose/state";
import {
  applySiblingReorder,
  applyTopLevelReorder,
  collectHandleTargets,
  resolveDropIndex,
  siblingBoundsAt,
  topLevelBounds,
} from "./block-drag-plugin";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: {
      content: "inline*",
      group: "block",
      toDOM: () => ["p", 0],
      parseDOM: [{ tag: "p" }],
    },
    bullet_list: {
      content: "list_item+",
      group: "block",
      toDOM: () => ["ul", 0],
      parseDOM: [{ tag: "ul" }],
    },
    list_item: {
      content: "paragraph block*",
      toDOM: () => ["li", 0],
      parseDOM: [{ tag: "li" }],
    },
    text: { group: "inline" },
  },
});

function para(text: string) {
  return schema.node("paragraph", null, [schema.text(text)]);
}

function docOf(...texts: string[]) {
  return schema.node(
    "doc",
    null,
    texts.map((t) => para(t))
  );
}

function docWithList(...items: string[]) {
  const list = schema.node(
    "bullet_list",
    null,
    items.map((t) => schema.node("list_item", null, [para(t)]))
  );
  return schema.node("doc", null, [para("before"), list, para("after")]);
}

describe("block-drag reorder", () => {
  it("lists top-level bounds", () => {
    const doc = docOf("a", "b", "c");
    const b = topLevelBounds(doc);
    expect(b).toHaveLength(3);
    expect(b[0].pos).toBe(0);
    expect(b[1].pos).toBe(b[0].size);
  });

  it("resolveDropIndex by midpoints", () => {
    const doc = docOf("aa", "bb");
    const b = topLevelBounds(doc);
    expect(resolveDropIndex(b, b[0].pos)).toBe(0);
    expect(resolveDropIndex(b, b[0].pos + b[0].size - 1)).toBe(1);
  });

  it("moves first block to end", () => {
    const state = EditorState.create({ doc: docOf("a", "b", "c"), schema });
    const tr = applyTopLevelReorder(state, 0, 3);
    expect(tr).not.toBeNull();
    const texts: string[] = [];
    tr!.doc.forEach((n) => texts.push(n.textContent));
    expect(texts).toEqual(["b", "c", "a"]);
  });

  it("moves last block to start", () => {
    const state = EditorState.create({ doc: docOf("a", "b", "c"), schema });
    const tr = applyTopLevelReorder(state, 2, 0);
    expect(tr).not.toBeNull();
    const texts: string[] = [];
    tr!.doc.forEach((n) => texts.push(n.textContent));
    expect(texts).toEqual(["c", "a", "b"]);
  });

  it("no-op when dropping on self", () => {
    const state = EditorState.create({ doc: docOf("a", "b"), schema });
    expect(applyTopLevelReorder(state, 1, 1)).toBeNull();
    expect(applyTopLevelReorder(state, 1, 2)).toBeNull();
  });
});

describe("list_item sibling reorder", () => {
  it("collectHandleTargets uses list items not whole list", () => {
    const doc = docWithList("x", "y");
    const targets = collectHandleTargets(doc);
    const kinds = targets.map((t) => t.node.type.name);
    expect(kinds).toEqual(["paragraph", "list_item", "list_item", "paragraph"]);
    expect(targets.filter((t) => t.containerPos !== null)).toHaveLength(2);
  });

  it("reorders items inside the list", () => {
    const doc = docWithList("a", "b", "c");
    const state = EditorState.create({ doc, schema });
    // list is second top-level child
    let listPos = 0;
    state.doc.forEach((n, pos) => {
      if (n.type.name === "bullet_list") listPos = pos;
    });
    const bounds = siblingBoundsAt(state.doc, listPos);
    expect(bounds).toHaveLength(3);

    const tr = applySiblingReorder(state, listPos, 0, 3);
    expect(tr).not.toBeNull();
    const list = tr!.doc.nodeAt(listPos)!;
    const texts: string[] = [];
    list.forEach((item) => texts.push(item.textContent));
    expect(texts).toEqual(["b", "c", "a"]);
  });

  it("collectHandleTargets includes nested list items", () => {
    const nested = schema.node("bullet_list", null, [
      schema.node("list_item", null, [para("n1")]),
      schema.node("list_item", null, [para("n2")]),
    ]);
    const outer = schema.node("bullet_list", null, [
      schema.node("list_item", null, [para("o1"), nested]),
      schema.node("list_item", null, [para("o2")]),
    ]);
    const doc = schema.node("doc", null, [outer]);
    const targets = collectHandleTargets(doc);
    const items = targets.filter((t) => t.node.type.name === "list_item");
    expect(items).toHaveLength(4); // o1, n1, n2, o2
    const nestedOnly = items.filter((t) => {
      const parent = doc.nodeAt(t.containerPos!);
      return parent?.type.name === "bullet_list" && t.containerPos !== 0;
    });
    // nested list is inside first item; its containerPos !== 0
    expect(items.some((t) => t.node.textContent === "n1")).toBe(true);
    expect(items.some((t) => t.node.textContent === "n2")).toBe(true);
    expect(nestedOnly.length).toBeGreaterThanOrEqual(2);
  });
});
