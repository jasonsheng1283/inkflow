// @vitest-environment happy-dom
// 复制富文本核心逻辑测试：用真实 Milkdown（commonmark + gfm）构建文档，
// 验证选区序列化的 HTML 结构（标题/加粗/斜体/行内代码/代码块/表格/列表）与纯文本。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Editor, rootCtx, defaultValueCtx, editorViewCtx, parserCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { TextSelection } from "@milkdown/prose/state";
import {
  serializeSelectionToHtml,
  selectionPlainText,
  serializeFragmentHtml,
  writeRichClipboard,
  writeClipboardData,
} from "./clipboard-html";

// 用 Milkdown 真实验证 schema 与选区序列化
type EditorCtx = Awaited<ReturnType<typeof makeEditor>>;
async function makeEditor(md: string) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, host);
      ctx.set(defaultValueCtx, md);
    })
    .use(commonmark)
    .use(gfm)
    .create();
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  return { editor, view, host };
}

const SAMPLE = `# 标题一

这是**加粗**和*斜体*，还有\`行内代码\`。

\`\`\`ts
const a = 1;
\`\`\`

| 列A | 列B |
| --- | --- |
| 1 | 2 |

- 无序项
- 第二项

1. 有序项
2. 第二项`;

describe("serializeSelectionToHtml", () => {
  let ctx: EditorCtx | null = null;
  beforeEach(async () => {
    ctx = await makeEditor(SAMPLE);
  });
  afterEach(() => {
    ctx?.editor.destroy();
    ctx?.host.remove();
    ctx = null;
  });

  it("全选序列化：标题/加粗/斜体/行内代码/代码块/表格/列表语义标签完整", () => {
    const { view } = ctx!;
    const { doc } = view.state;
    const all = TextSelection.create(doc, 0, doc.content.size);
    view.dispatch(view.state.tr.setSelection(all));
    const html = serializeSelectionToHtml(view.state);

    // 标题（Milkdown 会给 h1 加 id 属性，断言 tag 即可）
    expect(html).toMatch(/<h1[^>]*>/);
    expect(html).toContain("标题一");
    // 加粗 / 斜体 / 行内代码
    expect(html).toContain("<strong>加粗</strong>");
    expect(html).toContain("<em>斜体</em>");
    expect(html).toContain("<code>行内代码</code>");
    // 代码块（<pre data-language><code>，不应带 mermaid 工具栏/图表）
    expect(html).toMatch(/<pre[^>]*><code/);
    expect(html).toContain("const a = 1;");
    expect(html).not.toContain("mermaid");
    expect(html).not.toContain("toolbar");
    // 表格
    expect(html).toContain("<table>");
    expect(html).toContain("<th");
    expect(html).toContain("<td");
    // 无序 / 有序列表（Milkdown 带 data-* 属性）
    expect(html).toMatch(/<ul[^>]*>/);
    expect(html).toMatch(/<ol[^>]*>/);
    expect(html).toMatch(/<li[^>]*>/);
  });

  it("部分选区（标题+段落）：只含所选块的语义标签，不含未选内容", () => {
    const { view } = ctx!;
    const { doc } = view.state;
    // 找第一个 paragraph 节点范围（标题之后的段落）
    let pStart = 0;
    let pSize = 0;
    doc.forEach((n: import("prosemirror-model").Node, off: number) => {
      if (pStart === 0 && n.type.name === "paragraph") {
        pStart = off + 1;
        pSize = n.nodeSize;
      }
    });
    // 选中整个段落（含加粗/斜体/行内代码）
    const sel = TextSelection.create(doc, pStart, pStart + pSize - 2);
    view.dispatch(view.state.tr.setSelection(sel));
    const html = serializeSelectionToHtml(view.state);
    expect(html).toContain("<strong>加粗</strong>");
    expect(html).toContain("<em>斜体</em>");
    expect(html).toContain("<code>行内代码</code>");
    expect(html).not.toMatch(/<h1/);
    expect(html).not.toContain("标题一");
  });

  it("空选区返回空串", () => {
    const { view } = ctx!;
    const html = serializeSelectionToHtml(view.state);
    expect(html).toBe("");
  });
});

describe("selectionPlainText", () => {
  let ctx: EditorCtx | null = null;
  beforeEach(async () => {
    ctx = await makeEditor(SAMPLE);
  });
  afterEach(() => {
    ctx?.editor.destroy();
    ctx?.host.remove();
    ctx = null;
  });

  it("纯文本：Markdown 符号不裸奔（无 ** 星号堆叠），块级换行保留", () => {
    const { view } = ctx!;
    const { doc } = view.state;
    const all = TextSelection.create(doc, 0, doc.content.size);
    view.dispatch(view.state.tr.setSelection(all));
    const text = selectionPlainText(view.state);
    // 加粗内容应为「加粗」而非 **加粗**
    expect(text).toContain("加粗");
    expect(text).not.toContain("**");
    expect(text).toContain("斜体");
    expect(text).not.toContain("*斜体*");
    expect(text).toContain("行内代码");
    expect(text).not.toContain("`行内代码`");
    // 代码块源码保留
    expect(text).toContain("const a = 1;");
    // 表格单元格以换行分隔（纯文本可读）
    expect(text).toContain("列A");
    expect(text).toContain("1");
    // 列表项换行保留
    expect(text).toContain("无序项");
    expect(text).toContain("有序项");
  });
});

