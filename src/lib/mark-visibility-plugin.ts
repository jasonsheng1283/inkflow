// ============================================================
// P1-2 标记可见性 — 光标进入加粗/斜体/链接/行内代码/删除线时
// 在边界插入不可编辑的 Markdown 定界符装饰（Typora 近似）
// + Ctrl+\ 预览当前块源码（挂账方案②）
// ============================================================

import type { MilkdownPlugin } from "@milkdown/ctx";
import { $prose } from "@milkdown/kit/utils";
import { Plugin, PluginKey, type EditorState } from "@milkdown/prose/state";
import type { Mark, Node as ProseNode } from "@milkdown/prose/model";
import { Decoration, DecorationSet } from "@milkdown/prose/view";

const KEY = new PluginKey("inkflow-mark-visibility");

type DelimSpec = { open: string; close: (mark: Mark) => string };

const DELIMS: Record<string, DelimSpec> = {
  strong: { open: "**", close: () => "**" },
  emphasis: { open: "*", close: () => "*" },
  inlineCode: { open: "`", close: () => "`" },
  strike_through: { open: "~~", close: () => "~~" },
  link: {
    open: "[",
    close: (mark) => `](${String(mark.attrs.href ?? "")})`,
  },
};

function makeDelimEl(text: string, kind: "open" | "close"): HTMLElement {
  const el = document.createElement("span");
  el.className = `md-mark-delim md-mark-delim-${kind}`;
  el.textContent = text;
  el.contentEditable = "false";
  el.setAttribute("aria-hidden", "true");
  return el;
}

/** 在父 textblock 内找包含 pos、且 mark.eq 连续的区间 */
export function findMarkRange(
  doc: ProseNode,
  pos: number,
  typeName: string
): { from: number; to: number; mark: Mark } | null {
  const $pos = doc.resolve(pos);
  const mark = $pos.marks().find((m) => m.type.name === typeName);
  if (!mark || !$pos.parent.isTextblock) return null;

  const parentStart = $pos.start();
  const hits: { from: number; to: number }[] = [];
  $pos.parent.forEach((child, offset) => {
    if (!child.isText) return;
    const m = child.marks.find((x) => x.type.name === typeName && x.eq(mark));
    if (!m) return;
    hits.push({ from: parentStart + offset, to: parentStart + offset + child.nodeSize });
  });
  if (hits.length === 0) return null;

  // 合并连续段，取包含光标的那一段
  hits.sort((a, b) => a.from - b.from);
  let cur = { ...hits[0] };
  const merged: { from: number; to: number }[] = [];
  for (let i = 1; i < hits.length; i++) {
    if (hits[i].from <= cur.to) cur.to = Math.max(cur.to, hits[i].to);
    else {
      merged.push(cur);
      cur = { ...hits[i] };
    }
  }
  merged.push(cur);
  const hit = merged.find((r) => r.from <= pos && pos <= r.to);
  if (!hit) return null;
  return { from: hit.from, to: hit.to, mark };
}

export function buildMarkVisibilityDecorations(state: EditorState): DecorationSet | null {
  const { selection } = state;
  // 仅光标态（空选区）触发，避免划词时干扰
  if (!selection.empty) return null;
  const pos = selection.from;
  const $pos = state.doc.resolve(pos);
  if (!$pos.parent.isTextblock) return null;
  // 代码块内不显示
  if ($pos.parent.type.name === "code_block") return null;

  const decos: ReturnType<typeof Decoration.widget>[] = [];
  const activeNames = new Set($pos.marks().map((m) => m.type.name));

  for (const typeName of Object.keys(DELIMS)) {
    if (!activeNames.has(typeName)) continue;
    const range = findMarkRange(state.doc, pos, typeName);
    if (!range) continue;
    const spec = DELIMS[typeName];
    const open = spec.open;
    const close = spec.close(range.mark);
    decos.push(
      Decoration.widget(
        range.from,
        () => makeDelimEl(open, "open"),
        { side: -1, key: `mv-open-${typeName}-${range.from}` }
      ),
      Decoration.widget(
        range.to,
        () => makeDelimEl(close, "close"),
        { side: 1, key: `mv-close-${typeName}-${range.to}` }
      ),
      Decoration.inline(range.from, range.to, { class: "md-mark-active" })
    );
  }

  if (decos.length === 0) return null;
  return DecorationSet.create(state.doc, decos);
}

/** 当前光标所在块的纯文本（近似源码预览；含标题前缀） */
export function getBlockSourceApprox(state: EditorState): string | null {
  const { $from } = state.selection;
  if (!$from.parent.isTextblock) return null;
  const node = $from.parent;
  const text = node.textContent;
  if (node.type.name === "heading") {
    const level = Number(node.attrs.level ?? 1);
    return `${"#".repeat(Math.min(6, Math.max(1, level)))} ${text}`;
  }
  if (node.type.name === "code_block") {
    const lang = String(node.attrs.language ?? "");
    return `\`\`\`${lang}\n${text}\n\`\`\``;
  }
  if (node.type.name === "blockquote") {
    return text
      .split("\n")
      .map((l) => `> ${l}`)
      .join("\n");
  }
  // 列表项：尽量还原标记
  if (node.type.name === "list_item" || $from.node(-1)?.type.name === "list_item") {
    const parentList = $from.node(-1)?.type.name === "list_item" ? $from.node(-2) : $from.node(-1);
    const ordered = parentList?.type.name === "ordered_list";
    return ordered ? `1. ${text}` : `- ${text}`;
  }
  return text;
}

export const markVisibilityPlugin: MilkdownPlugin = $prose(
  () =>
    new Plugin({
      key: KEY,
      props: {
        decorations(state) {
          return buildMarkVisibilityDecorations(state);
        },
      },
    })
) as unknown as MilkdownPlugin;
