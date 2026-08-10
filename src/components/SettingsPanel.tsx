import { useEffect, useState } from "react";
import { Keyboard, Sparkles } from "lucide-react";
import { Settings } from "../lib/settings";
import { aiFetch, isTauriRuntime } from "../lib/ai-http";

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
      setTestResult({ ok: false, msg: "请先填写 API Base URL" });
      return;
    }
    if (!key) {
      setTestResult({ ok: false, msg: "请先填写 API Key" });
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
          if (arr) modelCount = `（${arr.length} 个可用模型${draft.ai.model ? `，包含「${draft.ai.model}」${arr.some((m: { id?: string }) => m.id === draft.ai.model) ? "✓" : "✗ 未找到"}` : ""}）`;
        } catch { /* json 解析失败不影响 */ }
        setTestResult({ ok: true, msg: `✓ 连接成功${modelCount}` });
      } else if (res.status === 401 || res.status === 403) {
        setTestResult({ ok: false, msg: "✗ API Key 无效或已过期（401/403）" });
      } else if (res.status === 404) {
        setTestResult({ ok: false, msg: "✗ 端点不正确（404）——检查 Base URL 是否以 /v1 结尾，或换 /chat/completions 测试" });
      } else {
        setTestResult({ ok: false, msg: `✗ 服务返回 ${res.status}——检查 Base URL 是否正确` });
      }
    } catch (e) {
      clearTimeout(timer);
      const reason = e instanceof DOMException && e.name === "AbortError"
        ? "超时（12s）"
        : e instanceof Error && e.name === "AbortError"
          ? "超时（12s）"
          : "网络错误或 CORS 受限";
      const corsHint = !isTauriRuntime
        ? "（Web 端直连受 CORS 限制，建议使用桌面版，或把 Base URL 指向支持跨域的代理）"
        : "";
      setTestResult({ ok: false, msg: `✗ 无法连接：${reason}${corsHint}` });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal modal-m">
        <div className="modal-header">
          <h3>设置</h3>
          <button className="icon-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="settings-section">
            <div className="settings-section-title">外观</div>
            <label className="field-label">主题</label>
            <div style={{ display: "flex", gap: 8 }}>
              {(["light", "dark"] as const).map((t) => (
                <button
                  key={t}
                  className={`btn btn-md ${draft.theme === t ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setDraft({ ...draft, theme: t })}
                >
                  {t === "light" ? "☀️ 浅色" : "🌙 暗色"}
                </button>
              ))}
            </div>
            <label className="field-label" style={{ marginTop: 12 }}>正文字号</label>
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
          </div>

          <div className="settings-section">
            <div className="settings-section-title">AI 模型（OpenAI 兼容）</div>
            <label className="field-label">API Base URL</label>
            <input
              className="input"
              value={draft.ai.baseUrl}
              onChange={(e) => setDraft({ ...draft, ai: { ...draft.ai, baseUrl: e.target.value } })}
              placeholder="https://api.openai.com/v1"
            />
            <label className="field-label" style={{ marginTop: 10 }}>API Key</label>
            <input
              className="input"
              type="password"
              value={draft.ai.apiKey}
              onChange={(e) => setDraft({ ...draft, ai: { ...draft.ai, apiKey: e.target.value } })}
              placeholder="sk-..."
            />
            <label className="field-label" style={{ marginTop: 10 }}>模型</label>
            <input
              className="input"
              value={draft.ai.model}
              onChange={(e) => setDraft({ ...draft, ai: { ...draft.ai, model: e.target.value } })}
              placeholder="deepseek-v4-flash"
            />
            <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
              <button
                className="btn btn-secondary btn-md"
                style={{ whiteSpace: "nowrap" }}
                disabled={testing}
                onClick={() => void testConnection()}
              >
                {testing ? "检测中…" : "测试连接"}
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
              AI 请求由你的客户端直连模型服务，文档不上传任何第三方服务器。使用你自己的 API Key 即可免费使用 AI 功能。
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">GitHub 发布（OAuth）</div>
            <label className="field-label">OAuth App Client ID</label>
            <input
              className="input"
              value={draft.githubClientId ?? ""}
              onChange={(e) => setDraft({ ...draft, githubClientId: e.target.value })}
              placeholder="Iv1.xxxxxxxx 或 OAuth App 的 Client ID"
            />
            <div className="field-hint">
              在 GitHub → Settings → Developer settings → OAuth Apps 创建应用，勾选
              <code> Enable Device Flow</code>。Client ID 为公开值；无需填写 Client Secret。
              桌面端用「用 GitHub 登录」完成授权；也可设环境变量 <code>VITE_GITHUB_CLIENT_ID</code>。
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">快捷键</div>
            <button
              className="btn btn-secondary btn-md"
              onClick={() => {
                onClose();
                onOpenShortcuts();
              }}
            >
              <Keyboard size={14} /> 查看全部快捷键（Ctrl+/）
            </button>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">欢迎</div>
            {settings.welcomeHidden ? (
              <button className="btn btn-secondary btn-md" onClick={onRecreateWelcome}>
                <Sparkles size={14} /> 重新创建欢迎文档
              </button>
            ) : (
              <button className="btn btn-secondary btn-md" onClick={onOpenWelcome}>
                <Sparkles size={14} /> 打开欢迎文档
              </button>
            )}
            <div className="field-hint">欢迎文档为内置内容，可随时重新打开。</div>
          </div>
        </div>

<div className="modal-footer">
          <button className="btn btn-ghost btn-md" onClick={onClose}>取消</button>
          <button className="btn btn-primary btn-md" onClick={() => onSave(draft)}>
            保存设置
          </button>
        </div>
      </div>
    </div>
  );
}
