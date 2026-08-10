// ============================================================
// Inkflow 自研数学公式插件（KaTeX）
// 官方 @milkdown/plugin-math 已停更（7.5.9）且与 core 7.22 不兼容
// （.use 后整个编辑器静默崩溃）。此插件用 7.22 utils 宏自研：
//   $remark(remark-math) 解析 $...$ / $$...$$
//   $nodeSchema math_inline / math_block（参考官方 schema 定义）
//   $inputRule 行内 $...$、块级 $$
//   $view 自定义 NodeView 渲染 KaTeX（与 Mermaid 同思路）
// ============================================================

import type { Ctx, MilkdownPlugin } from "@milkdown/ctx";
import { $inputRule, $nodeSchema, $remark, $view } from "@milkdown/kit/utils";
import { InputRule } from "@milkdown/prose/inputrules";
import { nodeRule } from "@milkdown/prose";
import { Fragment } from "@milkdown/prose/model";
import type { NodeViewConstructor } from "@milkdown/prose/view";
import type { Node as ProseNode } from "@milkdown/prose/model";
import katex from "katex";
import remarkMath from "remark-math";

// ---------- remark 解析 ----------
const remarkMathPlugin = $remark("remarkMath", () => remarkMath);

// ---------- math_inline ----------
const mathInlineSchema = $nodeSchema("math_inline", (_ctx: Ctx) => ({
  group: "inline",
  content: "text*",
  inline: true,
  atom: true,
  parseDOM: [
    {
      tag: "span[data-type=\"math_inline\"]",
      getContent: (dom: any, schema: any) => {
        if (!(dom instanceof HTMLElement)) throw new Error("expectDomTypeError");
        return Fragment.from(schema.text(dom.dataset.value ?? ""));
      },
    },
  ],
  toDOM: (node: ProseNode) => {
    const el = document.createElement("span");
    el.dataset.type = "math_inline";
    el.dataset.value = node.textContent;
    return el;
  },
  parseMarkdown: {
    match: (node: any) => node.type === "inlineMath",
    runner: (state: any, node: any, type: any) => {
      state.openNode(type).addText(node.value).closeNode();
    },
  },
  toMarkdown: {
    match: (node: any) => node.type.name === "math_inline",
    runner: (state: any, node: any) => {
      state.addNode("inlineMath", undefined, node.textContent);
    },
  },
}));

const mathInlineInputRule = $inputRule((ctx: Ctx) =>
  nodeRule(/(?:\$)([^$]+)(?:\$)$/, mathInlineSchema.type(ctx), {
    beforeDispatch: ({ tr, match, start }) => {
      tr.insertText(match[1] ?? "", start + 1);
    },
  })
);

// ---------- math_block ----------
const mathBlockSchema = $nodeSchema("math_block", (_ctx: Ctx) => ({
  content: "text*",
  group: "block",
  marks: "",
  defining: true,
  atom: true,
  isolating: true,
  attrs: {
    value: { default: "" },
  },
  parseDOM: [
    {
      tag: "div[data-type=\"math_block\"]",
      preserveWhitespace: "full",
      getAttrs: (dom: any) => ({ value: dom.dataset.value ?? "" }),
    },
  ],
  toDOM: (node: ProseNode) => {
    const el = document.createElement("div");
    el.dataset.type = "math_block";
    el.dataset.value = node.attrs.value;
    return el;
  },
  parseMarkdown: {
    match: (node: any) => node.type === "math",
    runner: (state: any, node: any, type: any) => {
      state.addNode(type, { value: node.value });
    },
  },
  toMarkdown: {
    match: (node: any) => node.type.name === "math_block",
    runner: (state: any, node: any) => {
      state.addNode("math", undefined, node.attrs.value);
    },
  },
}));

const mathBlockInputRule = $inputRule((ctx: Ctx) => {
  const nodeType = mathBlockSchema.type(ctx);
  return new InputRule(/^\$\$\s$/, (state, _match, start, end) => {
    const $from = state.doc.resolve(start);
    return $from.node(-1).canReplaceWith($from.index(-1), $from.indexAfter(-1), nodeType)
      ? state.tr.delete(start, end).setBlockType(start, start, nodeType)
      : null;
  });
});

// ---------- NodeView：KaTeX 渲染 ----------
const katexInlineView: NodeViewConstructor = (node: ProseNode) => {
  const dom = document.createElement("span");
  dom.className = "math-inline";
  const render = () => {
    try {
      katex.render(node.textContent || "\\ ", dom, { throwOnError: false });
    } catch {
      dom.textContent = node.textContent || "";
    }
  };
  render();
  return {
    dom,
    update: (newNode: ProseNode) => {
      if (newNode.type !== node.type) return false;
      if (newNode.textContent !== node.textContent) {
        node = newNode;
        render();
      }
      return true;
    },
    destroy: () => {},
  };
};

const katexBlockView: NodeViewConstructor = (node: ProseNode) => {
  const dom = document.createElement("div");
  dom.className = "math-block";
  const render = () => {
    try {
      katex.render(node.textContent || "\\ ", dom, { throwOnError: false, displayMode: true });
    } catch {
      dom.textContent = node.textContent || "";
    }
  };
  render();
  return {
    dom,
    update: (newNode: ProseNode) => {
      if (newNode.type !== node.type) return false;
      if (newNode.textContent !== node.textContent) {
        node = newNode;
        render();
      }
      return true;
    },
    destroy: () => {},
  };
};

const mathInlineViewPlugin = $view(mathInlineSchema.node, () => katexInlineView);
const mathBlockViewPlugin = $view(mathBlockSchema.node, () => katexBlockView);

// ---------- 组装 ----------
export const mathPlugin: MilkdownPlugin[] = [
  remarkMathPlugin,
  mathInlineSchema,
  mathInlineInputRule,
  mathBlockSchema,
  mathBlockInputRule,
  mathInlineViewPlugin,
  mathBlockViewPlugin,
].flat();
