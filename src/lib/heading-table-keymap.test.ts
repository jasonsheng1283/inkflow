// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { Schema } from "@milkdown/prose/model";
import { EditorState, TextSelection } from "@milkdown/prose/state";
import { Editor, rootCtx, defaultValueCtx, editorViewCtx, serializerCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import {
  emptyHeadingBackspace,
  headingTableKeymapPlugin,
  insertTableCellHardbreak,
  isHeadingTrulyEmpty,
  isInTableCell,
} from "./heading-table-keymap";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: {
      content: "inline*",
      group: "block",
      parseDOM: [{ tag: "p" }],
      toDOM: () => ["p", 0],
    },
    heading: {
      content: "inline*",
      group: "block",
      attrs: { level: { default: 1 }, id: { default: "" } },
      parseDOM: [
        { tag: "h1", attrs: { level: 1 } },
        { tag: "h2", attrs: { level: 2 } },
        { tag: "h3", attrs: { level: 3 } },
        { tag: "h4", attrs: { level: 4 } },
      ],
      toDOM: (n) => [`h${n.attrs.level}`, 0],
    },
    hardbreak: { inline: true, group: "inline", selectable: false, toDOM: () => ["br"] },
    text: { group: "inline" },
  },
});

function heading(level: number, text?: string) {
  const content = text === undefined ? undefined : [schema.text(text)];
  return schema.node("heading", { level, id: "" }, content);
}

function para(text?: string) {
  return schema.node("paragraph", null, text ? [schema.text(text)] : undefined);
}

function stateAt(doc: ReturnType<typeof schema.node>, pos: number) {
  return EditorState.create({
    doc,
    selection: TextSelection.create(doc, pos),
    schema,
  });
}

function apply(command: typeof emptyHeadingBackspace, state: EditorState): EditorState {
  let next = state;
  command(state, (tr) => {
    next = state.apply(tr);
  });
  return next;
}

function headingLevel(state: EditorState): number | null {
  const node = state.selection.$from.parent;
  return node.type.name === "heading" ? Number(node.attrs.level) : null;
}

describe("isHeadingTrulyEmpty", () => {
  it("content.size === 0 才算空", () => {
    expect(isHeadingTrulyEmpty(heading(4))).toBe(true);
    expect(isHeadingTrulyEmpty(heading(4, "x"))).toBe(false);
    expect(isHeadingTrulyEmpty(para())).toBe(false);
  });

  it("空格 / NBSP / ZWSP 算有内容，不降级", () => {
    expect(isHeadingTrulyEmpty(heading(4, " "))).toBe(false);
    expect(isHeadingTrulyEmpty(heading(4, "\u00a0"))).toBe(false);
    expect(isHeadingTrulyEmpty(heading(4, "\u200b"))).toBe(false);
  });
});

describe("emptyHeadingBackspace", () => {
  it("空 h4→h3→h2→h1→段落", () => {
    let state = stateAt(schema.node("doc", null, [heading(4)]), 1);
    expect(headingLevel(state)).toBe(4);

    state = apply(emptyHeadingBackspace, state);
    expect(headingLevel(state)).toBe(3);
    state = apply(emptyHeadingBackspace, state);
    expect(headingLevel(state)).toBe(2);
    state = apply(emptyHeadingBackspace, state);
    expect(headingLevel(state)).toBe(1);
    state = apply(emptyHeadingBackspace, state);
    expect(state.selection.$from.parent.type.name).toBe("paragraph");
  });

  it("有正文时不降级（文档开头无法 join，吞掉按键）", () => {
    const state = stateAt(schema.node("doc", null, [heading(4, "hello")]), 1);
    const next = apply(emptyHeadingBackspace, state);
    expect(headingLevel(next)).toBe(4);
    expect(next.doc.textContent).toBe("hello");
  });

  it("含空格 / 不可见字符时不降级", () => {
    for (const ch of [" ", "\u00a0", "\u200b"]) {
      const state = stateAt(schema.node("doc", null, [heading(4, ch)]), 1);
      const next = apply(emptyHeadingBackspace, state);
      expect(headingLevel(next)).toBe(4);
    }
  });

  it("光标不在块首时不处理（交给默认删字）", () => {
    const state = stateAt(schema.node("doc", null, [heading(3, "ab")]), 2);
    expect(emptyHeadingBackspace(state, undefined)).toBe(false);
  });
});

