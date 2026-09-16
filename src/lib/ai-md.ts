/**
 * fb15-4（真机反馈）：AI 对话气泡内的轻量 Markdown 渲染。
 *
 * 场景约束：侧栏窄栏（约 320px）、聊天气泡、流式后一次性渲染。
 * 不上 milkdown 全管线（重、且交互目标不同）——用 marked（已是 mermaid
 * 传递依赖，0.9.3 起落为 direct dep）解析 + 自写净化（LLM 输出是注入面，
 * 剥 script/iframe/object/embed/style + on* 事件属性 + javascript: 链接）。
 *
 * 样式挂 .ai-msg-md（editor-milkdown.css / global.css 内定义）。
 */
import { marked, type Tokens, type Token } from "marked";

marked.setOptions({
  gfm: true,
  breaks: true, // 聊天场景：单换行即换行（与用户直觉一致）
});

const BLOCK_TAGS = new Set(["SCRIPT", "IFRAME", "OBJECT", "EMBED", "STYLE", "LINK", "META", "FORM", "BASE"]);

/** 正则兜底剥离（无 DOMParser 环境如 node 测试；浏览器主路径走 DOMParser） */
function sanitizeByRegex(html: string): string {
  let out = html;
  // 成对危险标签连内容一起剥
  for (const tag of ["script", "iframe", "object", "embed", "style", "form"]) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, "gi"), "");
    out = out.replace(new RegExp(`<${tag}\\b[^>]*/?>`, "gi"), "");
  }
  // on* 事件属性
  out = out.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/gi, "");
  // 危险协议
  out = out.replace(/(href|src|xlink:href)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*'|\s*javascript:[^\s>]*)/gi, "");
  return out;
}

/** 净化 LLM 输出的 HTML：剥危险标签 + on* 属性 + javascript: 链接。DOMParser 主路径 + 正则兜底双保险 */
export function sanitizeAiHtml(html: string): string {
  if (typeof window === "undefined" || typeof DOMParser === "undefined") {
    return sanitizeByRegex(html);
  }
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const walk = (el: Element) => {
      for (const child of [...el.children]) {
        if (BLOCK_TAGS.has(child.tagName)) {
          child.remove();
          continue;
        }
        walk(child);
      }
      for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on")) {
          el.removeAttribute(attr.name);
          continue;
        }
        if ((name === "href" || name === "src" || name === "xlink:href") && /^\s*(javascript|vbscript):/i.test(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    };
    walk(doc.body);
    return doc.body.innerHTML;
  } catch {
    return sanitizeByRegex(html);
  }
}

/** 外链新窗口打开（Tauri webview 内导航会带走整个应用） */
const renderer = {
  link(this: { parser: { parseInline: (tokens: Token[]) => string } }, token: Tokens.Link): string {
    const text = this.parser.parseInline(token.tokens);
    const href = token.href ?? "";
    const safe = /^(https?:|mailto:|#|\/)/i.test(href) ? href : "#";
    return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  },
};

marked.use({ renderer });

/** AI 回复 Markdown → 净化后的 HTML（气泡 innerHTML 用） */
export function renderAiMarkdown(md: string): string {
  const html = marked.parse(md ?? "", { async: false });
  return sanitizeAiHtml(typeof html === "string" ? html : "");
}

/** 存为 .md 的文件名：取首行标题/前 24 字符 slug + 日期，剔路径非法字符 */
export function aiMdFileName(md: string): string {
  const firstLine =
    md
      .split("\n")
      .map((l) => l.replace(/^#{1,6}\s*/, "").replace(/[*_`>#[\]()]/g, "").trim())
      .find((l) => l.length > 0) ?? "AI 内容";
  const slug = firstLine.slice(0, 24).replace(/[\\/:*?"<>|]/g, "").trim() || "AI 内容";
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `${slug}-${stamp}.md`;
}
