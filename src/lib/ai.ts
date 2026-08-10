// ============================================================
// Inkflow AI 客户端 — OpenAI 兼容 API，SSE 流式
// 仅前端直连用户自备的模型 API，不上传文档到任何第三方服务器
// ============================================================
import { aiFetch, isTauriRuntime, shouldAttachUserAgent } from "./ai-http";

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** AI 配置（来自设置） */
export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AiStreamOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: AiMessage[];
  temperature?: number;
  onDelta: (text: string) => void;
  onStatus?: (status: "connecting" | "thinking" | "generating") => void;
  signal?: AbortSignal;
}

export class AiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "AiError";
    this.status = status;
  }
}

/** 简单字符串 diff —— 对比原文与 AI 产出，返回逐字符 diff 标注 */
export interface DiffSegment {
  text: string;
  type: "same" | "added" | "removed";
}

export function simpleDiff(original: string, revised: string): DiffSegment[] {
  // 用 LCS 逐词 diff（按空白分词），足够用于润色对比视图
  const a = original.split(/(\s+)/);
  const b = revised.split(/(\s+)/);
  const n = a.length;
  const m = b.length;
  // 超长选区降级：避免 O(n×m) 卡死主线程
  if (n * m > 200_000) {
    if (original === revised) return [{ text: original, type: "same" }];
    return [
      { text: original, type: "removed" },
      { text: revised, type: "added" },
    ];
  }
  // dp[i][j] = LCS length
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const segs: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      segs.push({ text: a[i], type: "same" });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      segs.push({ text: a[i], type: "removed" });
      i++;
    } else {
      segs.push({ text: b[j], type: "added" });
      j++;
    }
  }
  while (i < n) segs.push({ text: a[i++], type: "removed" });
  while (j < m) segs.push({ text: b[j++], type: "added" });
  return segs;
}

export async function streamChat(opts: AiStreamOptions): Promise<string> {
  const { baseUrl, apiKey, model, messages, onDelta, onStatus, signal } = opts;
  onStatus?.("connecting");
  const url = baseUrl.replace(/\/+$/, "") + "/chat/completions";

  let resp: Response;
  try {
    // 浏览器 fetch 禁止手动设置 User-Agent（forbidden header），仅在非浏览器环境添加
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
    if (typeof window === "undefined" || shouldAttachUserAgent()) {
      headers["User-Agent"] =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36";
    }
    resp = await aiFetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        temperature: opts.temperature ?? 0.8,
      }),
      signal,
    });
  } catch (e: unknown) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    if (e instanceof Error && e.name === "AbortError") throw e;
    if (isTauriRuntime && e instanceof Error && /abort/i.test(e.message)) throw new DOMException("Aborted", "AbortError");
    const corsHint = isTauriRuntime
      ? ""
      : "（Web 版直连受浏览器 CORS 限制，建议使用桌面版，或把 Base URL 指向支持跨域的代理）";
    throw new AiError(`无法连接到模型服务，请检查网络或 API 地址${corsHint}`);
  }

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    if (resp.status === 401 || resp.status === 403) {
      throw new AiError("API Key 无效或无权访问（401/403）", resp.status);
    }
    if (resp.status === 429) {
      throw new AiError("请求过于频繁（429），请稍后再试", resp.status);
    }
    throw new AiError(`模型服务返回错误 ${resp.status}${text ? `：${text.slice(0, 120)}` : ""}`, resp.status);
  }

  if (!resp.body) throw new AiError("响应无内容流");

  onStatus?.("generating");
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let full = "";
  let buffer = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const json = JSON.parse(payload);
          const delta: string = json.choices?.[0]?.delta?.content ?? "";
          if (delta) {
            full += delta;
            onDelta(delta);
          }
        } catch {
          /* ignore partial json */
        }
      }
    }
  } catch (e: unknown) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    if (e instanceof Error && e.name === "AbortError") throw e;
    if (isTauriRuntime && e instanceof Error && /abort/i.test(e.message)) throw new DOMException("Aborted", "AbortError");
    throw new AiError("流式读取中断");
  }

  return full;
}

/** 生成指令模板 */
export interface AiCommand {
  id: string;
  label: string;
  icon: string;
  prompt: (selection: string) => string;
  needsSelection: boolean;
  shortcut?: string;
}

export const AI_COMMANDS: AiCommand[] = [
  {
    id: "polish",
    label: "润色",
    icon: "✨",
    shortcut: "F1",
    needsSelection: true,
    prompt: (s) =>
      `请对下面的文字进行润色：修正语法、优化表达，保持原意不变，输出优化后的完整文本。\n\n原文：\n${s}`,
  },
  {
    id: "rewrite",
    label: "改写",
    icon: "✍️",
    shortcut: "F2",
    needsSelection: true,
    prompt: (s) =>
      `请改写下面的文字，用不同的表达方式重述，保持原意，输出改写后的完整文本。\n\n原文：\n${s}`,
  },
  {
    id: "expand",
    label: "扩写",
    icon: "📝",
    shortcut: "F3",
    needsSelection: true,
    prompt: (s) =>
      `请扩写下面的文字：在保留原意的基础上，补充细节、例子和层次，使内容更丰满完整，输出扩写后的完整文本。\n\n原文：\n${s}`,
  },
  {
    id: "shrink",
    label: "缩写",
    icon: "✂️",
    shortcut: "F4",
    needsSelection: true,
    prompt: (s) =>
      `请缩写下面的文字：压缩冗余表达，保留核心信息，使其更简洁凝练，输出缩写后的完整文本。\n\n原文：\n${s}`,
  },
  {
    id: "continue",
    label: "续写",
    icon: "➕",
    needsSelection: false,
    prompt: (s) =>
      `请基于下面的文字自然续写下去，保持相同的风格和语气，直接输出续写内容（不要重复原文）。\n\n已有内容：\n${s}`,
  },
  {
    id: "translate",
    label: "翻译",
    icon: "🔁",
    needsSelection: true,
    prompt: (s) =>
      `请将下面的文字翻译成英文（若原文为英文则翻译成中文），保留原有 Markdown 格式，直接输出翻译结果。\n\n原文：\n${s}`,
  },
  {
    id: "title",
    label: "生成标题",
    icon: "🏷️",
    needsSelection: false,
    prompt: (s) =>
      `请为下面的内容生成 3 个简洁有力的标题候选，每个标题一行，不要编号。\n\n内容：\n${s}`,
  },
];

export function buildSystemPrompt(): string {
  return `你是一个嵌入在 Markdown 编辑器里的写作助手，名字叫 Inkflow。你的定位是「写作者的笔」：
- 输出必须保持 Markdown 格式，与正文风格一致
- 内容直接进入文档流，用户会直接使用，不要输出解释性文字、不要用引号包裹、不要输出多余说明
- 除非要求翻译，否则使用与原文相同的语言
- 保持简洁克制，不堆砌形容词`;
}
