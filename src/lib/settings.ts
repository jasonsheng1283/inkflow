// ============================================================
// Inkflow 设置持久化
// - 主题/字号/文档偏好 → localStorage（不含 API Key）
// - API Key → 桌面端钥匙串（按需读写，启动不碰）；Web 端 sessionStorage（会话级）
// ============================================================

import type { AiConfig } from "./ai";
import type { Lang } from "../i18n/dict";
import { tt } from "../i18n";
import { isBodyFont, isCodeFont, type BodyFont, type CodeFont } from "./fonts";
export type { AiConfig, BodyFont, CodeFont };

export interface Settings {
  theme: "light" | "dark" | "system";
  /** accent 色套。default=方向一陶土橙（#C35C3F）；terra=方向三高辨识橙（可浅可深，独立维度） */
  accent: "default" | "terra";
  /** UI 语言（DEFAULT 为 en；首启无存档时按系统语言，不覆盖已存值） */
  language: Lang;
  fontSize: 14 | 16 | 18;
  /** 正文字体。default = tokens.css --font-serif（默认即现状） */
  bodyFont: BodyFont;
  /** 代码字体。default = tokens.css --font-mono。UI 字体不开放 */
  codeFont: CodeFont;
  editorWidth: number; // px
  sidebarVisible: boolean;
  outlineVisible: boolean;
  showWordCount: boolean;
  ai: AiConfig;
  recentFiles: { path: string; name: string; openedAt: number }[];
  /** 欢迎文档是否已从列表隐藏（可删除、可找回，产品决策：欢迎文档=普通文件身份） */
  welcomeHidden?: boolean;
  /**
   * GitHub OAuth App Client ID（公开值）。
   * 需在 GitHub 创建 OAuth App 并勾选 Enable Device Flow。
   * 也可用环境变量 VITE_GITHUB_CLIENT_ID。
   */
  githubClientId?: string;
  /** 上次使用的视图模式（启动记忆；缺省 = preview，0.9.2 反馈3） */
  lastView?: "source" | "split" | "preview";
}

const KEY = "inkflow.settings.v1";
const WEB_SECRET_KEY = "inkflow.ai.secret.v1";
/** 旧版 localStorage apiKey 剥离后的停放处：启动不写钥匙串，按需读取时再迁入 */
const LEGACY_PARK_KEY = "inkflow.ai.legacy.v1";

export const DEFAULT_SETTINGS: Settings = {
  theme: "light",
  accent: "default",
  language: "en",
  fontSize: 16,
  bodyFont: "default",
  codeFont: "default",
  editorWidth: 680,
  sidebarVisible: true,
  outlineVisible: false,
  showWordCount: true,
  ai: {
    baseUrl: "",
    apiKey: "",
    model: "",
  },
  recentFiles: [],
  welcomeHidden: false,
  githubClientId: "",
};

const hasTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function stripSecret(s: Settings): Settings {
  return {
    ...s,
    ai: { ...s.ai, apiKey: "" },
  };
}

/** 仅映射公开 locale 字符串。不读设置、不碰密钥。 */
export function detectSystemLang(locale?: string): Lang {
  const src =
    locale ??
    (typeof navigator !== "undefined"
      ? navigator.language || navigator.languages?.[0] || ""
      : "");
  const lower = src.toLowerCase().replace("_", "-");
  if (lower.startsWith("zh")) return "zh-CN";
  if (lower.startsWith("ja")) return "ja";
  return "en";
}

function normalizeLang(v: unknown): Lang {
  if (v === "zh-CN" || v === "ja" || v === "en") return v;
  return DEFAULT_SETTINGS.language;
}

function normalizeAccent(v: unknown): Settings["accent"] {
  if (v === "terra") return v;
  return DEFAULT_SETTINGS.accent;
}

function normalizeBodyFont(v: unknown): BodyFont {
  return isBodyFont(v) ? v : DEFAULT_SETTINGS.bodyFont;
}

function normalizeCodeFont(v: unknown): CodeFont {
  return isCodeFont(v) ? v : DEFAULT_SETTINGS.codeFont;
}

function readPublicSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    // 首启：无已存设置才读系统语言。已有存档（含仅缺 language 的旧档）不覆盖。
    if (!raw) {
      return {
        ...DEFAULT_SETTINGS,
        language: detectSystemLang(),
        ai: { ...DEFAULT_SETTINGS.ai },
      };
    }
    const parsed = JSON.parse(raw);
    const merged: Settings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      language: normalizeLang(parsed.language),
      accent: normalizeAccent(parsed.accent),
      bodyFont: normalizeBodyFont(parsed.bodyFont),
      codeFont: normalizeCodeFont(parsed.codeFont),
      ai: { ...DEFAULT_SETTINGS.ai, ...parsed.ai, apiKey: "" },
    };
    // 迁移：旧版把 apiKey 写在 localStorage → 从公开设置剥离。
    // 不在启动路径写入钥匙串（那会建 item 并弹窗）；停放到 LEGACY_PARK_KEY，按需读取时再 persist。
    const legacyKey =
      typeof parsed?.ai?.apiKey === "string" && parsed.ai.apiKey
        ? (parsed.ai.apiKey as string)
        : "";
    if (legacyKey) {
      try {
        localStorage.setItem(KEY, JSON.stringify(stripSecret(merged)));
      } catch {
        /* ignore */
      }
      parkLegacyApiKey(legacyKey);
    }
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai } };
  }
}