// ---- Milkdown 真机：空标题降级 + 表格 hardbreak 导出 ----

let editor: Editor | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  editor?.destroy();
  host?.remove();
  editor = null;
  host = null;
});

async function makeEditor(md: string) {
  host = document.createElement("div");
  document.body.appendChild(host);
  editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, host!);
      ctx.set(defaultValueCtx, md);
    })
    .use(commonmark)
    .use(gfm)
    .use(headingTableKeymapPlugin)
    .create();
  return editor;
}

function findNode(
  doc: EditorState["doc"],
  name: string
): { node: EditorState["doc"]; pos: number } | null {
  let found: { node: EditorState["doc"]; pos: number } | null = null;
  doc.descendants((node, pos) => {
    if (node.type.name === name) {
      found = { node, pos };
      return false;
    }
  });
  return found;
}

describe("Milkdown 空标题降级", () => {
  it("清空后的 h4 Backspace 降为 h3", async () => {
    const ed = await makeEditor("#### hello");
    const view = ed.action((ctx) => ctx.get(editorViewCtx));
    const hit = findNode(view.state.doc, "heading");
    expect(hit).not.toBeNull();
    expect(hit!.node.attrs.level).toBe(4);

    const from = hit!.pos + 1;
    const to = hit!.pos + hit!.node.nodeSize - 1;
    const tr = view.state.tr.delete(from, to);
    tr.setSelection(TextSelection.create(tr.doc, from));
    view.dispatch(tr);
    expect(isHeadingTrulyEmpty(view.state.selection.$from.parent)).toBe(true);

    emptyHeadingBackspace(view.state, (tr) => view.dispatch(tr));
    expect(view.state.selection.$from.parent.type.name).toBe("heading");
    expect(view.state.selection.$from.parent.attrs.level).toBe(3);
  });
});

describe("Milkdown 表格 Shift+Enter 软换行", () => {
  const TABLE = `| 列A | 列B |
| --- | --- |
| 1 | 2 |`;

  it("单元格内插入 hardbreak，GFM 导出仍是一行表格（不拆表）", async () => {
    const ed = await makeEditor(TABLE);
    const view = ed.action((ctx) => ctx.get(editorViewCtx));

    const cell = findNode(view.state.doc, "table_cell");
    expect(cell).not.toBeNull();
    const inner = cell!.pos + 2; // cell → paragraph → text
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, inner)));
    expect(isInTableCell(view.state.selection.$from)).toBe(true);

    const ok = insertTableCellHardbreak(view.state, (tr) => view.dispatch(tr));
    expect(ok).toBe(true);

    let sawBreak = false;
    view.state.doc.descendants((node) => {
      if (node.type.name === "hardbreak") sawBreak = true;
    });
    expect(sawBreak).toBe(true);

    const md = ed.action((ctx) => ctx.get(serializerCtx)(view.state.doc));
    const pipeRows = md.split("\n").filter((l) => l.includes("|"));
    expect(pipeRows.length).toBeGreaterThanOrEqual(3);
    // 不得把单元格换行写成破坏 GFM 表格的裸换行
    expect(md).toMatch(/\|[^\n]+\|[^\n]+\|/);
    expect(md.split("\n").some((l) => /^[^|\n]+$/.test(l.trim()) && l.includes("1"))).toBe(false);
  });

  it("非表格内 insertTableCellHardbreak 返回 false（不抢全局 Shift+Enter）", async () => {
    const ed = await makeEditor("hello");
    const view = ed.action((ctx) => ctx.get(editorViewCtx));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    expect(insertTableCellHardbreak(view.state, undefined)).toBe(false);
  });
});
