// ============================================================
// R2 块拖拽排序 — 顶层块 + 列表项（含嵌套列表）同级拖拽重排
// 列表：手柄挂在 list_item 上（不拖整表）；其它顶层块仍整块拖
// ============================================================

import type { MilkdownPlugin } from "@milkdown/ctx";
import { $prose } from "@milkdown/kit/utils";
import type { Node as ProseNode } from "@milkdown/prose/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@milkdown/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/prose/view";

import { tt } from "../i18n";
const KEY = new PluginKey<DragPluginState>("inkflow-block-drag");

export type SiblingBound = { index: number; pos: number; size: number };

type DragPluginState = {
  /** null = doc 顶层；否则为列表等容器节点起始 pos */
  containerPos: number | null;
  fromIndex: number;
  fromPos: number;
  size: number;
  dropIndex: number;
} | null;

const TYPE_LABEL: Record<string, string> = {
  paragraph: "blockTypes.paragraph",
  heading: "blockTypes.heading",
  blockquote: "blockTypes.quote",
  bullet_list: "blockTypes.unorderedList",
  ordered_list: "blockTypes.orderedList",
  list_item: "blockTypes.listItem",
  code_block: "blockTypes.codeBlock",
  fence: "blockTypes.codeBlock",
  table: "blockTypes.table",
  hr: "blockTypes.divider",
  horizontal_rule: "blockTypes.divider",
  image: "blockTypes.image",
};

const LIST_TYPES = new Set(["bullet_list", "ordered_list"]);

export function blockTypeLabel(node: ProseNode): string {
  if (node.type.name === "heading") {
    const level = Number(node.attrs.level ?? 1);
    return `${tt("blockTypes.heading")} ${level}`;
  }
  return tt(TYPE_LABEL[node.type.name] ?? "blockTypes.paragraph");
}

/** 容器子节点边界；containerPos=null 表示 doc */
export function siblingBoundsAt(doc: ProseNode, containerPos: number | null): SiblingBound[] {
  const out: SiblingBound[] = [];
  if (containerPos === null) {
    doc.forEach((node, pos, index) => {
      out.push({ index, pos, size: node.nodeSize });
    });
    return out;
  }
  const container = doc.nodeAt(containerPos);
  if (!container) return out;
  const start = containerPos + 1;
  container.forEach((node, offset, index) => {
    out.push({ index, pos: start + offset, size: node.nodeSize });
  });
  return out;
}

/** @deprecated 兼容旧测试名 */
export function topLevelBounds(doc: ProseNode): SiblingBound[] {
  return siblingBoundsAt(doc, null);
}

/** 根据绝对位置，决定插入到哪个兄弟下标之前（0..n） */
export function resolveDropIndex(bounds: SiblingBound[], pos: number): number {
  for (let i = 0; i < bounds.length; i++) {
    const mid = bounds[i].pos + bounds[i].size / 2;
    if (pos < mid) return i;
  }
  return bounds.length;
}

/**
 * 将 fromIndex 兄弟移到 toIndex 之前。
 * toIndex === fromIndex 或 fromIndex+1 为空操作。
 */
export function applySiblingReorder(
  state: EditorState,
  containerPos: number | null,
  fromIndex: number,
  toIndex: number
): Transaction | null {
  const bounds = siblingBoundsAt(state.doc, containerPos);
  if (fromIndex < 0 || fromIndex >= bounds.length) return null;
  if (toIndex < 0 || toIndex > bounds.length) return null;
  if (toIndex === fromIndex || toIndex === fromIndex + 1) return null;

  const { pos, size } = bounds[fromIndex];
  const node = state.doc.nodeAt(pos);
  if (!node) return null;

  let contentEnd: number;
  if (containerPos === null) {
    contentEnd = state.doc.content.size;
  } else {
    const container = state.doc.nodeAt(containerPos);
    if (!container) return null;
    contentEnd = containerPos + 1 + container.content.size;
  }

  let insertPos = toIndex >= bounds.length ? contentEnd : bounds[toIndex].pos;

  let tr = state.tr.delete(pos, pos + size);
  if (insertPos > pos) insertPos -= size;
  tr = tr.insert(insertPos, node);
  return tr.scrollIntoView();
}

/** @deprecated 兼容旧测试 */
export function applyTopLevelReorder(
  state: EditorState,
  fromIndex: number,
  toIndex: number
): Transaction | null {
  return applySiblingReorder(state, null, fromIndex, toIndex);
}

type HandleTarget = {
  pos: number;
  node: ProseNode;
  containerPos: number | null;
};

/** 收集某列表内所有 list_item 手柄（含嵌套子列表） */
function collectListItemTargets(
  list: ProseNode,
  listPos: number,
  out: HandleTarget[]
): void {
  list.forEach((child, offset) => {
    if (child.type.name !== "list_item") return;
    const itemPos = listPos + 1 + offset;
    out.push({ pos: itemPos, node: child, containerPos: listPos });
    // list_item 内可能还有嵌套 bullet_list / ordered_list
    child.forEach((block, blockOffset) => {
      if (!LIST_TYPES.has(block.type.name)) return;
      const nestedPos = itemPos + 1 + blockOffset;
      collectListItemTargets(block, nestedPos, out);
    });
  });
}

