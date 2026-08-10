// ============================================================
// 新建文档命名对话框（R2 · 产品挂账兑现）
// Ctrl+N / 侧栏「新建」先命名再落盘，避免一律「未命名文档.md」
// ============================================================

import { useEffect, useId, useRef, useState } from "react";
import { normalizeNewFileName } from "../lib/new-file";
import { useI18n } from "../i18n";

interface Props {
  open: boolean;
  onCancel: () => void;
  onConfirm: (fileName: string) => void | Promise<void>;
}

export function NewFileDialog({ open, onCancel, onConfirm }: Props) {
  const { t } = useI18n();
  const [value, setValue] = useState(t("common.untitledDoc"));
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    setValue(t("common.untitledDoc"));
    setBusy(false);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        if (!busy) onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm(normalizeNewFileName(value));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-overlay confirm-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="modal modal-s confirm-dialog new-file-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="modal-header">
          <h3 id={titleId}>{t("dialog.title")}</h3>
          <button className="icon-btn" onClick={onCancel} aria-label={t("common.cancel")} disabled={busy}>
            ✕
          </button>
        </div>
        <div className="modal-body">
          <label className="field-label" htmlFor="new-file-name">
            {t("dialog.filenameLabel")}
          </label>
          <input
            id="new-file-name"
            ref={inputRef}
            className="input"
            value={value}
            disabled={busy}
            placeholder={t("common.untitledDoc")}
            aria-describedby="new-file-hint"
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <p id="new-file-hint" className="field-hint" style={{ marginTop: 8 }}>
            {t("dialog.newDocHint")}
          </p>
        </div>
        <div className="modal-footer">
          <button className="btn btn-ghost btn-md" onClick={onCancel} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button className="btn btn-primary btn-md" onClick={() => void submit()} disabled={busy}>
            {busy ? t("dialog.creating") : t("common.create")}
          </button>
        </div>
      </div>
    </div>
  );
}