describe("serializeFragmentHtml", () => {
  it("直接序列化 Fragment（工具函数可独立用）", async () => {
    const ctx = await makeEditor("# 标题\n\n正文");
    try {
      const { view } = ctx;
      const parser = ctx.editor.action((c) => c.get(parserCtx));
      const doc = parser("# 工具\n\n内容");
      if (!doc) throw new Error("parse failed");
      const html = serializeFragmentHtml(doc.content, view.state.schema);
      expect(html).toMatch(/<h1[^>]*>工具<\/h1>/);
      expect(html).toContain("<p>内容</p>");
    } finally {
      ctx.editor.destroy();
      ctx.host.remove();
    }
  });
});

describe("serializeSelectionToHtml 安全清理", () => {
  it("剔除 javascript: href 与 on* 属性（粘贴无脚本执行风险）", async () => {
    const ctx = await makeEditor("# 安全\n\n[危险链接](javascript:alert(1))");
    try {
      const { view } = ctx;
      const { doc } = view.state;
      const all = TextSelection.create(doc, 0, doc.content.size);
      view.dispatch(view.state.tr.setSelection(all));
      const html = serializeSelectionToHtml(view.state);
      // 链接文字仍在，但 javascript: 协议被移除（href 属性被删）
      expect(html).toContain("危险链接");
      expect(html).not.toContain("javascript:");
      expect(html).not.toContain("onerror");
      expect(html).not.toContain("onclick");
      expect(html).not.toContain("<script");
    } finally {
      ctx.editor.destroy();
      ctx.host.remove();
    }
  });
});

describe("writeRichClipboard", () => {
  it("有选区时写入 text/html + text/plain 两种 MIME", async () => {
    const ctx = await makeEditor(SAMPLE);
    try {
      const { view } = ctx;
      const { doc } = view.state;
      const all = TextSelection.create(doc, 0, doc.content.size);
      view.dispatch(view.state.tr.setSelection(all));

      const written: Record<string, string> = {};
      const writeMock = vi.fn(async (items: ClipboardItem[]) => {
        for (const item of items) {
          for (const type of item.types) {
            const blob = (await item.getType(type)) as Blob;
            written[type] = await blob.text();
          }
        }
      });
      // happy-dom 无 ClipboardItem，需补齐
      (globalThis as Record<string, unknown>).ClipboardItem = class ClipboardItem {
        types: string[];
        private data: Record<string, Blob>;
        constructor(data: Record<string, Blob>) {
          this.data = data;
          this.types = Object.keys(data);
        }
        async getType(type: string) {
          return this.data[type];
        }
      };
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { write: writeMock },
      });

      const ok = await writeRichClipboard(view);
      expect(ok).toBe(true);
      expect(writeMock).toHaveBeenCalledTimes(1);
      expect(written["text/html"]).toContain("<h1");
      expect(written["text/html"]).toContain("<table>");
      expect(written["text/plain"]).toContain("加粗");
      // 纯文本不含 Markdown 星号
      expect(written["text/plain"]).not.toContain("**");
    } finally {
      ctx.editor.destroy();
      ctx.host.remove();
    }
  });
});

describe("writeClipboardData", () => {
  it("同步写入 text/html + text/plain，并 preventDefault", async () => {
    const ctx = await makeEditor(SAMPLE);
    try {
      const { view } = ctx;
      const { doc } = view.state;
      const all = TextSelection.create(doc, 0, doc.content.size);
      view.dispatch(view.state.tr.setSelection(all));

      const setData = vi.fn();
      const preventDefault = vi.fn();
      const mockEvent = {
        clipboardData: { setData },
        preventDefault,
      } as unknown as ClipboardEvent;

      const ok = writeClipboardData(mockEvent, view.state);
      expect(ok).toBe(true);
      expect(setData).toHaveBeenCalledWith("text/html", expect.stringContaining("<h1"));
      expect(setData).toHaveBeenCalledWith("text/html", expect.stringContaining("<table>"));
      expect(setData).toHaveBeenCalledWith("text/plain", expect.stringContaining("加粗"));
      // 纯文本无 Markdown 符号
      expect(setData).toHaveBeenCalledWith("text/plain", expect.not.stringContaining("**"));
      expect(preventDefault).toHaveBeenCalledTimes(1);
    } finally {
      ctx.editor.destroy();
      ctx.host.remove();
    }
  });

  it("空选区不写入、返回 false", async () => {
    const ctx = await makeEditor("# 标题");
    try {
      const { view } = ctx;
      const setData = vi.fn();
      const mockEvent = { clipboardData: { setData } } as unknown as ClipboardEvent;
      const ok = writeClipboardData(mockEvent, view.state);
      expect(ok).toBe(false);
      expect(setData).not.toHaveBeenCalled();
    } finally {
      ctx.editor.destroy();
      ctx.host.remove();
    }
  });
});
