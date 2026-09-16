// ============================================================
// Inkflow Editor — Milkdown v7 所见即所得 + 源码双模
// 暴露给外部：markdown 读写、选区获取、光标操作
// ============================================================

import { useEffect, useRef, useState } from "react";
import {
  Editor,
  rootCtx,
  defaultValueCtx,
  editorViewCtx,
  parserCtx,
  commandsCtx,
} from "@milkdown/kit/core";
import { toggleStrongCommand, toggleEmphasisCommand } from "@milkdown/preset-commonmark";
import { editorViewOptionsCtx } from "@milkdown/core";
import { prosePluginsCtx } from "@milkdown/kit/core";
import { Plugin } from "@milkdown/kit/prose/state";
import { Fragment, Slice, DOMSerializer } from "prosemirror-model";
import { TextSelection } from "@milkdown/prose/state";
import type { MilkdownPlugin } from "@milkdown/ctx";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { history } from "@milkdown/kit/plugin/history";
import { listener, listenerCtx } from "@milkdown/kit/plugin/listener";
import { nord } from "@milkdown/theme-nord";
import { mathPlugin } from "../lib/math-plugin";
import { mermaidPlugin } from "../lib/mermaid-plugin";
import { remarkWikilinkPlugin, wikilinkSchema, applyBulletFix, wikiClickHandlerKey } from "../lib/wikilink-plugin";
import type { WikiClickPayload } from "../lib/wikilink-plugin";
import { getBlockSourceApprox, markVisibilityPlugin } from "../lib/mark-visibility-plugin";
import { headingTableKeymapPlugin } from "../lib/heading-table-keymap";
import { writeClipboardData, writeRichClipboard } from "../lib/clipboard-html";
import {
  buildBlockLines,
  buildRenderLineMap,
  findBlockIndex,
  isProgScrollEcho,
  pickLeftSyncTarget,
  pickRightSyncStartLine,
} from "../lib/block-lines";
import "./editor-milkdown.css";
import { useI18n } from "../i18n";

export interface EditorHandle {
  getMarkdown: () => string;
  setMarkdown: (md: string) => void;
  getSelectionText: () => string;
  getSelectionRange: () => { from: number; to: number } | null;
  replaceSelection: (text: string) => void;
  insertAtCursor: (text: string) => void;
  getCursorContext: () => string;
  focus: () => void;
  getHeadings: () => { text: string; level: number }[];
  jumpToHeading: (index: number) => void;
  /** 加粗/斜体（WYSIWYG 走 Milkdown 命令；源码 textarea 聚焦时包标记） */
  toggleBold: () => void;
  toggleItalic: () => void;
  /** Ctrl+\：预览当前块近似 Markdown 源码；再次调用关闭 */
  toggleBlockPeek: () => void;
  clearBlockPeek: () => void;
  /** 复制富文本：选区写剪贴板（text/html + text/plain）；无选区/源码模式不操作 */
  copyRichText: () => Promise<boolean>;
  /** 全文序列化为 HTML（0.9.2 反馈4：导出 html）；编辑器未就绪返回空串 */
  getDocHtml: () => string;
}

interface Props {
  initialMarkdown: string;
  fontSize: number;
  onMarkdownChange: (md: string) => void;
  onReady: (handle: EditorHandle) => void;
  onSelectionChange: (hasSelection: boolean, text: string) => void;
  /** 三态视图（第五轮 产品决策）：source（源码，主）| split（源码+预览并排）| preview（所见即所得+块控点） */
  viewMode: "source" | "split" | "preview";
  sourceContent: string;
  onSourceChange: (text: string) => void;
  /** 0.10 vault：[[ ]] 点击跳转（App 层解析目标并打开；未命中 toast 提示，不创建文件） */
  onWikiClick?: (payload: WikiClickPayload) => void;
}

