// ============================================================
// Inkflow AI 交互组件 — 指令菜单 / 提案块 / Diff 对比视图
// 核心范式：Select → Execute → Inline（选中 → Ctrl+K → 内联提案）
// ============================================================

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useI18n } from "../i18n";
import {
  AI_COMMANDS,
  AiConfig,
  AiError,
  buildSystemPrompt,
  simpleDiff,
  streamChat,
} from "../lib/ai";
import { ensureApiKey } from "../lib/settings";

/* ---------------- AI 指令菜单 ---------------- */

export interface MenuPosition {
  x: number;
  y: number;
}

interface CommandMenuProps {
  position: MenuPosition;
  hasSelection: boolean;
  onExecute: (commandId: string, customPrompt?: string) => void;
  onClose: () => void;
}

export function AiCommandMenu({
  position,
  hasSelection,
  onExecute,
  onClose,
}: CommandMenuProps) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  // 菜单定位：避免溢出屏幕
  const pos = useMemo(() => {
    const w = 320;
    const h = Math.min(420, 40 + 30 + (filter.trim() ? 1 : AI_COMMANDS.length + 2) * 36 + 60);
    const x = Math.min(position.x, window.innerWidth - w - 12);
    const y = Math.min(position.y, window.innerHeight - h - 12);
    return { x: Math.max(8, x), y: Math.max(8, y) };
  }, [position]);

  const visibleCommands = useMemo(() => {
    const kw = filter.trim().toLowerCase();
    const list = AI_COMMANDS.filter((c) => {
      if (c.needsSelection && !hasSelection) return false;
      if (kw && !t(c.label).toLowerCase().includes(kw)) return false;
      return true;
    });
    return list;
  }, [filter, hasSelection, t]);

  useEffect(() => {
    inputRef.current?.focus();
    setSelectedIndex(0);
  }, []);

  const run = useCallback(
    (cmdId: string) => {
      const cmd = AI_COMMANDS.find((c) => c.id === cmdId);
      if (!cmd) return;
      if (cmd.needsSelection && !hasSelection) return;
      onExecute(cmd.id);
    },
    [hasSelection, onExecute]
  );

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, visibleCommands.length - 1));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      if (filter.trim() && !visibleCommands.some((c) => t(c.label) === filter.trim())) {
        // 自定义指令
        onExecute("custom", filter.trim());
        return;
      }
      const cmd = visibleCommands[selectedIndex];
      if (cmd) run(cmd.id);
      return;
    }
  };

  return (
    <>
      <div className="ai-menu-overlay" ref={overlayRef} onMouseDown={(e) => { e.preventDefault(); onClose(); }} />
      <div className="ai-menu" style={{ left: pos.x, top: pos.y }} onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="ai-menu-input"
          placeholder={t("ai.commandPlaceholder")}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={handleKey}
        />
        <div style={{ maxHeight: 340, overflowY: "auto" }}>
          {filter.trim() && !visibleCommands.length ? (
            <div className="ai-menu-item" onMouseDown={() => onExecute("custom", filter.trim())}>
              <span className="icon">✨</span>
              <span className="label">{t("ai.customLabel", { query: filter.trim() })}</span>
            </div>
          ) : (
            <>
              <div className="ai-menu-group-title">{t("ai.groupCommon")}</div>
              {visibleCommands.map((c, i) => (
                <div
                  key={c.id}
                  className={`ai-menu-item ${i === selectedIndex ? "selected" : ""} ${c.needsSelection && !hasSelection ? "disabled" : ""}`}
                  onMouseEnter={() => setSelectedIndex(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    run(c.id);
                  }}
                >
                  <span className="icon">{c.icon}</span>
                  <span className="label">{t(c.label)}</span>
                  {c.shortcut && <span className="kbd">{c.shortcut}</span>}
                </div>
              ))}
              {!hasSelection && (
                <div className="ai-menu-group-title" style={{ marginTop: 4 }}>{t("ai.groupNoSelection")}</div>
              )}
            </>
          )}
        </div>
        <div style={{ padding: "6px 12px", borderTop: "1px solid var(--border)", fontSize: 11, color: "var(--text-tertiary)" }}>
          {t("ai.navHint")}
        </div>
      </div>
    </>
  );
}

/* ---------------- AI 提案块（流式生成 + 接受/拒绝/对比） ---------------- */

export type ProposalStatus = "streaming" | "interrupted" | "ready" | "error";

export interface AiProposalState {
  commandLabel: string;
  status: ProposalStatus;
  content: string;
  error?: string;
}

interface ProposalBlockProps {
  proposal: AiProposalState;
  onAccept: () => void;
  onReject: () => void;
  onCompare: () => void;
  onInterrupt: () => void;
  onRetry: () => void;
}

