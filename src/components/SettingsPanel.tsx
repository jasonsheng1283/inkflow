import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Sparkles, Sun, Moon, SunMoon, Palette, Flame } from "lucide-react";
import { loadSettingsAsync, Settings } from "../lib/settings";
import {
  BODY_FONT_IDS,
  CODE_FONT_IDS,
  applyFontSettings,
  type BodyFont,
  type CodeFont,
} from "../lib/fonts";
import { aiFetch, isTauriRuntime } from "../lib/ai-http";
import { useI18n, setLang, LANGS } from "../i18n";

const BODY_FONT_I18N: Record<BodyFont, string> = {
  default: "settings.fontDefault",
  system: "settings.fontSystemSerif",
  "source-han": "settings.fontSourceHan",
  georgia: "settings.fontGeorgia",
};

const CODE_FONT_I18N: Record<CodeFont, string> = {
  default: "settings.fontDefault",
  system: "settings.fontSystemMono",
  cascadia: "settings.fontCascadia",
};

/** 把服务端错误响应转成用户可读提示（2026-08-31 用户反馈：原始 JSON 看不懂 + 撑爆布局；i18n 化后随界面语言） */
export function friendlyError(text: string, tr?: (k: string, vars?: Record<string, string | number>) => string): string {
  const t = text.trim();
  if (!t) return "";
  // 翻译函数（默认中文，测试/未注入时兜底）
  const T = (k: string, vars?: Record<string, string | number>) => {
    if (tr) {
      try {
        return tr(k, vars);
      } catch {
        /* fallthrough */
      }
    }
    return k;
  };
  // 尝试解析 JSON（OpenAI 兼容端点常见格式）
  try {
    const j = JSON.parse(t);
    const msg: unknown = j?.error?.message;
    if (typeof msg === "string") {
      // Model "X" is not supported on this endpoint → 最常见，翻译
      const m = msg.match(/Model\s+"([^"]+)"\s+is not supported/i);
      if (m) return T("settings.errModelNotSupported", { m: m[1] });
      // 认证类
      if (/invalid api key|authentication|unauthorized|api key/i.test(msg)) {
        return T("settings.errApiKeyInvalid");
      }
      // 其余保留原文（但截断避免过长）
      return msg.length > 160 ? msg.slice(0, 160) + "…" : msg;
    }
    // eslint-disable-next-line no-empty
  } catch {
    /* 非 JSON，走下面 fallback */
  }
  // 非 JSON：常见纯文本模式
  if (/not supported/i.test(t)) {
    const m = t.match(/Model\s+"([^"]+)"\s+is not supported/i);
    if (m) return T("settings.errModelNotSupported", { m: m[1] });
  }
  if (/invalid api key|authentication|unauthorized/i.test(t)) return T("settings.errApiKeyInvalid");
  return t.length > 160 ? t.slice(0, 160) + "…" : t;
}


