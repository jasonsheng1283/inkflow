// ============================================================
// Inkflow AI 客户端 — OpenAI 兼容 API，SSE 流式
// 仅前端直连用户自备的模型 API，不上传文档到任何第三方服务器
// ============================================================
import { aiFetch, isTauriRuntime, shouldAttachUserAgent } from "./ai-http";
import { tt } from "../i18n";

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
      : tt("settings.corsNote");
    throw new AiError(tt("ai.errConnect", { hint: corsHint }));
  }

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    if (resp.status === 401 || resp.status === 403) {
      throw new AiError(tt("ai.errApiKey"), resp.status);
    }
    if (resp.status === 429) {
      throw new AiError(tt("ai.errRateLimit"), resp.status);
    }
    throw new AiError(`模型服务返回错误 ${resp.status}${text ? `：${text.slice(0, 120)}` : ""}`, resp.status);
  }

  if (!resp.body) throw new AiError(tt("ai.errNoBody"));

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
    throw new AiError(tt("ai.errStreamBroken"));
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
    label: "aiCommands.polish",
    icon: "✨",
    shortcut: "F1",
    needsSelection: true,
    prompt: (s) =>
      tt("aiPrompts.polish", { s }),
  },
  {
    id: "rewrite",
    label: "aiCommands.rewrite",
    icon: "✍️",
    shortcut: "F2",
    needsSelection: true,
    prompt: (s) =>
      tt("aiPrompts.rewrite", { s }),
  },
  {
    id: "expand",
    label: "aiCommands.expand",
    icon: "📝",
    shortcut: "F3",
    needsSelection: true,
    prompt: (s) =>
      tt("aiPrompts.expand", { s }),
  },
  {
    id: "shrink",
    label: "aiCommands.abbreviate",
    icon: "✂️",
    shortcut: "F4",
    needsSelection: true,
    prompt: (s) =>
      tt("aiPrompts.shrink", { s }),
  },
  {
    id: "continue",
    label: "aiCommands.continue",
    icon: "➕",
    needsSelection: false,
    prompt: (s) =>
      tt("aiPrompts.continue", { s }),
  },
  {
    id: "translate",
    label: "aiCommands.translate",
    icon: "🔁",
    needsSelection: true,
    prompt: (s) =>
      tt("aiPrompts.translate", { s }),
  },
  {
    id: "title",
    label: "aiCommands.generateTitle",
    icon: "🏷️",
    needsSelection: false,
    prompt: (s) =>
      tt("aiPrompts.title", { s }),
  },
];

export function buildSystemPrompt(): string {
  return tt("aiPrompts.system");
}
