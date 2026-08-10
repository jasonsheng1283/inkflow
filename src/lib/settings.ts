// ============================================================
// Inkflow 设置持久化
// - 主题/字号/文档偏好 → localStorage（不含 API Key）
// - API Key → 桌面端 Tauri 应用数据目录；Web 端 sessionStorage（会话级，降低持久窃取面）
// ============================================================

import type { AiConfig } from "./ai";
import type { Lang } from "../i18n/dict";
import { tt } from "../i18n";
export type { AiConfig };

export interface Settings {
  theme: "light" | "dark";
  /** UI 语言（默认英文；切换即时生效，欢迎文档按初始化时的语言保留） */
  language: Lang;
  fontSize: 14 | 16 | 18;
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
}

const KEY = "inkflow.settings.v1";
const WEB_SECRET_KEY = "inkflow.ai.secret.v1";

export const DEFAULT_SETTINGS: Settings = {
  theme: "light",
  language: "en",
  fontSize: 16,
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

function readPublicSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai } };
    const parsed = JSON.parse(raw);
    const merged: Settings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      ai: { ...DEFAULT_SETTINGS.ai, ...parsed.ai, apiKey: "" },
    };
    // 迁移：旧版把 apiKey 写在 localStorage → 立刻剥离并改存密钥槽
    const legacyKey =
      typeof parsed?.ai?.apiKey === "string" && parsed.ai.apiKey
        ? (parsed.ai.apiKey as string)
        : "";
    if (legacyKey) {
      merged.ai.apiKey = legacyKey;
      try {
        localStorage.setItem(KEY, JSON.stringify(stripSecret(merged)));
      } catch {
        /* ignore */
      }
      void persistApiKey(legacyKey);
    }
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai } };
  }
}

async function loadApiKey(): Promise<string> {
  try {
    if (hasTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      return ((await invoke("load_ai_secret")) as string) || "";
    }
    return sessionStorage.getItem(WEB_SECRET_KEY) ?? "";
  } catch {
    return "";
  }
}

async function persistApiKey(apiKey: string): Promise<void> {
  try {
    if (hasTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("save_ai_secret", { apiKey });
      return;
    }
    if (apiKey) sessionStorage.setItem(WEB_SECRET_KEY, apiKey);
    else sessionStorage.removeItem(WEB_SECRET_KEY);
  } catch {
    /* ignore */
  }
}

/** 同步读取公开设置（不含可靠的 apiKey；桌面端密钥需 loadSettingsAsync） */
export function loadSettings(): Settings {
  return readPublicSettings();
}

/** 异步加载完整设置（含 API Key） */
export async function loadSettingsAsync(): Promise<Settings> {
  const base = readPublicSettings();
  const apiKey = (await loadApiKey()) || base.ai.apiKey;
  return { ...base, ai: { ...base.ai, apiKey } };
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(stripSecret(s)));
  } catch {
    /* ignore */
  }
  void persistApiKey(s.ai.apiKey ?? "");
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
