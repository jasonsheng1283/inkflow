// ============================================================
// 0.9.2 批2：空标题 Backspace 逐级降 + 表格单元格 Shift+Enter 软换行
// 挂到 Milkdown KeymapManager（priority 100），压过 preset 默认链。
// ============================================================

import type { MilkdownPlugin } from "@milkdown/ctx";
import { $shortcut } from "@milkdown/kit/utils";
import { joinTextblockBackward, setBlockType } from "@milkdown/prose/commands";
import type { Node as ProseNode } from "@milkdown/prose/model";
import type { Command } from "@milkdown/prose/state";
import { TextSelection } from "@milkdown/prose/state";

const CELL_TYPES = new Set(["table_cell", "table_header"]);

/**
 * 空标题判定：仅 `content.size === 0` 算空。
 * 空格、NBSP、ZWSP 以及任何其它字符都算有内容 → Backspace 不降级（不误伤）。
 */
export function isHeadingTrulyEmpty(node: ProseNode): boolean {
  return node.type.name === "heading" && node.content.size === 0;
}

export function isInTableCell($from: { depth: number; node: (d: number) => ProseNode }): boolean {
  for (let d = $from.depth; d > 0; d--) {
    if (CELL_TYPES.has($from.node(d).type.name)) return true;
  }
  return false;
}

/** 空标题 Backspace：h6→…→h1→段落。有内容时不降级（避免 milkdown 自带 DowngradeHeading 误伤）。 */
export const emptyHeadingBackspace: Command = (state, dispatch) => {
  const { selection } = state;
  if (!selection.empty) return false;
  const { $from } = selection;
  const node = $from.parent;
  if (node.type.name !== "heading") return false;
  if ($from.parentOffset !== 0) return false;

  if (!isHeadingTrulyEmpty(node)) {
    if (joinTextblockBackward(state, dispatch)) return true;
    // 文档开头等无法 join 的情况：吞掉按键，不让 preset 把有内容的标题降级
    return true;
  }

  const nextLevel = Number(node.attrs.level) - 1;
  if (nextLevel >= 1) {
    dispatch?.(
      state.tr.setNodeMarkup($from.before(), undefined, {
        ...node.attrs,
        level: nextLevel,
      })
    );
    return true;
  }

  const paragraph = state.schema.nodes.paragraph;
  if (!paragraph) return false;
  return setBlockType(paragraph)(state, dispatch);
};

/** 表格单元格内 Shift+Enter：插入 hardbreak，不拆段、不离开表格。 */
export const insertTableCellHardbreak: Command = (state, dispatch) => {
  const { selection } = state;
  if (!(selection instanceof TextSelection)) return false;
  if (!isInTableCell(selection.$from)) return false;

  const hardbreak = state.schema.nodes.hardbreak;
  if (!hardbreak) return false;

  dispatch?.(state.tr.replaceSelectionWith(hardbreak.create()).scrollIntoView());
  return true;
};

export const headingTableKeymapPlugin: MilkdownPlugin = $shortcut(() => ({
  Backspace: {
    key: "Backspace",
    priority: 100,
    onRun: () => emptyHeadingBackspace,
  },
  "Shift-Enter": {
    key: "Shift-Enter",
    priority: 100,
    onRun: () => insertTableCellHardbreak,
  },
})) as unknown as MilkdownPlugin;