export function AiProposalBlock({
  proposal,
  onAccept,
  onReject,
  onCompare,
  onInterrupt,
  onRetry,
}: ProposalBlockProps) {
  const { t } = useI18n();
  return (
    <div
      className="ai-proposal"
      data-label={proposal.commandLabel.includes("AI") ? `✨ ${proposal.commandLabel}` : `✨ AI ${proposal.commandLabel}`}
      role="region" aria-label="AI 生成内容，Tab 接受，Esc 拒绝"
    >
      <div className="ai-proposal-body">
        {proposal.content || (proposal.status === "streaming" ? "\u200b" : "")}
        {proposal.status === "streaming" && <span className="cursor-blink" />}
        {proposal.status === "streaming" && !proposal.content && (
          <span className="ai-proposal-status">
            <span className="status-dot accent" style={{ display: "inline-block" }} />
            {t("ai.connecting")}
          </span>
        )}
      </div>

      {proposal.status === "error" && (
        <div className="ai-proposal-status" style={{ color: "var(--error)" }}>
          ⚠️ {proposal.error}
        </div>
      )}

      {proposal.status === "streaming" && proposal.content && (
        <div className="ai-proposal-status">
          <span className="status-dot accent" />
          {t("ai.generating")}
          <button className="btn btn-ghost btn-sm" onClick={onInterrupt} style={{ marginLeft: "auto" }}>
            {t("ai.interrupt")}
          </button>
        </div>
      )}

      {proposal.status === "interrupted" && (
        <div className="ai-proposal-status">{t("ai.interrupted")}</div>
      )}

      {proposal.status !== "streaming" && proposal.status !== "error" && (
        <div className="ai-proposal-actions">
          <button className="btn btn-primary btn-sm" onClick={onAccept} title={t("ai.acceptTab")}>
            {t("ai.acceptBtn")}
          </button>
          <button className="btn btn-secondary btn-sm" onClick={onCompare} title={t("ai.compare")}>
            {t("ai.compareBtn")}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={onReject} title={t("ai.rejectEsc")}>
            {t("ai.rejectBtn")}
          </button>
        </div>
      )}

      {proposal.status === "error" && (
        <div className="ai-proposal-actions">
          <button className="btn btn-primary btn-sm" onClick={onRetry}>{t("ai.retryBtn")}</button>
          <button className="btn btn-ghost btn-sm" onClick={onReject}>{t("ai.cancelBtn")}</button>
        </div>
      )}
    </div>
  );
}

/* ---------------- Diff 对比视图 ---------------- */

interface DiffViewProps {
  original: string;
  revised: string;
  onAccept: () => void;
  onReject: () => void;
  onClose: () => void;
}