export function SettingsPanel({
  settings,
  onSave,
  onApplyFonts,
  onClose,
  onOpenShortcuts,
  onReviewGuide,
}: {
  settings: Settings;
  onSave: (s: Settings, opts?: { persistSecret?: boolean }) => void;
  /** 字体选中即持久化（不关面板、不走保存按钮），与「改了就存」一致 */
  onApplyFonts: (bodyFont: BodyFont, codeFont: CodeFont) => void;
  onClose: () => void;
  onOpenShortcuts: () => void;
  onReviewGuide: () => void;
}) {
  const { t: tr } = useI18n();
  const [draft, setDraft] = useState<Settings>({ ...settings, ai: { ...settings.ai } });
  const secretHydratedRef = useRef(false);
  const hydratedApiKeyRef = useRef("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // 打开设置页才按需读 AI Key（主动语境，无需额外解释）
  useEffect(() => {
    let cancelled = false;
    void loadSettingsAsync().then((full) => {
      if (cancelled) return;
      const loaded = full.ai.apiKey || "";
      secretHydratedRef.current = true;
      hydratedApiKeyRef.current = loaded;
      setDraft((d) => {
        if (d.ai.apiKey) return d;
        return { ...d, ai: { ...d.ai, apiKey: loaded || d.ai.apiKey } };
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 模型可用性检测：GET {baseUrl}/models 验证 key/端点 + POST /chat/completions 真实聊天测试（2026-08-31 产品决策 决策：防假阳性）
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const testConnection = async () => {
    const base = draft.ai.baseUrl.trim().replace(/\/$/, "");
    const key = draft.ai.apiKey.trim();
    const model = draft.ai.model.trim();
    if (!base) {
      setTestResult({ ok: false, msg: tr("settings.fillBaseUrl") });
      return;
    }
    if (!key) {
      setTestResult({ ok: false, msg: tr("settings.fillApiKey") });
      return;
    }
    setTesting(true);
    setTestResult(null);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
      if (isTauriRuntime) {
        // Tauri 后端 reqwest 默认 UA 会被 Cloudflare 拦截，附加浏览器 UA
        headers["User-Agent"] =
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36";
      }
      // 第一步：/models 验证 key/端点（列表可用性）
      let modelCount = "";
      const modelsRes = await aiFetch(`${base}/models`, {
        headers,
        signal: ctrl.signal,
      });
      if (modelsRes.ok) {
        try {
          const data = await modelsRes.json();
          const arr = Array.isArray(data?.data) ? data.data : null;
          if (arr) modelCount = tr("settings.modelsAvailable", { n: arr.length, m: model ?? "" });
        } catch { /* json 解析失败不影响 */ }
      }
      // 第二步：真实聊天测试（验证模型在 /chat/completions 可用——2026-08-31 防「列表通聊天不通」假阳性）
      let chatFailMsg = "";
      if (model) {
        try {
          const chatRes = await aiFetch(`${base}/chat/completions`, {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({
              model,
              messages: [{ role: "user", content: "ping" }],
              stream: false,
              max_tokens: 1,
            }),
            signal: ctrl.signal,
          });
          if (!chatRes.ok) {
            const text = await chatRes.text().catch(() => "");
            if (chatRes.status === 401 || chatRes.status === 403) {
              chatFailMsg = tr("settings.apiKeyInvalid");
            } else {
              chatFailMsg = tr("settings.chatTestFailed", { n: chatRes.status, detail: friendlyError(text, tr) });
            }
          }
        } catch (e) {
          const reason =
            e instanceof DOMException && e.name === "AbortError"
              ? tr("settings.timeout")
              : e instanceof Error && e.name === "AbortError"
                ? tr("settings.timeout")
                : tr("settings.networkError");
          chatFailMsg = tr("settings.chatTestError", { reason });
        }
      }
      clearTimeout(timer);
      if (chatFailMsg) {
        // 聊天测试失败 → 明确失败（即使 /models 通过）
        setTestResult({ ok: false, msg: tr("settings.chatTestWarn") + chatFailMsg });
      } else if (modelsRes.ok) {
        setTestResult({ ok: true, msg: tr("settings.connOk") + modelCount + tr("settings.chatTestOk") });
      } else if (modelsRes.status === 401 || modelsRes.status === 403) {
        setTestResult({ ok: false, msg: tr("settings.apiKeyInvalid") });
      } else if (modelsRes.status === 404) {
        setTestResult({ ok: false, msg: tr("settings.endpoint404") });
      } else {
        setTestResult({ ok: false, msg: tr("settings.connFailedStatus", { n: modelsRes.status }) });
      }
    } catch (e) {
      clearTimeout(timer);
      const reason = e instanceof DOMException && e.name === "AbortError"
        ? tr("settings.timeout")
        : e instanceof Error && e.name === "AbortError"
          ? tr("settings.timeout")
          : tr("settings.networkError");
      const corsHint = !isTauriRuntime
        ? tr("settings.corsNote")
        : "";
      setTestResult({ ok: false, msg: tr("settings.connFailed", { reason, hint: corsHint }) });
    } finally {
      setTesting(false);
    }
  };

  const commitFonts = (bodyFont: BodyFont, codeFont: CodeFont) => {
    setDraft((d) => ({ ...d, bodyFont, codeFont }));
    applyFontSettings(bodyFont, codeFont);
    onApplyFonts(bodyFont, codeFont);
  };

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal modal-m">
        <div className="modal-header">
          <h3>{tr("settings.title")}</h3>
          <button className="icon-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {isTauriRuntime && (
            <div className="settings-section">
              <div className="settings-section-title">已授权路径（桌面端）</div>
              <DesktopPathManager />
            </div>
          )}
          <div className="settings-section">
            <div className="settings-section-title">{tr("settings.sectionAppearance")}</div>
            <label className="field-label">{tr("settings.theme")}</label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {(
                [
                  { v: "light", icon: <Sun size={14} />, label: tr("settings.light") },
                  { v: "dark", icon: <Moon size={14} />, label: tr("settings.dark") },
                  { v: "system", icon: <SunMoon size={14} />, label: tr("settings.system") },
                ] as const
              ).map((t) => (
                <button
                  key={t.v}
                  className={`btn btn-md ${draft.theme === t.v ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setDraft({ ...draft, theme: t.v })}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  {t.icon}
                  {t.label}
                </button>
              ))}
            </div>
            <label className="field-label" style={{ marginTop: 12 }}>{tr("settings.accent")}</label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {(
                [
                  { v: "default", icon: <Palette size={14} />, label: tr("settings.accentDefault") },
                  { v: "terra", icon: <Flame size={14} />, label: tr("settings.accentTerra") },
                ] as const
              ).map((t) => (
                <button
                  key={t.v}
                  className={`btn btn-md ${draft.accent === t.v ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setDraft({ ...draft, accent: t.v })}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  {t.icon}
                  {t.label}
                </button>
              ))}
            </div>
            <label className="field-label" style={{ marginTop: 12 }}>{tr("settings.fontSize")}</label>
            <div style={{ display: "flex", gap: 8 }}>
              {([14, 16, 18] as const).map((s) => (
                <button
                  key={s}
                  className={`btn btn-md ${draft.fontSize === s ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setDraft({ ...draft, fontSize: s })}
                >
                  {s}px
                </button>
              ))}
            </div>
            <label className="field-label" style={{ marginTop: 12 }}>{tr("settings.bodyFont")}</label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {BODY_FONT_IDS.map((id) => (
                <button
                  key={id}
                  className={`btn btn-md ${draft.bodyFont === id ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => commitFonts(id, draft.codeFont)}
                >
                  {tr(BODY_FONT_I18N[id])}
                </button>
              ))}
            </div>
            <label className="field-label" style={{ marginTop: 12 }}>{tr("settings.codeFont")}</label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {CODE_FONT_IDS.map((id) => (
                <button
                  key={id}
                  className={`btn btn-md ${draft.codeFont === id ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => commitFonts(draft.bodyFont, id)}
                >
                  {tr(CODE_FONT_I18N[id])}
                </button>
              ))}
            </div>
            <div className="settings-font-preview">
              <div className="field-label">{tr("settings.fontPreview")}</div>
              <p className="settings-font-preview-body">{tr("settings.fontPreviewBody")}</p>
              <p className="settings-font-preview-code">{tr("settings.fontPreviewCode")}</p>
            </div>
            <label className="field-label" style={{ marginTop: 12 }}>{tr("settings.language")}</label>
            <div style={{ display: "flex", gap: 8 }}>
              {LANGS.map((l) => (
                <button
                  key={l.code}
                  className={`btn btn-md ${draft.language === l.code ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => {
                    const next = { ...draft, language: l.code };
                    setDraft(next);
                    setLang(l.code);
                    onSave(next);
                  }}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">{tr("settings.aiSectionTitle")}</div>
            <label className="field-label">{tr("settings.baseUrl")}</label>
            <input
              className="input"
              value={draft.ai.baseUrl}
              onChange={(e) => setDraft({ ...draft, ai: { ...draft.ai, baseUrl: e.target.value } })}
              placeholder="https://api.openai.com/v1"
            />
            <label className="field-label" style={{ marginTop: 10 }}>{tr("settings.apiKey")}</label>
            <input
              className="input"
              type="password"
              value={draft.ai.apiKey}
              onChange={(e) => setDraft({ ...draft, ai: { ...draft.ai, apiKey: e.target.value } })}
              placeholder="sk-..."
            />
            <label className="field-label" style={{ marginTop: 10 }}>{tr("settings.model")}</label>
            <input
              className="input"
              value={draft.ai.model}
              onChange={(e) => setDraft({ ...draft, ai: { ...draft.ai, model: e.target.value } })}
              placeholder="gpt-4o-mini"
            />
            <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
              <button
                className="btn btn-secondary btn-md"
                style={{ whiteSpace: "nowrap" }}
                disabled={testing}
                onClick={() => void testConnection()}
              >
                {testing ? tr("settings.testing") : tr("settings.testConn")}
              </button>
              {testResult && (
                <span
                  style={{
                    display: "block",
                    fontSize: 12.5,
                    lineHeight: 1.5,
                    color: testResult.ok ? "var(--accent)" : "var(--danger)",
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                    overflowWrap: "break-word",
                  }}
                >
                  {testResult.msg}
                </span>
              )}
            </div>
            <div className="field-hint">
              {tr("settings.aiPrivacyNote")}
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">{tr("settings.githubSectionTitle")}</div>
            <label className="field-label">{tr("settings.clientId")}</label>
            <input
              className="input"
              value={draft.githubClientId ?? ""}
              onChange={(e) => setDraft({ ...draft, githubClientId: e.target.value })}
              placeholder="Iv1.xxxxxxxx 或 OAuth App 的 Client ID"
            />
            <div className="field-hint">
              {tr("settings.githubHint")}
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">{tr("settings.sectionShortcuts")}</div>
            <button
              className="btn btn-secondary btn-md"
              onClick={() => {
                onClose();
                onOpenShortcuts();
              }}
            >
              <Keyboard size={14} /> {tr("settings.viewAllShortcuts")}
            </button>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">{tr("settings.sectionWelcome")}</div>
            <button className="btn btn-secondary btn-md" onClick={onReviewGuide}>
              <Sparkles size={14} /> {tr("settings.recreateWelcome")}
            </button>
            <div className="field-hint">{tr("settings.welcomeHint")}</div>
          </div>
        </div>

<div className="modal-footer">
          <button className="btn btn-ghost btn-md" onClick={onClose}>{tr("common.cancel")}</button>
          <button
            className="btn btn-primary btn-md"
            onClick={() =>
              onSave(draft, {
                // 仅当 API Key 相对已读值发生变化才写钥匙串（改主题/语言不碰）
                persistSecret: secretHydratedRef.current
                  ? draft.ai.apiKey !== hydratedApiKeyRef.current
                  : Boolean(draft.ai.apiKey),
              })
            }
          >
            {tr("settings.saveBtn")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 桌面端「已授权路径」管理：列表展示 + 移除（产品需求2 要求） */
function DesktopPathManager() {
  const [paths, setPaths] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const list = (await invoke("list_allowed_paths")) as string[];
      setPaths(list);
      setError(null);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const remove = async (path: string) => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("remove_allowed_path", { path });
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div>
      {loading ? (
        <div className="field-hint">加载中…</div>
      ) : paths.length === 0 ? (
        <div className="field-hint">尚未授权任何目录。通过「打开文件/文件夹」或拖拽文件时会弹出授权。</div>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {paths.map((p) => (
            <li
              key={p}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                padding: "4px 0",
                borderBottom: "1px solid var(--border-color, #333)",
                fontSize: 13,
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p}>
                {p}
              </span>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => void remove(p)}
                style={{ flexShrink: 0 }}
              >
                移除
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <div className="field-hint" style={{ color: "var(--danger-color, #f66)" }}>{error}</div>}
    </div>
  );
}