function parkLegacyApiKey(key: string) {
  try {
    localStorage.setItem(LEGACY_PARK_KEY, key);
  } catch {
    /* ignore */
  }
}

function peekParkedLegacyKey(): string {
  try {
    return localStorage.getItem(LEGACY_PARK_KEY) ?? "";
  } catch {
    return "";
  }
}

function clearParkedLegacyKey() {
  try {
    localStorage.removeItem(LEGACY_PARK_KEY);
  } catch {
    /* ignore */
  }
}

/** 进程内缓存：同一会话只读一次钥匙串 */
let apiKeyCache: string | null = null;
let apiKeyInflight: Promise<string> | null = null;

/** 测试用：清掉进程内密钥缓存 */
export function resetSecretRuntimeForTests() {
  apiKeyCache = null;
  apiKeyInflight = null;
}

/** 按需读取 AI Key（失败/无配置静默回落空串）。启动路径禁止调用。 */
export async function loadApiKey(): Promise<string> {
  if (apiKeyCache !== null) return apiKeyCache;
  if (apiKeyInflight) return apiKeyInflight;
  apiKeyInflight = (async () => {
    try {
      let key = "";
      if (hasTauri()) {
        const { invoke } = await import("@tauri-apps/api/core");
        key = ((await invoke("load_ai_secret")) as string) || "";
      } else {
        key = sessionStorage.getItem(WEB_SECRET_KEY) ?? "";
      }
      if (!key) {
        const parked = peekParkedLegacyKey();
        if (parked) {
          await persistApiKey(parked);
          clearParkedLegacyKey();
          key = parked;
        }
      } else {
        clearParkedLegacyKey();
      }
      apiKeyCache = key;
      return key;
    } catch {
      // 失败不缓存，允许下次按需再试；调用方仍静默得到 ""
      return "";
    } finally {
      apiKeyInflight = null;
    }
  })();
  return apiKeyInflight;
}

/** 显式写入 AI Key。空串且从未读到过 key 时不 invoke（避免建/删占位项弹窗）。已有缓存被清空才走删除。 */
export async function persistApiKey(apiKey: string): Promise<void> {
  try {
    if (!apiKey && !apiKeyCache) {
      apiKeyCache = "";
      return;
    }
    if (apiKeyCache !== null && apiKey === apiKeyCache) return;
    if (hasTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("save_ai_secret", { apiKey });
      apiKeyCache = apiKey;
      return;
    }
    if (apiKey) sessionStorage.setItem(WEB_SECRET_KEY, apiKey);
    else sessionStorage.removeItem(WEB_SECRET_KEY);
    apiKeyCache = apiKey;
  } catch {
    /* ignore */
  }
}

/** 当前值非空则用之，否则按需读钥匙串/密钥槽 */
export async function ensureApiKey(current?: string): Promise<string> {
  const cur = (current ?? "").trim();
  if (cur) return cur;
  return loadApiKey();
}

/** 同步读取公开设置（不含可靠的 apiKey；桌面端密钥需 loadSettingsAsync） */
export function loadSettings(): Settings {
  return readPublicSettings();
}

/** 异步加载完整设置（含 API Key）。仅用户主动进 AI 设置 / 发请求时调用。 */
export async function loadSettingsAsync(): Promise<Settings> {
  const base = readPublicSettings();
  const apiKey = (await loadApiKey()) || base.ai.apiKey;
  return { ...base, ai: { ...base.ai, apiKey } };
}

/** 只持久化公开设置，绝不触发钥匙串读写 */
export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(stripSecret(s)));
  } catch {
    /* ignore */
  }
}

export function pushRecent(settings: Settings, path: string, name: string): Settings {
  const recentFiles = [
    { path, name, openedAt: Date.now() },
    ...settings.recentFiles.filter((f) => f.path !== path),
  ].slice(0, 10);
  return { ...settings, recentFiles };
}

export function removeRecent(settings: Settings, path: string): Settings {
  return { ...settings, recentFiles: settings.recentFiles.filter((f) => f.path !== path) };
}

export function clearRecents(settings: Settings): Settings {
  return { ...settings, recentFiles: [] };
}

/** 相对时间文案：刚刚 / N 分钟前 / N 小时前 / N 天前 */
export function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return tt("time.justNow");
  if (diff < 3_600_000) return tt("time.minAgo", { n: Math.floor(diff / 60_000) });
  if (diff < 86_400_000) return tt("time.hourAgo", { n: Math.floor(diff / 3_600_000) });
  return tt("time.dayAgo", { n: Math.floor(diff / 86_400_000) });
}
