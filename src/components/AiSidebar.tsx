// ============================================================
// Inkflow AI 侧栏 — 会话绑定文档的多轮对话（第三轮重构，产品决策）
// 大原则：AI 对话绑定当前文档——每篇文档独立会话历史，切文档切会话
// 上下文逻辑：有选区=自动引用（选中即显、取消即隐）；无选区=默认全文
// 上下文 = 全文/引用 + 可选跨文档 + 最近 6 轮历史；多轮流式渲染；关闭后会话保留（localStorage）
// ============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { streamChat, buildSystemPrompt, AiConfig } from "../lib/ai";
import { isTauriRuntime } from "../lib/ai-http";
import { ensureApiKey } from "../lib/settings";
import {
  AiSession,
  ChatMessage,
  loadDocSessions,
  persistDocSessions,
  newAiSession,
} from "../lib/ai-sessions";
import {
  appendCrossDocContext,
  CROSS_DOC_MAX,
  crossDocLabel,
  type CrossDocPiece,
} from "../lib/ai-cross-doc";
import { Send, X, Copy, CornerDownLeft, ChevronDown, Quote, FilePenLine, Files, Save } from "lucide-react";
import { ConfirmDialog } from "./ConfirmDialog";
import { unwrapAiMarkdown } from "../lib/ai-writeback";
import { renderAiMarkdown, aiMdFileName } from "../lib/ai-md";
import { getFs } from "../lib/fs";
import { useI18n } from "../i18n";

export type AiSiblingDoc = { path: string; name: string };

interface Props {
  aiConfig: AiConfig;
  /** 当前文档标识：会话按它隔离 */
  docPath: string;
  docName: string;
  /** 编辑器当前选中文本（父级已节流） */
  selectionText: string;
  /** 当前文档全文 */
  fullDoc: string;
  /** 文档集中除当前外的可附加文档（跨文档问答） */
  siblingDocs: AiSiblingDoc[];
  /** 按 path 读取附加文档正文 */
  loadDocContent: (path: string) => Promise<string>;
  onClose: () => void;
  /** 插入到光标处：父级以提案块形式接管 */
  onInsert: (text: string) => void;
  /** 用 AI 回复替换整篇文档（R2 全文写回） */
  onReplaceDoc: (text: string) => void;
}

