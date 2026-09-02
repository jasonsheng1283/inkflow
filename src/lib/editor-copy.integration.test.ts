// @vitest-environment happy-dom
// 复制富文本集成测试：模拟 Editor.tsx 的 editorViewOptionsCtx 配置
// （clipboardTextParser + handleDOMEvents.copy），触发真实 copy 事件，
// 验证 Ctrl+C 路径同步写入 text/html + text/plain 双格式。
import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor, rootCtx, defaultValueCtx, editorViewCtx, parserCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { Slice, Fragment } from "@milkdown/prose/model";
import { TextSelection } from "@milkdown/prose/state";
import { editorViewOptionsCtx } from "@milkdown/core";
import { writeClipboardData } from "./clipboard-html";

const DOC = `# 集成标题

**加粗** 和 *斜体* 与 \`代码\`

1. 有序一
2. 有序二`;

let editorInst: Editor | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  editorInst?.destroy();
  host?.remove();
  editorInst = null;
  host = null;
});

async function makeEditor() {
  host = document.createElement("div");
  document.body.appendChild(host);
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, host!);
      ctx.set(defaultValueCtx, DOC);
      // 与 Editor.tsx 相同的复制相关配置
      ctx.set(editorViewOptionsCtx, {
        clipboardTextParser: (text: string, _context: unknown, _plain: unknown, view: import("prosemirror-view").EditorView) => {
          try {
            const parser = ctx.get(parserCtx);
            const doc = parser(text);
            if (doc && doc.content.size > 0) return Slice.maxOpen(doc.content);
          } catch {
            /* 回退纯文本 */
          }
          return Slice.maxOpen(Fragment.from(view.state.schema.text(text)));
        },
        handleDOMEvents: {
          copy: (view, event) => {
            if (view.state.selection.empty) return false;
            const active = document.activeElement;
            if (active && active.classList && active.classList.contains("editor-source")) {
              return false;
            }
            return writeClipboardData(event, view.state);
          },
        },
      });
    })
    .use(commonmark)
    .use(gfm)
    .create();
  editorInst = editor;
  return editor;
}

describe("编辑器 copy 事件集成", () => {
  it("Ctrl+C 触发 handleDOMEvents.copy，同步写入双格式且不破坏选区", async () => {
    const editor = await makeEditor();
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    const { doc } = view.state;
    const sel = TextSelection.create(doc, 0, doc.content.size);
    view.dispatch(view.state.tr.setSelection(sel));

    // mock 剪贴板 DataTransfer（copy 事件内同步写入）
    const setData = vi.fn();
    const dataTransfer = { setData, getData: () => "", clearData: vi.fn() };
    const copyEvent = new Event("copy", { cancelable: true, bubbles: true });
    Object.defineProperty(copyEvent, "clipboardData", { value: dataTransfer });

    // 触发 copy 事件（模拟 Ctrl+C）
    view.dom.dispatchEvent(copyEvent);

    expect(setData).toHaveBeenCalledWith("text/html", expect.stringContaining("<h1"));
    expect(setData).toHaveBeenCalledWith("text/html", expect.stringContaining("<strong>加粗</strong>"));
    expect(setData).toHaveBeenCalledWith("text/plain", expect.stringContaining("集成标题"));
    expect(setData).toHaveBeenCalledWith("text/plain", expect.stringContaining("加粗"));
    expect(copyEvent.defaultPrevented).toBe(true);
    // 选区未被破坏
    expect(view.state.selection.empty).toBe(false);
  });

  it("源码 textarea 聚焦时不接管（保持复制源码）", async () => {
    const editor = await makeEditor();
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    const { doc } = view.state;
    const sel = TextSelection.create(doc, 0, doc.content.size);
    view.dispatch(view.state.tr.setSelection(sel));

    // 模拟源码 textarea 聚焦
    const ta = document.createElement("textarea");
    ta.className = "editor-source";
    document.body.appendChild(ta);
    ta.focus();

    const copyEvent = new Event("copy", { cancelable: true, bubbles: true });
    view.dom.dispatchEvent(copyEvent);
    // copy 事件未被接管（未 preventDefault），剪贴板不写入富文本
    expect(copyEvent.defaultPrevented).toBe(false);
    ta.remove();
  });
});
