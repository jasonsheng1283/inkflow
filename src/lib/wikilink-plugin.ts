// ============================================================
// Milkdown wikilink 插件（0.10 Obsidian 兼容 · [[ ]] 只读渲染 + 跳转）
// 任务卡：docs/planning/任务卡-0.10-ObsidianVault兼容.md
// 设计决策：docs/planning/0.10-vault-执行侧设计决策.md
//
// 原理（已对 milkdown 7.22 内部结构核验）：
//  1. 解析侧：remark 插件在 mdast 上把 text 节点里的 [[X]] / [[X|A]] 拆成
//     type:"html" 的 mdast 节点（value=原文）——remark-stringify 对 html 节点
//     原样输出、不做 escape，这是「往返字节一致」的关键。
//  2. 序列化侧：milkdown schema 的 toMarkdown runner 把 wikilink PM 节点
//     还原为 mdast html 节点（value=`[[X]]` 原文）。
//  3. 渲染侧：PM atom inline 节点 toDOM 成 span.wiki-link；
//     点击由 ProseMirror plugin 的 handleClickOn 捕获（只读，不产生文本变换）。
//  4. bullet:'-' 注入 remarkStringifyOptionsCtx：修复现有「- 列表被序列化成
//     * 列表」的隐藏污染（与 Obsidian 默认一致）。
//
// 磁盘零改动红线：本插件不产生任何 normalize/escape/自动修复。
// ============================================================

import { remarkStringifyOptionsCtx } from "@milkdown/kit/core";
import { $nodeSchema, $nodeAttr, $remark } from "@milkdown/kit/utils";
import type { Ctx, MilkdownPlugin } from "@milkdown/ctx";
import { PluginKey } from "@milkdown/kit/prose/state";
import { visit } from "unist-util-visit";

/** [[Target]] / [[Target|Alias]] 匹配（与 src/lib/vault.ts 的 extractWikiLinks 同一规则） */
const WIKI_RE = /\[\[([^\[\]\n]+)\]\]/g;

/* ---------------- remark 插件：text → wikilink(html) 节点拆分 ---------------- */

function remarkWikilink() {
  return (tree: unknown) => {
    // unist visit 的 visitor 签名在 TS 严格模式下用宽松节点类型——转换在运行时由 visit 分派
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    visit(tree as any, "text", (node: any, index: any, parent: any) => {
      if (!parent || index === undefined || typeof node.value !== "string") return;
      WIKI_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      const pieces: Array<{ type: string; value: string; data?: { wikiTarget: string; wikiLabel: string } }> = [];
      let last = 0;
      while ((m = WIKI_RE.exec(node.value))) {
        if (m.index > last) pieces.push({ type: "text", value: node.value.slice(last, m.index) });
        const raw = m[1];
        const bar = raw.indexOf("|");
        const target = (bar >= 0 ? raw.slice(0, bar) : raw).trim();
        const label = bar >= 0 ? (raw.slice(bar + 1).trim() || target) : target;
        // type: "html" —— remark-stringify 对 html 原样输出（无 escape）= 往返保真
        pieces.push({ type: "html", value: m[0], data: { wikiTarget: target, wikiLabel: label } });
        last = m.index + m[0].length;
      }
      if (pieces.length === 0) return;
      if (last < node.value.length) pieces.push({ type: "text", value: node.value.slice(last) });
      parent.children.splice(index, 1, ...pieces);
      return index + pieces.length;
    });
  };
}

/** milkdown remark 插件包装（$remark 生成可 .use() 的 plugin） */
export const remarkWikilinkPlugin = $remark("remarkWikilink", () => remarkWikilink);

/* ---------------- ProseMirror 节点 schema ---------------- */

export const wikilinkAttr = $nodeAttr("wikilink");

export const wikilinkSchema = $nodeSchema("wikilink", (ctx) => ({
  inline: true,
  group: "inline",
  selectable: true,
  atom: true,
  attrs: {
    target: { default: "", validate: "string" },
    label: { default: "", validate: "string" },
  },
  parseDOM: [
    {
      tag: 'span[data-type="wiki-link"]',
      getAttrs: (dom) => {
        if (!(dom instanceof HTMLElement)) return false;
        return {
          target: dom.getAttribute("data-target") ?? "",
          label: dom.getAttribute("data-label") ?? "",
        };
      },
    },
  ],
  toDOM: (node) => [
    "span",
    {
      ...ctx.get(wikilinkAttr.key)(node),
      "data-type": "wiki-link",
      "data-target": node.attrs.target,
      "data-label": node.attrs.label,
    },
    node.attrs.label || node.attrs.target,
  ],
  parseMarkdown: {
    match: (node: { type: string }) => node.type === "html" && !!(node as { data?: { wikiTarget?: string } }).data?.wikiTarget,
    runner: (state, node, type) => {
      const data = (node as { data?: { wikiTarget?: string; wikiLabel?: string } }).data ?? {};
      state.addNode(type, {
        target: data.wikiTarget ?? "",
        label: data.wikiLabel ?? "",
      });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "wikilink",
    runner: (state, node) => {
      const target = node.attrs.target as string;
      const label = node.attrs.label as string;
      // 原样还原：有 alias 且与 target 不同才带 |label（与解析规则互逆）
      const raw = label && label !== target ? `[[${target}|${label}]]` : `[[${target}]]`;
      state.addNode("html", undefined, raw);
    },
  },
}));

/* ---------------- ProseMirror 插件：bullet 修复 + 点击跳转 ---------------- */

export interface WikiClickPayload {
  target: string;
}

/** 点击 wikilink 节点时回调（由 Editor.tsx 注入，走 App 的 openPath） */
export const wikiClickHandlerKey = new PluginKey<((payload: WikiClickPayload) => void) | null>("WIKI_CLICK_HANDLER");

/** 编辑器插件 bundle（与 mathPlugin 同款组装：MilkdownPlugin[] flat） */
export const wikilinkPlugins = [
  remarkWikilinkPlugin,
  wikilinkSchema,
].flat() as MilkdownPlugin[];

/** 在 Editor config 中调用：bullet 序列化修复（须在 init 前生效） */
export function applyBulletFix(ctx: Ctx) {
  ctx.update(remarkStringifyOptionsCtx, (opts) => ({
    ...(opts as Record<string, unknown>),
    bullet: "-" as const,
  }));
}
