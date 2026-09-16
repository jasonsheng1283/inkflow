import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));

import {
  DEFAULT_SETTINGS,
  ensureApiKey,
  loadApiKey,
  loadSettings,
  loadSettingsAsync,
  persistApiKey,
  resetSecretRuntimeForTests,
  saveSettings,
} from "./settings";

const SETTINGS_KEY = "inkflow.settings.v1";
const LEGACY_PARK_KEY = "inkflow.ai.legacy.v1";
const WEB_SECRET_KEY = "inkflow.ai.secret.v1";

const memory = new Map<string, string>();
const session = new Map<string, string>();

function installWebStorage() {
  memory.clear();
  session.clear();
  const localStorage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, String(v));
    },
    removeItem: (k: string) => {
      memory.delete(k);
    },
    clear: () => memory.clear(),
  };
  const sessionStorage = {
    getItem: (k: string) => session.get(k) ?? null,
    setItem: (k: string, v: string) => {
      session.set(k, String(v));
    },
    removeItem: (k: string) => {
      session.delete(k);
    },
    clear: () => session.clear(),
  };
  const store = { localStorage, sessionStorage };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorage });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: sessionStorage });
  Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
  void store; // defineProperty 已足够；Object.assign 会给只读属性赋值报错
}

function enableTauri() {
  Object.defineProperty(globalThis, "__TAURI_INTERNALS__", { configurable: true, writable: true, value: {} });
}

function disableTauri() {
  delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
}

beforeEach(() => {
  installWebStorage();
  disableTauri();
  invoke.mockReset();
  resetSecretRuntimeForTests();
});

describe("saveSettings 不触发钥匙串", () => {
  it("空 apiKey 也不 invoke（侧栏/大纲等非敏感开关路径）", async () => {
    enableTauri();
    saveSettings({ ...DEFAULT_SETTINGS, sidebarVisible: false, ai: { ...DEFAULT_SETTINGS.ai, apiKey: "" } });
    await Promise.resolve();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("settings 对象里带着 apiKey 也不 invoke", async () => {
    enableTauri();
    saveSettings({
      ...DEFAULT_SETTINGS,
      outlineVisible: true,
      ai: { ...DEFAULT_SETTINGS.ai, apiKey: "sk-should-not-write" },
    });
    await Promise.resolve();
    expect(invoke).not.toHaveBeenCalled();
    const stored = JSON.parse(memory.get(SETTINGS_KEY) ?? "{}");
    expect(stored.ai.apiKey).toBe("");
  });
});

describe("启动路径不读/不写钥匙串", () => {
  it("loadSettings 同步读公开设置，不 invoke", () => {
    enableTauri();
    memory.set(
      SETTINGS_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        ai: { baseUrl: "https://api.example.com/v1", apiKey: "sk-legacy", model: "x" },
      })
    );
    const s = loadSettings();
    expect(s.ai.apiKey).toBe("");
    expect(s.ai.baseUrl).toBe("https://api.example.com/v1");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("旧版 localStorage apiKey 只停放、启动不 persist", () => {
    enableTauri();
    memory.set(
      SETTINGS_KEY,
      JSON.stringify({
        theme: "light",
        ai: { apiKey: "sk-legacy-park" },
      })
    );
    const s = loadSettings();
    expect(s.ai.apiKey).toBe("");
    expect(memory.get(LEGACY_PARK_KEY)).toBe("sk-legacy-park");
    const stored = JSON.parse(memory.get(SETTINGS_KEY) ?? "{}");
    expect(stored.ai.apiKey).toBe("");
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("theme 三态存储兼容", () => {
  it("旧档 light/dark 原样读出，无需迁移", () => {
    memory.set(SETTINGS_KEY, JSON.stringify({ theme: "dark" }));
    expect(loadSettings().theme).toBe("dark");
    memory.set(SETTINGS_KEY, JSON.stringify({ theme: "light" }));
    expect(loadSettings().theme).toBe("light");
  });

  it("system 可持久化并读回", () => {
    saveSettings({ ...DEFAULT_SETTINGS, theme: "system" });
    expect(loadSettings().theme).toBe("system");
  });

  it("无 theme 字段时默认 light", () => {
    memory.set(SETTINGS_KEY, JSON.stringify({ fontSize: 16 }));
    expect(loadSettings().theme).toBe("light");
  });
});

describe("按需读取才碰密钥槽", () => {
  it("loadApiKey 在桌面端 invoke load_ai_secret", async () => {
    enableTauri();
    invoke.mockResolvedValue("sk-from-keychain");
    await expect(loadApiKey()).resolves.toBe("sk-from-keychain");
    expect(invoke).toHaveBeenCalledWith("load_ai_secret");
    expect(invoke.mock.calls.some((c) => c[0] === "load_github_secret")).toBe(false);
  });

  it("钥匙串为空时才把停放的 legacy key 迁入（save_ai_secret）", async () => {
    enableTauri();
    memory.set(LEGACY_PARK_KEY, "sk-parked");
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "load_ai_secret") return "";
      if (cmd === "save_ai_secret") return undefined;
      throw new Error(`unexpected ${cmd}`);
    });
    await expect(loadApiKey()).resolves.toBe("sk-parked");
    expect(invoke).toHaveBeenCalledWith("save_ai_secret", { apiKey: "sk-parked" });
    expect(memory.get(LEGACY_PARK_KEY)).toBeUndefined();
  });

  it("loadSettingsAsync 才读 key，且失败静默空串", async () => {
    enableTauri();
    invoke.mockRejectedValue(new Error("denied"));
    const s = await loadSettingsAsync();
    expect(s.ai.apiKey).toBe("");
  });

  it("ensureApiKey 已有值则不 invoke", async () => {
    enableTauri();
    await expect(ensureApiKey("sk-in-memory")).resolves.toBe("sk-in-memory");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("persistApiKey 空串且无缓存时不 invoke（非敏感保存不得建占位项）", async () => {
    enableTauri();
    await persistApiKey("");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("persistApiKey 显式写入 / 清空已有 key 才 invoke save_ai_secret", async () => {
    enableTauri();
    invoke.mockResolvedValue(undefined);
    await persistApiKey("sk-new");
    expect(invoke).toHaveBeenCalledWith("save_ai_secret", { apiKey: "sk-new" });
    invoke.mockClear();
    await persistApiKey("sk-new");
    expect(invoke).not.toHaveBeenCalled();
    await persistApiKey("");
    expect(invoke).toHaveBeenCalledWith("save_ai_secret", { apiKey: "" });
    expect(invoke.mock.calls.some((c) => c[0] === "load_github_secret")).toBe(false);
  });

  it("Web 端走 sessionStorage，不 invoke", async () => {
    session.set(WEB_SECRET_KEY, "sk-web");
    await expect(loadApiKey()).resolves.toBe("sk-web");
    expect(invoke).not.toHaveBeenCalled();
  });
});