/** 分屏同步滚动：把 markdown 源码按行解析为块列表（B 简化版，产品决策 2026-08-09）
 * 块 = 标题/段落/列表/引用/代码块（块级不做行级）；返回每个块的起始行号，用于源码↔渲染锚点对齐
 * 表格块（type:table）额外记录 tableRows：可对齐的源码行号（表头 + 单行数据行，不含分隔线与折行）
 * 实现见 src/lib/block-lines.ts（v3 表格行级锚点，2026-08-29） */
export { buildBlockLines } from "../lib/block-lines";
export type { BlockLine } from "../lib/block-lines";

export function InkflowEditor({
  initialMarkdown,
  fontSize,
  onMarkdownChange,
  onReady,
  onSelectionChange,
  viewMode,
  sourceContent,
  onSourceChange,
  onWikiClick,
}: Props) {
  const { t } = useI18n();
  const mountRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const [isEmpty, setIsEmpty] = useState(() => !initialMarkdown.trim());
  const [blockPeek, setBlockPeek] = useState<string | null>(null);
  const setBlockPeekRef = useRef(setBlockPeek);
  setBlockPeekRef.current = setBlockPeek;
  // 0.10 vault：wikilink 点击回调进 ref（plugin 从这里读，避免重建 editor）
  const onWikiClickRef = useRef(onWikiClick);
  onWikiClickRef.current = onWikiClick;

  // 源码模式富文本标记包裹（选中包标记；无选中插入成对标记、光标居中）
  const toggleMark = (marker: string) => {
    const ta = sourceRef.current;
    if (!ta) return;
    const { selectionStart: s, selectionEnd: en, value } = ta;
    if (s === en) {
      const next = value.slice(0, s) + marker + marker + value.slice(s);
      onSourceChange(next);
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = s + marker.length;
        ta.focus();
      });
    } else {
      const sel = value.slice(s, en);
      const next = value.slice(0, s) + marker + sel + marker + value.slice(en);
      onSourceChange(next);
      requestAnimationFrame(() => {
        ta.selectionStart = s;
        ta.selectionEnd = en + marker.length * 2;
        ta.focus();
      });
    }
  };
  const editorRef = useRef<Editor | null>(null);
  const handleRef = useRef<EditorHandle | null>(null);
  const initialRef = useRef(initialMarkdown);
  const callbacksRef = useRef({ onMarkdownChange, onSelectionChange });
  callbacksRef.current = { onMarkdownChange, onSelectionChange };

  useEffect(() => {
    if (!mountRef.current) return;
    let disposed = false;
    let latestMd = initialRef.current;

    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, mountRef.current!);
        ctx.set(defaultValueCtx, initialRef.current);
        ctx.get(listenerCtx).markdownUpdated((_ctx, md) => {
          latestMd = md;
          setIsEmpty(!md.trim());
          if (!disposed) callbacksRef.current.onMarkdownChange(md);
        });
        // 0.10 vault 兼容：[[ ]] 解析/序列化插件 + bullet 序列化修复（'- ' 不再变 '* '）
        applyBulletFix(ctx);
        ctx.update(prosePluginsCtx, (ps) => [
          ...ps,
          new Plugin({
            key: wikiClickHandlerKey,
            props: {
              handleClickOn: (_view, _pos, node, _node, _direct) => {
                if (node.type.name === "wikilink") {
                  onWikiClickRef.current?.({ target: node.attrs.target });
                  return true;
                }
                return false;
              },
            },
          }),
        ]);
        // 粘贴纯文本时按 Markdown 解析插入（修复：粘贴 md 源码被当纯文本塞进光标处、
        // 内容堆在顶部的体验问题——2026-08-08 用户反馈）
        ctx.set(editorViewOptionsCtx, {          // 复制富文本（流水线第一单）：主路径是 handleDOMEvents.copy 全接管 +
          // ClipboardItem 双格式（text/html + text/plain），见下方 copy 处理。
          // 不覆盖 clipboardSerializer：ProseMirror 默认 DOMSerializer 按 schema
          // 序列化（不读 NodeView DOM，mermaid 工具栏不会带出），execCommand 回退时
          // 原生路径输出同样干净的 HTML。
          // 纯文本兜底：ProseMirror 默认 text serializer 即可（块级换行 \n\n，无 Markdown 符号）
          clipboardTextParser: (text, _context, _plain, view) => {
            try {
              const parser = ctx.get(parserCtx);
              const doc = parser(text);
              if (doc && doc.content.size > 0) return Slice.maxOpen(doc.content);
            } catch {
              /* 解析失败则回退纯文本 */
            }
            return Slice.maxOpen(Fragment.from(view.state.schema.text(text)));
          },
          // 结构保留粘贴：单独粘贴代码块/多段内容时，Slice.maxOpen 会把块级节点
          // （如 mermaid 代码块）打开成纯文本塞进当前段落，导致结构丢失
          // （2026-08-08 用户反馈：mermaid 粘贴内容切源码后消失）。
          // transformPasted 最后无条件 maxOpen，clipboardTextParser 绕不开，
          // 故含块级结构时用 handlePaste 全接管，openStart=0 直接插入。
          handlePaste: (view, event) => {
            // 光标在代码块内：粘贴内容按纯文本插入代码块（不解析结构），
            // 避免 block slice 插入 textblock 被 ProseMirror 拆散/丢弃
            // （2026-08-08 产品决策：mermaid 块内粘贴是用户复现的高概率场景）
            const $from = view.state.selection.$from;
            if ($from.parent.type.name === "code_block" || $from.parent.type.name === "codeBlock") {
              return false;
            }
            const text = event.clipboardData?.getData("text/plain");
            if (!text || !text.trim()) return false;
            let doc;
            try {
              doc = ctx.get(parserCtx)(text);
            } catch {
              return false;
            }
            if (!doc || doc.content.size === 0) return false;
            // 纯文本单段落 → 交回默认行为（内联 merge 进当前段落）
            let hasBlock = false;
            doc.forEach((n) => {
              if (n.type.name !== "paragraph") hasBlock = true;
            });
            if (doc.childCount === 1 && !hasBlock) return false;
            // 含块级结构 / 多段落：结构保留插入
            view.dispatch(
              view.state.tr.replaceSelection(new Slice(doc.content, 0, 0)).scrollIntoView()
            );
            view.focus();
            return true;
          },
          // 复制富文本（流水线第一单）：编辑器内 Ctrl+C / 右键复制 → 剪贴板同时带
          // text/html（富文本）+ text/plain（纯文本）。源码 textarea 聚焦时不接管，
          // 保持复制 Markdown 源码（验收：源码视图复制仍复制源码）。
          // 空选区不接管（让 ProseMirror 默认行为处理，避免覆盖无选区复制）。
          handleDOMEvents: {
            copy: (view, event) => {
              if (view.state.selection.empty) return false;
              const active = document.activeElement;
              if (active && active.classList && active.classList.contains("editor-source")) {
                return false;
              }
              // 同步写 text/html + text/plain（兼容 WKWebView，无异步回退递归）
              return writeClipboardData(event, view.state);
            },
          },
        });
      })
      .use(nord as unknown as MilkdownPlugin)
      .use(commonmark)
      .use(gfm)
      .use(headingTableKeymapPlugin)
      .use(remarkWikilinkPlugin)
      .use(wikilinkSchema)
      .use(mathPlugin)
      .use(mermaidPlugin)
      .use(markVisibilityPlugin)
      .use(history)
      .use(listener);

    editor
      .create()
      .then(() => {
        if (disposed) return;
        editorRef.current = editor;

      const handle: EditorHandle = {
        getMarkdown: () => latestMd,
        setMarkdown: (md) => {
          latestMd = md;
          editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            const parser = ctx.get(parserCtx);
            const doc = parser(md);
            view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, doc));
          });
        },
        getSelectionText: () => {
          // 源码 textarea 聚焦时取 textarea 选区（P2 修复：textarea 选区
          // 不经过 ProseMirror view）
          const active = document.activeElement;
          if (active && active.classList && active.classList.contains("editor-source")) {
            const ta = active as HTMLTextAreaElement;
            return ta.value.substring(ta.selectionStart, ta.selectionEnd);
          }
          const view = editor.action((ctx) => ctx.get(editorViewCtx));
          if (!view) return "";
          const { from, to } = view.state.selection;
          return view.state.doc.textBetween(from, to, "\n");
        },
        getSelectionRange: () => {
          const view = editor.action((ctx) => ctx.get(editorViewCtx));
          if (!view) return null;
          const { from, to } = view.state.selection;
          return { from, to };
        },
        replaceSelection: (text) => {
          const view = editor.action((ctx) => ctx.get(editorViewCtx));
          if (!view) return;
          const { from, to } = view.state.selection;
          const tr = view.state.tr.replaceWith(from, to, view.state.schema.text(text));
          view.dispatch(tr);
          view.focus();
        },
        insertAtCursor: (text) => {
          const view = editor.action((ctx) => ctx.get(editorViewCtx));
          if (!view) return;
          const { from } = view.state.selection;
          view.dispatch(view.state.tr.insertText(text, from));
          view.focus();
        },
        getCursorContext: () => {
          const view = editor.action((ctx) => ctx.get(editorViewCtx));
          if (!view) return "";
          const { from } = view.state.selection;
          const doc = view.state.doc;
          const start = Math.max(0, from - 600);
          return doc.textBetween(start, Math.min(doc.content.size, from + 80), "\n");
        },
        focus: () => {
          const view = editor.action((ctx) => ctx.get(editorViewCtx));
          view?.focus();
        },
        getDocHtml: () => {
          // 全文 → HTML（0.9.2 反馈4：导出 html 用）。DOMSerializer 按 schema
          // 序列化整个 doc（含标题/表格/代码块/列表等）；包成完整 HTML 文档方便浏览器直开。
          try {
            const view = editor.action((ctx) => ctx.get(editorViewCtx));
            if (!view || view.state.doc.content.size === 0) return "";
            const dom = DOMSerializer.fromSchema(view.state.schema).serializeFragment(view.state.doc.content);
            const holder = document.createElement("div");
            holder.appendChild(dom);
            // 清理脚本/事件属性（安全导出）
            holder.querySelectorAll("script, iframe, [onclick], [onerror]").forEach((el) => el.remove());
            return holder.innerHTML;
          } catch {
            return "";
          }
        },
        getHeadings: () => {
          const view = editor.action((ctx) => ctx.get(editorViewCtx));
          if (!view) return [];
          const out: { text: string; level: number }[] = [];
          view.state.doc.forEach((node) => {
            if (node.type.name === "heading") {
              out.push({ text: node.textContent, level: node.attrs.level });
            }
          });
          return out;
        },
        jumpToHeading: (index) => {
          const view = editor.action((ctx) => ctx.get(editorViewCtx));
          if (!view) return;
          // 与大纲面板一致：只统计 H1-H3
          let i = 0;
          let targetPos: number | null = null;
          view.state.doc.forEach((node, offset) => {
            if (targetPos !== null) return;
            if (node.type.name === "heading" && node.attrs.level <= 3) {
              if (i === index) targetPos = offset + 1;
              i++;
            }
          });
          if (targetPos === null) return;
          view.dispatch(
            view.state.tr.setSelection(TextSelection.create(view.state.doc, targetPos)).scrollIntoView()
          );
          view.focus();
          // 手动滚动真实滚动容器（修复 2026-08-31：Milkdown 容器自身不滚动，
          // scrollIntoView 只滚 overflow 祖先，实际滚动的是外层 .editor-scroll）
          requestAnimationFrame(() => {
            const pm = mountRef.current?.querySelector(".ProseMirror");
            if (!pm) return;
            // 找目标标题 DOM：从选区位置对应的 DOM 节点向上找 heading
            const sel = window.getSelection();
            const el = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).startContainer.parentElement : null;
            const heading = el?.closest("h1,h2,h3,h4,h5,h6");
            if (!heading) return;
            const scroll = mountRef.current?.closest(".editor-scroll");
            if (!scroll) return;
            const top = heading.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
            scroll.scrollTop = Math.max(0, top - 16);
          });
        },
        // 富文本快捷键：WYSIWYG 走 Milkdown 命令；源码 textarea 聚焦时包标记
        // （2026-08-08 用户反馈：编辑模式富文本快捷键要响应并同步到源码模式）
        toggleBold: () => {
          const ta = sourceRef.current;
          if (ta && document.activeElement === ta) toggleMark("**");
          else {
            void editor.action((ctx) => ctx.get(commandsCtx).call(toggleStrongCommand.key));
          }
        },
        toggleItalic: () => {
          const ta = sourceRef.current;
          if (ta && document.activeElement === ta) toggleMark("*");
          else {
            void editor.action((ctx) => ctx.get(commandsCtx).call(toggleEmphasisCommand.key));
          }
        },
        toggleBlockPeek: () => {
          setBlockPeekRef.current((prev) => {
            if (prev !== null) return null;
            // 源码模式：取当前行近似块
            const ta = sourceRef.current;
            if (ta && document.activeElement === ta) {
              const lines = ta.value.split("\n");
              const before = ta.value.slice(0, ta.selectionStart);
              const lineIdx = before.split("\n").length - 1;
              return lines[lineIdx] ?? "";
            }
            const view = editor.action((ctx) => ctx.get(editorViewCtx));
            if (!view) return t("editor.canNotReadBlock");
            return getBlockSourceApprox(view.state) ?? t("editor.currentBlockNoText");
          });
        },
        clearBlockPeek: () => setBlockPeekRef.current(null),
        // 复制富文本（流水线第一单）：供工具栏/外部按钮调用。
        // 源码 textarea 聚焦时返回 false（保持复制源码路径，不覆盖）。
        copyRichText: async () => {
          const active = document.activeElement;
          if (active && active.classList && active.classList.contains("editor-source")) {
            return false;
          }
          const view = editor.action((ctx) => ctx.get(editorViewCtx));
          if (!view || view.state.selection.empty) return false;
          return writeRichClipboard(view);
        },
      };
        handleRef.current = handle;
        onReady(handle);
      })
      .catch((err) => {
        console.error("[Inkflow] Milkdown create failed:", err);
      });

    return () => {
      disposed = true;
      editor.destroy();
      editorRef.current = null;
      handleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 选区轮询（轻量，300ms；够用于划词操作条显示）
  const lastSelRef = useRef("");
  useEffect(() => {
    const timer = window.setInterval(() => {
      const h = handleRef.current;
      if (!h) return;
      // 源码 textarea 聚焦时跳过轮询：它的选区由 onSelect 上报（P2 修复），
      // 轮询读的是 ProseMirror view（textarea 聚焦时无选区），会覆盖真实选区
      const active = document.activeElement;
      if (active && active.classList && active.classList.contains("editor-source")) return;
      const text = h.getSelectionText().trim();
      if (text !== lastSelRef.current) {
        lastSelRef.current = text;
        callbacksRef.current.onSelectionChange(text.length > 0, text);
      }
    }, 300);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (mountRef.current) mountRef.current.style.fontSize = `${fontSize}px`;
  }, [fontSize]);

  // 块源码预览 Esc 关闭（capture，优先于 App 大纲 Esc 链）
  useEffect(() => {
    if (blockPeek === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setBlockPeek(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [blockPeek]);

  // 预览模式块控点（问题 9 / 第五轮评审）：hover 内容块显示块类型 + 段落柄
  // 类似 Notion/飞书：块级悬停提示。段落柄先展示（拖拽排序 R2 再做）。
  // 预览模式块手柄（第十轮 2026-08-09 重做后，用户拍板「手柄先去掉」——
  // 移除 hover 手柄交互；正文水平留白保留（Notion 式阅读留白，R2 拖拽热区仍预埋）
// 分屏同步滚动 v2（第九轮 产品决策 2026-08-09：rAF 合并高频滚动 + 值验证防回环 +
  // rect 差对齐绕开 offsetParent + 运行时行高/间距——替代「120ms 锁丢弃事件」方案。
  // 旧方案实测：快速滚动 10 步×30ms，对侧只动 2 次，其余被锁吞掉）
  useEffect(() => {
    if (viewMode !== "split") return;
    const right = mountRef.current; // 渲染滚动容器（.editor-milkdown, overflow-y:auto）
    const ta = sourceRef.current; // 源码 textarea
    if (!right || !ta) return;

    // 运行时读取布局参数，不硬编码（字号/间距可被用户设置改变）
    const readLineH = () => {
      const n = parseFloat(getComputedStyle(ta).lineHeight);
      return isNaN(n) || n <= 0 ? 24.5 : n;
    };
    const readPad = () => {
      const n = parseFloat(getComputedStyle(ta).paddingTop);
      return isNaN(n) || n < 0 ? 0 : n;
    };
    let blockLines = buildBlockLines(sourceContent);
    // 渲染块行号映射（v3 修复索引错位）：渲染块 → 源码起始行
    let renderLineMap: (number | null)[] = [];
    const rebuildRenderLineMap = () => {
      const blocks = getRightBlocks();
      renderLineMap = buildRenderLineMap(
        blocks.map((el) => ({ el, tag: el.tagName })),
        sourceContent.split("\n")
      );
    };

    // 渲染侧块元素：ProseMirror 直接块级子元素（p/h1-6/ul/ol/blockquote/pre/table…）
    const getRightBlocks = (): HTMLElement[] => {
      const pm = right.querySelector(".ProseMirror");
      if (!pm) return [];
      return Array.from(pm.children).filter(
        (el) => el instanceof HTMLElement && el.tagName !== "STYLE" && el.tagName !== "SCRIPT"
      ) as HTMLElement[];
    };
    rebuildRenderLineMap();

    // 内容内偏移：rect 差（绕开 offsetParent 与 padding 的布局假设）
    const contentTop = (el: HTMLElement) =>
      el.getBoundingClientRect().top - right.getBoundingClientRect().top + right.scrollTop;

    // 防回环：记录「程序滚动」目标值；对侧 scroll 事件若值仍等于程序设置值（用户未动），忽略。
    // 值验证免疫事件延迟派发（产品决策：标记清理时机要处理对，别让回环漏回来）
    let lastProg: { side: "left" | "right"; value: number } | null = null;
    const markProg = (side: "left" | "right", value: number) => {
      lastProg = { side, value };
    };

    // rAF 合并：高频滚动（滚轮一帧多次）只取最新值、每帧同步一次，不再丢事件
    const pending: { from: "left" | "right" | null; value: number } = { from: null, value: 0 };
    let rafId = 0;
    const scheduleSync = (from: "left" | "right", value: number) => {
      pending.from = from;
      pending.value = value;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const { from: f, value: v } = pending;
        pending.from = null;
        if (f === "left") syncLeftToRight(v);
        else if (f === "right") syncRightToLeft(v);
      });
    };

    // 左（源码）→ 右（渲染）：可视顶行 → 块 → 右侧滚到该块顶部（减去 padding 对齐两侧内容）
    const syncLeftToRight = (scrollTop: number) => {
      const line = Math.floor(scrollTop / readLineH());
      // 源码行 → 渲染块：用行号映射（renderLineMap）替代索引对齐
      // 找到「行号 ≤ line 的最后一个渲染块」
      let renderIdx = -1;
      for (let i = 0; i < renderLineMap.length; i++) {
        const rl = renderLineMap[i];
        if (rl !== null && rl <= line) renderIdx = i;
        else if (rl !== null && rl > line) break;
      }
      if (renderIdx < 0) return;
      const blocks = getRightBlocks();
      const el = blocks[renderIdx];
      if (!el) return;
      // 找该渲染块对应的源码块（用于表格 tr 级对齐）
      const bl = blockLines[findBlockIndex(blockLines, line)];
      if (!bl) return;
      // 表格块：tr 级对齐（pickLeftSyncTarget 返回第 N 个 tr 或块本身）
      const targetEl = pickLeftSyncTarget(el, bl, line);
      const target = Math.max(0, contentTop(targetEl) - readPad());
      markProg("right", target);
      right.scrollTop = target;
    };

    // 右（渲染）→ 左（源码）：可视顶部块 → 源码起始行 → textarea 滚动（顶部留 16px 上下文容差）
    const syncRightToLeft = (scrollTop: number) => {
      const blocks = getRightBlocks();
      const topOffset = scrollTop - readPad() + 16;
      // 找顶部可见的渲染块（按行号映射回源码行）
      let idx = 0;
      for (let i = 0; i < blocks.length; i++) {
        if (contentTop(blocks[i]) <= topOffset) idx = i;
        else break;
      }
      const renderLine = renderLineMap[idx];
      if (renderLine === null || renderLine === undefined) return;
      const bl = blockLines[findBlockIndex(blockLines, renderLine)];
      if (!bl) return;
      // 表格块：tr 级对齐（pickRightSyncStartLine 返回 tr 对应的源码行）
      const blockEl = blocks[idx];
      const startLine = blockEl ? pickRightSyncStartLine(blockEl, bl, topOffset, contentTop) : renderLine;
      const target = Math.max(0, startLine * readLineH());
      markProg("left", target);
      ta.scrollTop = target;
    };

    const onLeftScroll = () => {
      if (isProgScrollEcho(lastProg, "left", ta.scrollTop)) return;
      scheduleSync("left", ta.scrollTop);
    };
    const onRightScroll = () => {
      if (isProgScrollEcho(lastProg, "right", right.scrollTop)) return;
      scheduleSync("right", right.scrollTop);
    };

    ta.addEventListener("scroll", onLeftScroll, { passive: true });
    right.addEventListener("scroll", onRightScroll, { passive: true });
    return () => {
      ta.removeEventListener("scroll", onLeftScroll);
      right.removeEventListener("scroll", onRightScroll);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [viewMode, sourceContent]);

  // 双视图并存（修复：切源码模式不卸载 milkdown 容器，否则 ProseMirror view 绑定脱离 DOM
  // 的旧 div，切回时内容写入不可见 DOM 导致「切换丢数据」——2026-08-08 用户反馈 P0）
  // 三态（第五轮 产品决策）：source=纯源码（主）| split=源码+预览并排 | preview=所见即所得+块控点
  const isSplit = viewMode === "split";
  const showSource = viewMode !== "preview";
  return (
    <div
      className={`editor-milkdown-wrap ${isSplit ? "split-mode" : ""} ${viewMode === "source" ? "source-mode" : ""}`}
    >
      <div className="editor-milkdown-pane">
        <div className="editor-milkdown" ref={mountRef} />
        {viewMode !== "source" && isEmpty && (
          <div className="empty-editor-hint" aria-hidden="true">
            {t("editor.placeholder")}
          </div>
        )}
      </div>

      {showSource && (
        <div className="editor-source-wrap">
          <textarea
            ref={sourceRef}
            className="editor-source"
            value={sourceContent}
            onChange={(e) => onSourceChange(e.target.value)}
            onSelect={(e) => {
              // 源码模式选区同步（P2 修复 2026-08-08）：textarea 选区
              // 不经过 ProseMirror view，轮询查不到——这里手动上报
              const t = e.currentTarget;
              const sel = t.value.substring(t.selectionStart, t.selectionEnd);
              if (sel !== lastSelRef.current) {
                lastSelRef.current = sel;
                callbacksRef.current.onSelectionChange(sel.trim().length > 0, sel);
              }
            }}
            spellCheck={false}
            autoFocus={!isSplit}
            placeholder={t("editor.placeholder")}
          />
        </div>
      )}

      {blockPeek !== null && (
        <div className="block-source-peek" role="dialog" aria-label={t("editor.blockSourcePreview")}>
          <div className="block-source-peek-head">
            <span>{t("editor.blockSourcePeek")}</span>
            <span className="block-source-peek-hint">Ctrl+\ 关闭 · Esc</span>
          </div>
          <pre className="block-source-peek-body">{blockPeek}</pre>
        </div>
      )}
    </div>
  );
}
