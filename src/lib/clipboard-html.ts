// ============================================================
// 复制富文本 — 选区序列化为 HTML + 纯文本双格式写入剪贴板
// 方案：ProseMirror DOMSerializer 按 schema 序列化选区 slice（不读 NodeView DOM，
// 因此 mermaid/数学公式的自定义视图不会把工具栏/图表带进剪贴板），
// 再经安全清理（去 script / on* / javascript:），写入 Clipboard API。
// 粘贴到 WPS/语雀/微信等富文本编辑器时格式保留；纯文本框拿到可读纯文本。
// ============================================================

import { DOMSerializer } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

/** 判断一个 DOM 节点是否可安全保留（剔除 script/style 与可执行内容） */
function isSafeNode(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  return !(tag === "script" || tag === "style" || tag === "iframe" || tag === "object" || tag === "embed");
}

/** 递归清理：删危险标签、剔 on* / javascript: 属性，返回是否保留该节点 */
function sanitizeDom(node: Node): boolean {
  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element;
    if (!isSafeNode(el)) return false;
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (
        name.startsWith("on") ||
        val.startsWith("javascript:") ||
        ((name === "href" || name === "xlink:href") && val.startsWith("javascript:"))
      ) {
        el.removeAttribute(attr.name);
      }
    }
    for (const child of [...el.childNodes]) {
      if (!sanitizeDom(child)) el.removeChild(child);
    }
    return true;
  }
  return node.nodeType === Node.TEXT_NODE;
}

/**
 * 将选区序列化为干净的 HTML 片段（不含 <html>/<head>，便于直接粘贴进富文本编辑器）。
 * 空选区返回空串。DOMSerializer 按 schema 序列化（不读 NodeView DOM），
 * ProseMirror 内部会为选区 slice 补全块级上下文（列表项/表格单元格等），保证结构完整。
 */
export function serializeSelectionToHtml(state: EditorState): string {
  const { selection } = state;
  if (selection.empty) return "";
  const dom = DOMSerializer.fromSchema(state.schema).serializeFragment(selection.content().content);
  // 用模板容器挂载后再清理，避免直接操作文档流
  const holder = document.createElement("div");
  holder.appendChild(dom);
  for (const child of [...holder.childNodes]) {
    if (!sanitizeDom(child)) holder.removeChild(child);
  }
  return holder.innerHTML;
}

/** 选区纯文本（保留块级换行）——Clipboard 的 text/plain 项 */
export function selectionPlainText(state: EditorState): string {
  const { from, to } = state.selection;
  return state.doc.textBetween(from, to, "\n");
}

/** 供 Editor.tsx 内部使用的 view 便捷入口 */
export function serializeViewSelectionToHtml(view: EditorView): string {
  return serializeSelectionToHtml(view.state);
}

/**
 * 同步写入剪贴板（copy 事件处理器内使用）：
 * 直接写 event.clipboardData 的 text/html + text/plain。与异步 Clipboard API 相比，
 * 同步路径兼容 WKWebView / 老 WebView（不依赖 ClipboardItem 对 text/html 的支持），
 * 也无 preventDefault + execCommand('copy') 再触发 copy 事件的递归风险。
 * 无 clipboardData（老 WebView 例外）或空选区时返回 false，交回默认处理。
 */
export function writeClipboardData(event: ClipboardEvent, state: EditorState): boolean {
  const data = event.clipboardData;
  if (!data) return false;
  const html = serializeSelectionToHtml(state);
  const text = selectionPlainText(state);
  if (!html && !text) return false;
  data.setData("text/html", html);
  data.setData("text/plain", text);
  event.preventDefault();
  return true;
}

/**
 * 写入剪贴板：text/html + text/plain 双格式。
 * 优先 Clipboard API（异步、可携带多 MIME）；不可用时回退 execCommand('copy')
 * （老 WebView / 非安全上下文），此时依赖 ProseMirror 原生 copy 处理。
 * 返回是否成功写入。
 */
export async function writeRichClipboard(view: EditorView): Promise<boolean> {
  const html = serializeViewSelectionToHtml(view);
  const text = selectionPlainText(view.state);
  if (!html && !text) return false;
  try {
    if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
      const item = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      });
      await navigator.clipboard.write([item]);
      return true;
    }
  } catch {
    // 落入回退（权限拒绝 / 非安全上下文 / Tauri 旧 WebView）
  }
  try {
    // 回退：触发一次 copy 事件，交由同步的 handleDOMEvents.copy（writeClipboardData）
    // 写入 text/html + text/plain（工具栏按钮场景无 copy 事件时的兜底路径）
    return document.execCommand("copy");
  } catch {
    return false;
  }
}

/** 便捷：把任意 Fragment 序列化为 HTML（测试/工具用） */
export function serializeFragmentHtml(fragment: import("prosemirror-model").Fragment, schema: import("prosemirror-model").Schema): string {
  const dom = DOMSerializer.fromSchema(schema).serializeFragment(fragment);
  const holder = document.createElement("div");
  holder.appendChild(dom);
  for (const child of [...holder.childNodes]) {
    if (!sanitizeDom(child)) holder.removeChild(child);
  }
  return holder.innerHTML;
}