/** 顶层非列表整块；列表（含嵌套）落到各 list_item；代码块不挂手柄以免污染 contentDOM */
export function collectHandleTargets(doc: ProseNode): HandleTarget[] {
  const out: HandleTarget[] = [];
  doc.forEach((node, pos) => {
    if (LIST_TYPES.has(node.type.name)) {
      collectListItemTargets(node, pos, out);
      return;
    }
    // code_block / 公式块：拖拽手柄 widget 会进 contentDOM，干扰 Mermaid 等 NodeView
    if (node.type.name === "code_block" || node.type.name === "math_block") return;
    out.push({ pos, node, containerPos: null });
  });
  return out;
}

function makeHandle(pos: number, containerPos: number | null, label: string): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "block-drag-handle";
  el.title = `${label} · 拖拽排序`;
  el.setAttribute("aria-label", `拖拽${label}`);
  el.dataset.blockPos = String(pos);
  el.dataset.containerPos = containerPos === null ? "" : String(containerPos);
  el.contentEditable = "false";
  el.tabIndex = -1;
  el.innerHTML = `<span aria-hidden="true">⋮⋮</span>`;
  return el;
}

function makeDropLine(): HTMLElement {
  const el = document.createElement("div");
  el.className = "block-drop-indicator";
  el.contentEditable = "false";
  return el;
}

function buildDecorations(state: EditorState, drag: DragPluginState): DecorationSet {
  const decos: ReturnType<typeof Decoration.widget>[] = [];
  const targets = collectHandleTargets(state.doc);

  for (const t of targets) {
    if (drag && drag.fromPos === t.pos) {
      decos.push(
        Decoration.node(t.pos, t.pos + t.node.nodeSize, { class: "block-drag-source" })
      );
    }
    decos.push(
      Decoration.widget(
        t.pos + 1,
        () => makeHandle(t.pos, t.containerPos, blockTypeLabel(t.node)),
        { side: -1, key: `bh-${t.pos}` }
      )
    );
  }

  if (drag) {
    const bounds = siblingBoundsAt(state.doc, drag.containerPos);
    let insertPos: number;
    if (drag.dropIndex >= bounds.length) {
      if (drag.containerPos === null) insertPos = state.doc.content.size;
      else {
        const c = state.doc.nodeAt(drag.containerPos);
        insertPos = c ? drag.containerPos + 1 + c.content.size : state.doc.content.size;
      }
    } else if (drag.dropIndex <= 0) insertPos = bounds[0]?.pos ?? 0;
    else insertPos = bounds[drag.dropIndex]?.pos ?? 0;

    decos.push(
      Decoration.widget(insertPos, () => makeDropLine(), {
        side: -1,
        key: `drop-${insertPos}`,
      })
    );
  }

  return DecorationSet.create(state.doc, decos);
}

function startDrag(
  view: EditorView,
  blockPos: number,
  containerPos: number | null,
  event: MouseEvent
) {
  const bounds = siblingBoundsAt(view.state.doc, containerPos);
  const hit = bounds.find((b) => b.pos === blockPos);
  if (!hit) return;

  const drag: DragPluginState = {
    containerPos,
    fromIndex: hit.index,
    fromPos: hit.pos,
    size: hit.size,
    dropIndex: hit.index,
  };
  view.dispatch(view.state.tr.setMeta(KEY, drag));

  const onMove = (e: MouseEvent) => {
    const coords = view.posAtCoords({ left: e.clientX, top: e.clientY });
    if (!coords) return;
    const cur = KEY.getState(view.state);
    if (!cur) return;
    const nextBounds = siblingBoundsAt(view.state.doc, cur.containerPos);
    const dropIndex = resolveDropIndex(nextBounds, coords.pos);
    if (cur.dropIndex === dropIndex) return;
    view.dispatch(view.state.tr.setMeta(KEY, { ...cur, dropIndex }));
  };

  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
    const cur = KEY.getState(view.state);
    view.dispatch(view.state.tr.setMeta(KEY, null));
    if (!cur) return;
    const tr = applySiblingReorder(
      view.state,
      cur.containerPos,
      cur.fromIndex,
      cur.dropIndex
    );
    if (tr) view.dispatch(tr);
  };

  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
  event.preventDefault();
}

export const blockDragPlugin: MilkdownPlugin = $prose(
  () =>
    new Plugin({
      key: KEY,
      state: {
        init: () => null as DragPluginState,
        apply(tr, value) {
          const meta = tr.getMeta(KEY);
          if (meta !== undefined) return meta as DragPluginState;
          if (tr.docChanged) return null;
          return value;
        },
      },
      props: {
        decorations(state) {
          return buildDecorations(state, KEY.getState(state) ?? null);
        },
        handleDOMEvents: {
          mousedown(view, event) {
            const t = event.target as HTMLElement | null;
            const handle = t?.closest?.(".block-drag-handle") as HTMLElement | null;
            if (!handle) return false;
            const pos = Number(handle.dataset.blockPos);
            if (!Number.isFinite(pos)) return false;
            const raw = handle.dataset.containerPos;
            const containerPos =
              raw === undefined || raw === "" ? null : Number(raw);
            if (containerPos !== null && !Number.isFinite(containerPos)) return false;
            startDrag(view, pos, containerPos, event);
            return true;
          },
        },
      },
    })
) as unknown as MilkdownPlugin;
