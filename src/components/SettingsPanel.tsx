import { useEffect, useState } from "react";
import { Keyboard, Sparkles } from "lucide-react";
import { Settings } from "../lib/settings";
import { aiFetch, isTauriRuntime } from "../lib/ai-http";
import { useI18n, setLang, LANGS } from "../i18n";

export function SettingsPanel({
  settings,
  onSave,
  onClose,
  onOpenShortcuts,
  onOpenWelcome,
  onRecreateWelcome,
}: {
  settings: Settings;
  onSave: (s: Settings) => void;
  onClose: () => void;
  onOpenShortcuts: () => void;
  onOpenWelcome: () => void;
  onRecreateWelcome: () => void;
}) {
  const { t: tr } = useI18n();
  const [draft, setDraft] = useState<Settings>({ ...settings, ai: { ...settings.ai } });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // 模型可用性检测：GET {baseUrl}/models 验证 key/端点
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const testConnection = async () => {
    const base = draft.ai.baseUrl.trim().replace(/\/$/, "");
    const key = draft.ai.apiKey.trim();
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
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
      if (isTauriRuntime) {
        // Tauri 后端 reqwest 默认 UA 会被 Cloudflare 拦截，附加浏览器 UA
        headers["User-Agent"] =
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36";
      }
      const res = await aiFetch(`${base}/models`, {
        headers,
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        let modelCount = "";
        try {
          const data = await res.json();
          const arr = Array.isArray(data?.data) ? data.data : null;
          if (arr) modelCount = tr("settings.modelsAvailable", { n: arr.length, m: draft.ai.model ?? "" });
        } catch { /* json 解析失败不影响 */ }
        setTestResult({ ok: true, msg: tr("settings.connOk") + modelCount });
      } else if (res.status === 401 || res.status === 403) {
        setTestResult({ ok: false, msg: tr("settings.apiKeyInvalid") });
      } else if (res.status === 404) {
        setTestResult({ ok: false, msg: tr("settings.endpoint404") });
      } else {
        setTestResult({ ok: false, msg: tr("settings.connFailedStatus", { n: res.status }) });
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

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal modal-m">
        <div className="modal-header">
          <h3>{tr("settings.title")}</h3>
          <button className="icon-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="settings-section">
            <div className="settings-section-title">{tr("settings.sectionAppearance")}</div>
            <label className="field-label">{tr("settings.theme")}</label>
            <div style={{ display: "flex", gap: 8 }}>
              {(["light", "dark"] as const).map((t) => (
                <button
                  key={t}
                  className={`btn btn-md ${draft.theme === t ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setDraft({ ...draft, theme: t })}
                >
                  {t === "light" ? tr("settings.light") : tr("settings.dark")}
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
                    fontSize: 12.5,
                    lineHeight: 1.5,
                    color: testResult.ok ? "var(--accent)" : "#c0392b",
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
            {settings.welcomeHidden ? (
              <button className="btn btn-secondary btn-md" onClick={onRecreateWelcome}>
                <Sparkles size={14} /> {tr("settings.recreateWelcome")}
              </button>
            ) : (
              <button className="btn btn-secondary btn-md" onClick={onOpenWelcome}>
                <Sparkles size={14} /> {tr("settings.openWelcome")}
              </button>
            )}
            <div className="field-hint">{tr("settings.welcomeHint")}</div>
          </div>
        </div>

<div className="modal-footer">
          <button className="btn btn-ghost btn-md" onClick={onClose}>{tr("common.cancel")}</button>
          <button className="btn btn-primary btn-md" onClick={() => onSave(draft)}>
            {tr("settings.saveBtn")}
          </button>
        </div>
      </div>
    </div>
  );
}
