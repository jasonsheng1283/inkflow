import { describe, it, expect } from "vitest";
import { renderAiMarkdown, sanitizeAiHtml, aiMdFileName } from "../ai-md";

describe("ai-md 渲染（fb15-4）", () => {
  it("标题/列表/加粗/代码渲染为 HTML", () => {
    const html = renderAiMarkdown("## 标题\n\n- 甲\n- 乙\n\n**粗体** 与 `code`");
    expect(html).toContain("<h2>标题</h2>");
    expect(html).toContain("<li>甲</li>");
    expect(html).toContain("<strong>粗体</strong>");
    expect(html).toContain("<code>code</code>");
  });

  it("剥 script/iframe 与 on* 属性（LLM 注入面）", () => {
    const html = renderAiMarkdown('<script>alert(1)</script>好内容<img src=x onerror="alert(1)">');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).toContain("好内容");
  });

  it("javascript: 链接被剥", () => {
    const html = sanitizeAiHtml('<a href="javascript:alert(1)">x</a>');
    expect(html).not.toContain("javascript:");
  });

  it("外链 target=_blank + noopener", () => {
    const html = renderAiMarkdown("[首页](https://example.com)");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("breaks：单换行渲染为 <br>", () => {
    const html = renderAiMarkdown("第一行\n第二行");
    expect(html).toContain("<br");
  });

  it("存档文件名：取标题+日期，剔非法字符", () => {
    const n = aiMdFileName("## 方法论卡 02「任务边界」\n\n正文");
    expect(n.startsWith("方法论卡 02「任务边界」-")).toBe(true);
    expect(n.endsWith(".md")).toBe(true);
    expect(n).not.toMatch(/[\\/:*?"<>|]/);
  });

  it("空内容文件名兜底", () => {
    const n = aiMdFileName("");
    expect(n.endsWith(".md")).toBe(true);
  });
});