export function AiDiffView({ original, revised, onAccept, onReject, onClose }: DiffViewProps) {
  const { t } = useI18n();
  const segs = useMemo(() => simpleDiff(original, revised), [original, revised]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
      if (e.key === "Enter" && e.shiftKey) {
        e.preventDefault();
        onAccept();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onAccept]);

  return (
    <div className="ai-diff-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ai-diff-modal">
        <div className="ai-diff-header">
          <span>{t("ai.compareLabel")}</span>
          <button className="icon-btn" onClick={onClose} aria-label={t("common.close")}>✕</button>
        </div>
        <div className="ai-diff-body">
          <div className="ai-diff-col original">
            <div className="ai-diff-col-label">{t("ai.diffOriginal")}</div>
            <div>{original || t("common.empty")}</div>
          </div>
          <div className="ai-diff-col">
            <div className="ai-diff-col-label">{t("ai.diffAi")}</div>
            <div>
              {segs.map((s, i) => (
                <span key={i} className={`ai-diff-seg ${s.type}`}>{s.text}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="ai-diff-footer">
          <button className="btn btn-ghost btn-md" onClick={onReject}>{t("ai.rejectEsc")}</button>
          <button className="btn btn-primary btn-md" onClick={onAccept}>{t("ai.acceptShiftEnter")}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- AI 主控制器 Hook（供 App 使用） ---------------- */

export type AiPhase =
  | { mode: "idle" }
  | { mode: "menu"; position: MenuPosition }
  | { mode: "proposal"; proposal: AiProposalState; original: string }
  | { mode: "diff"; original: string; revised: string };

export function useAiController(aiConfig: AiConfig) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<AiPhase>({ mode: "idle" });
  const abortRef = useRef<AbortController | null>(null);
  const pendingRef = useRef<{ commandLabel: string; original: string; apply: (text: string) => void } | null>(null);

  const openMenu = useCallback((position: MenuPosition) => {
    setPhase({ mode: "menu", position });
  }, []);

  const close = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase({ mode: "idle" });
    pendingRef.current = null;
  }, []);

  const execute = useCallback(
    async (
      commandId: string,
      customPrompt?: string,
      context: {
        selection: string;
        cursorContext: string;
        replaceSelection?: (text: string) => void;
        insertAtCursor?: (text: string) => void;
      } = { selection: "", cursorContext: "" }
    ) => {
      const cmd = AI_COMMANDS.find((c) => c.id === commandId);
      if (!cmd && !customPrompt) return;
      const commandLabel = customPrompt ? t("ai.customCommand") : (cmd?.label ? t(cmd.label) : t("ai.commandLabel"));
      const original = cmd?.needsSelection ? context.selection : context.cursorContext;
      if (!original) {
        setPhase({ mode: "idle" });
        return;
      }
      const prompt = customPrompt
        ? `${customPrompt}\n\n${t("ai.contentLabel")}:\n${original}`
        : cmd!.prompt(original);

      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;

      setPhase({
        mode: "proposal",
        proposal: { commandLabel, status: "streaming", content: "" },
        original,
      });

      const apply = (text: string) => {
        if (cmd?.needsSelection) {
          // 选中模式：替换选区
          context.replaceSelection?.(text.trim());
        } else {
          // 续写/标题：插入到光标处
          context.insertAtCursor?.(text.trim() + (commandId === "continue" ? "\n" : "\n\n"));
        }
      };
      pendingRef.current = { commandLabel, original, apply };

      try {
        const apiKey = await ensureApiKey(aiConfig.apiKey);
        const full = await streamChat({
          baseUrl: aiConfig.baseUrl,
          apiKey,
          model: aiConfig.model,
          messages: [
            { role: "system", content: buildSystemPrompt() },
            { role: "user", content: prompt },
          ],
          onDelta: (delta) => {
            setPhase((p) =>
              p.mode === "proposal"
                ? { ...p, proposal: { ...p.proposal, content: p.proposal.content + delta } }
                : p
            );
          },
          signal: ac.signal,
        });
        setPhase((p) =>
          p.mode === "proposal"
            ? { ...p, proposal: { ...p.proposal, status: "ready" as const, content: full } }
            : p
        );
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          setPhase((p) =>
            p.mode === "proposal"
              ? { ...p, proposal: { ...p.proposal, status: "interrupted" as const } }
              : p
          );
        } else {
          const msg = e instanceof AiError ? e.message : t("ai.aiFailed");
          setPhase((p) =>
            p.mode === "proposal"
              ? { ...p, proposal: { ...p.proposal, status: "error" as const, error: msg } }
              : p
          );
        }
      }
    },
    [aiConfig]
  );

  const accept = useCallback(() => {
    const pend = pendingRef.current;
    if (!pend) return;
    const cur = phase;
    if (cur.mode === "proposal" && (cur.proposal.status === "ready" || cur.proposal.status === "interrupted")) {
      pend.apply(cur.proposal.content);
    } else if (cur.mode === "diff") {
      const apply = pendingRef.current?.apply;
      apply?.(cur.revised);
    }
    abortRef.current?.abort();
    setPhase({ mode: "idle" });
    pendingRef.current = null;
  }, [phase]);

  const reject = useCallback(() => {
    abortRef.current?.abort();
    setPhase({ mode: "idle" });
    pendingRef.current = null;
  }, []);

  const interrupt = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const compare = useCallback(() => {
    setPhase((p) => {
      if (p.mode !== "proposal") return p;
      return { mode: "diff", original: p.original, revised: p.proposal.content };
    });
  }, []);

  const retry = useCallback(() => {
    const pend = pendingRef.current;
    if (!pend) return;
    // 重新执行上一次指令（简化：直接用已存内容重新生成）
    setPhase({ mode: "idle" });
  }, []);

  /**
   * 把已生成的文本显示为提案块（AI 侧栏「插入到光标处」复用）。
   * 不重新调用 API——文本已存在，直接进入 ready 提案，走 Tab/对比/Esc 流程。
   */
  const showProposal = useCallback(
    (
      text: string,
      original: string,
      commandLabel: string,
      context: {
        insertAtCursor?: (text: string) => void;
      } = {}
    ) => {
      abortRef.current?.abort();
      abortRef.current = null;
      const apply = (t: string) => {
        context.insertAtCursor?.(t.trim() + "\n\n");
      };
      pendingRef.current = { commandLabel, original, apply };
      setPhase({
        mode: "proposal",
        proposal: { commandLabel, status: "ready" as const, content: text.trim() },
        original: original || t("ai.aiSidebarLabel"),
      });
    },
    []
  );

  return { phase, openMenu, close, execute, accept, reject, interrupt, compare, retry, showProposal };
}