export function AiSidebar({
  aiConfig,
  docPath,
  docName,
  selectionText,
  fullDoc,
  siblingDocs,
  loadDocContent,
  onClose,
  onInsert,
  onReplaceDoc,
}: Props) {
  const fs = getFs();
  const { t } = useI18n();
  const [sessions, setSessions] = useState<AiSession[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [activeSelection, setActiveSelection] = useState("");
  const [writebackText, setWritebackText] = useState<string | null>(null);
  const [crossPaths, setCrossPaths] = useState<string[]>([]);
  const [crossPickerOpen, setCrossPickerOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const activeSession = sessions.find((s) => s.id === activeId) ?? sessions[0] ?? null;
  const messages = activeSession?.messages ?? [];

  // 选区节流：编辑器选区变化频繁，120ms 合并一次（产品决策）
  useEffect(() => {
    const t = setTimeout(() => setActiveSelection(selectionText ?? ""), 120);
    return () => clearTimeout(t);
  }, [selectionText]);

  // 切文档 → 加载该文档会话（无则新建），并中止进行中的请求；清空跨文档选择
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setListOpen(false);
    setCrossPaths([]);
    setCrossPickerOpen(false);
    let list = loadDocSessions(docPath);
    if (list.length === 0) {
      list = [newAiSession()];
      persistDocSessions(docPath, list);
    }
    setSessions(list);
    setActiveId(list[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docPath]);

  // 文档集变化时丢掉已不存在的跨文档勾选
  useEffect(() => {
    const alive = new Set(siblingDocs.map((d) => d.path));
    setCrossPaths((prev) => prev.filter((p) => alive.has(p)));
  }, [siblingDocs]);

  // 自动滚动到底部
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [activeId]);

  const handleClose = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    onClose();
  }, [onClose]);

  /** 更新当前会话消息并持久化 */
  const updateMessages = useCallback(
    (fn: (ms: ChatMessage[]) => ChatMessage[]) => {
      setSessions((prev) => {
        const list = prev.map((s) =>
          s.id === activeId ? { ...s, messages: fn(s.messages), updatedAt: Date.now() } : s
        );
        persistDocSessions(docPath, list);
        return list;
      });
    },
    [activeId, docPath]
  );

  const newSession = useCallback(() => {
    const s = newAiSession();
    const list = [s, ...sessions];
    persistDocSessions(docPath, list);
    setSessions(list);
    setActiveId(s.id);
    setListOpen(false);
  }, [sessions, docPath]);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || sending) return;
    setInput("");

    // 上下文：有选区用引用，无选区默认全文（产品决策）+ 可选跨文档
    const sel = activeSelection.trim();
    let contextSource = sel ? sel : fullDoc;
    const baseLabel = sel ? t("ai.quoteSelected", { n: sel.length }) : t("ai.fullContext");

    const extras: CrossDocPiece[] = [];
    for (const path of crossPaths.slice(0, CROSS_DOC_MAX)) {
      const meta = siblingDocs.find((d) => d.path === path);
      if (!meta) continue;
      try {
        const content = await loadDocContent(path);
        if (content.trim()) extras.push({ name: meta.name, content });
      } catch {
        /* 单篇读失败跳过 */
      }
    }
    contextSource = appendCrossDocContext(contextSource, extras);
    const label = crossDocLabel(extras.length, baseLabel);

    const withContext = contextSource.trim()
      ? `${text}\n\n【上下文】\n${contextSource.trim()}`
      : text;

    // 首轮自动命名会话
    if (activeSession && activeSession.messages.length === 0) {
      setSessions((prev) =>
        prev.map((s) => (s.id === activeId ? { ...s, title: text.slice(0, 18) } : s))
      );
    }

    const userMsg: ChatMessage = { role: "user", content: text, status: "done", contextLabel: label };
    const assistantMsg: ChatMessage = { role: "assistant", content: "", status: "streaming" };
    updateMessages((ms) => [...ms, userMsg, assistantMsg]);
    setSending(true);

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    try {
      // 多轮上下文：保留最近 6 轮（12 条）+ 当前请求
      const history = messages
        .slice(-12)
        .filter((m) => m.content.trim())
        .map((m) => ({ role: m.role, content: m.content }));
      const apiMessages = [
        { role: "system" as const, content: buildSystemPrompt() },
        ...history,
        { role: "user" as const, content: withContext },
      ];
      const apiKey = await ensureApiKey(aiConfig.apiKey);
      const full = await streamChat({
        baseUrl: aiConfig.baseUrl,
        apiKey,
        model: aiConfig.model,
        messages: apiMessages,
        onDelta: (delta) => {
          updateMessages((ms) =>
            ms.map((m, i) => (i === ms.length - 1 ? { ...m, content: m.content + delta } : m))
          );
        },
        signal: ac.signal,
      });
      updateMessages((ms) =>
        ms.map((m, i) => (i === ms.length - 1 ? { ...m, content: full, status: "done" as const } : m))
      );
    } catch (e) {
      const isAbort = e instanceof DOMException && e.name === "AbortError";
      updateMessages((ms) =>
        ms.map((m, i) =>
          i === ms.length - 1
            ? { ...m, status: isAbort ? ("done" as const) : ("error" as const) }
            : m
        )
      );
    } finally {
      setSending(false);
      abortRef.current = null;
      inputRef.current?.focus();
    }
  }, [
    input,
    sending,
    activeSelection,
    fullDoc,
    crossPaths,
    siblingDocs,
    loadDocContent,
    aiConfig,
    messages,
    activeId,
    activeSession,
    updateMessages,
  ]);

  const toggleCrossDoc = (path: string) => {
    setCrossPaths((prev) => {
      if (prev.includes(path)) return prev.filter((p) => p !== path);
      if (prev.length >= CROSS_DOC_MAX) return prev;
      return [...prev, path];
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <aside className="ai-sidebar" aria-label={t("ai.chatTitle")}>
      <div className="ai-sidebar-head">
        <span className="ai-sidebar-title">{t("ai.chatTitle")}</span>
        <span className="ai-sidebar-doc" title={docPath}>
          {docName}
        </span>
        <button className="icon-btn" onClick={handleClose} aria-label={t("ai.closeChat")}>
          <X size={16} />
        </button>
      </div>

      {/* 会话栏：当前文档的会话切换 + 新建 */}
      <div className="ai-session-bar">
        <div className="ai-session-picker">
          <button
            className={`ai-session-current${listOpen ? " active" : ""}`}
            onClick={() => setListOpen((v) => !v)}
            title={t("ai.switchSession")}
            aria-expanded={listOpen}
            aria-haspopup="listbox"
          >
            <span className="ai-session-name">{activeSession?.title ?? t("ai.newSession")}</span>
            <ChevronDown size={12} />
          </button>
          {listOpen && (
            <div className="ai-session-list">
              <div className="ai-session-list-title">{t("ai.sessionListTitle", { n: sessions.length })}</div>
              {sessions.map((s) => (
                <button
                  key={s.id}
                  className={`ai-session-item ${s.id === activeId ? "active" : ""}`}
                  onClick={() => {
                    setActiveId(s.id);
                    setListOpen(false);
                  }}
                >
                  <span className="ai-session-item-name">{s.title}</span>
                  <span className="ai-session-meta">
                    {s.messages.length ? t("ai.sessionCount", { n: s.messages.length }) : t("common.empty")}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <button className="ai-session-new" onClick={newSession} title={t("ai.newSession")}>
          ＋ 新建
        </button>
      </div>

      <div className="ai-sidebar-list" ref={listRef}>
        {messages.length === 0 && (
          <div className="ai-sidebar-empty">
            <p>{t("ai.welcomeTitle", { name: docName })}</p>
            <p className="hint">{t("ai.welcomeTry")}</p>
            <p className="hint">{t("ai.welcomeSelect")}</p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={`${activeId}-${i}`} className={`ai-msg ${m.role}`}>
            {m.role === "user" && m.contextLabel && (
              <div className="ai-msg-ctx">{m.contextLabel}</div>
            )}
            <div className={`ai-msg-bubble ${m.status === "error" ? "error" : ""}`}>
              {m.role === "assistant" && m.status === "done" && m.content ? (
                /* fb15-4：done 后 markdown 渲染（流式期纯文本防抖动） */
                <div className="ai-msg-md" dangerouslySetInnerHTML={{ __html: renderAiMarkdown(m.content) }} />
              ) : (
                m.content || (m.status === "streaming" ? "…" : "")
              )}
              {m.status === "streaming" && <span className="ai-cursor" />}
              {m.status === "error" && (
                <div className="ai-msg-error-hint">
                  {t("ai.genFailed")}
                  {!isTauriRuntime && t("ai.webCorsNote")}
                </div>
              )}
            </div>
            {m.role === "assistant" && m.status === "done" && m.content && (
              <div className="ai-msg-actions">
                <button
                  className="ai-action-btn"
                  onClick={() => onInsert(m.content)}
                  title={t("ai.insertAtCursor")}
                >
                  <CornerDownLeft size={12} /> {t("ai.insertAtCursor")}
                </button>
                <button
                  className="ai-action-btn"
                  onClick={() => setWritebackText(m.content)}
                  title={t("ai.writeBackFull")}
                >
                  <FilePenLine size={12} /> {t("ai.confirmReplace")}
                </button>
                <button
                  className="ai-action-btn"
                  onClick={() => navigator.clipboard?.writeText(m.content)}
                  title={t("ai.copyFull")}
                >
                  <Copy size={12} /> {t("ai.copyFull")}
                </button>
                {/* fb15-3：AI 生成内容一键存为 .md 文件（另存对话框；Web 端=浏览器下载） */}
                <button
                  className="ai-action-btn"
                  onClick={() => void fs.exportFile(aiMdFileName(m.content), m.content, "md")}
                  title={t("ai.saveAsMd")}
                >
                  <Save size={12} /> {t("ai.saveAsMd")}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="ai-sidebar-input-wrap">
        {/* 自动引用块：有选区才显示，无选区默认全文且不显示 */}
        {activeSelection.trim() && (
          <div className="ai-ctx-ref">
            <div className="ai-ctx-ref-label">
              <Quote size={11} /> {t("ai.quotingLabel", { n: activeSelection.trim().length })}
            </div>
            <div className="ai-ctx-ref-text">
              {activeSelection.trim().slice(0, 140)}
              {activeSelection.trim().length > 140 ? "…" : ""}
            </div>
          </div>
        )}

        {/* 跨文档问答（R2）：从文档集勾选最多 3 篇附加上下文 */}
        <div className="ai-cross-bar">
          <button
            type="button"
            className={`ai-cross-toggle ${crossPaths.length ? "active" : ""}`}
            onClick={() => setCrossPickerOpen((v) => !v)}
            disabled={siblingDocs.length === 0}
            title={
              siblingDocs.length === 0
                ? t("ai.noOtherDoc")
                : t("ai.crossDocHint", { n: CROSS_DOC_MAX })
            }
          >
            <Files size={12} />
            {t("ai.crossDoc")}{crossPaths.length > 0 ? ` · ${crossPaths.length}` : ""}
          </button>
          {crossPaths.length > 0 && (
            <div className="ai-cross-chips">
              {crossPaths.map((p) => {
                const name = siblingDocs.find((d) => d.path === p)?.name ?? p;
                return (
                  <button
                    key={p}
                    type="button"
                    className="ai-cross-chip"
                    onClick={() => toggleCrossDoc(p)}
                    title={t("ai.cancelAttach")}
                  >
                    {name.replace(/\.md$/i, "")} ×
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {crossPickerOpen && siblingDocs.length > 0 && (
          <div className="ai-cross-picker" role="listbox" aria-label={t("ai.attachDoc")}>
            <div className="ai-cross-picker-hint">{t("ai.crossDocMaxHint", { n: CROSS_DOC_MAX })}</div>
            {siblingDocs.map((d) => {
              const on = crossPaths.includes(d.path);
              const full = !on && crossPaths.length >= CROSS_DOC_MAX;
              return (
                <label
                  key={d.path}
                  className={`ai-cross-option ${on ? "on" : ""} ${full ? "disabled" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={full}
                    onChange={() => toggleCrossDoc(d.path)}
                  />
                  <span title={d.path}>{d.name}</span>
                </label>
              );
            })}
          </div>
        )}

        <div className="ai-sidebar-input-row">
          <textarea
            ref={inputRef}
            className="ai-sidebar-input"
            value={input}
            placeholder={t("ai.inputPlaceholder")}
            rows={2}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button className="btn btn-primary ai-sidebar-send" onClick={() => void send()} disabled={sending || !input.trim()}>
            <Send size={14} />
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={writebackText !== null}
        title={t("ai.confirmReplace")}
        danger
        confirmText={t("ai.replaceFull")}
        message={
          <>
            {t("ai.writebackConfirmMsg", { name: docName })}
            {t("ai.writebackConfirmWarn", { n: unwrapAiMarkdown(writebackText ?? "").length })}
            
          </>
        }
        onCancel={() => setWritebackText(null)}
        onConfirm={() => {
          if (writebackText == null) return;
          onReplaceDoc(unwrapAiMarkdown(writebackText));
          setWritebackText(null);
        }}
      />
    </aside>
  );
}
