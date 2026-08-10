// ============================================================
// Inkflow 通用确认弹窗（产品决策 2026-08-08）
// 所有危险操作（删除/覆盖/清空）走它，统一样式与交互：
//  - Esc / 点击遮罩 / ✕ 取消；确认按钮 danger 样式
//  - z-index 高于普通浮层；Esc 捕获阶段优先处理并阻止冒泡
// ============================================================

import { useEffect } from "react";
import { useI18n } from "../i18n";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** 次级操作（如「仅移出列表」），渲染在主确认旁，弱化样式 */
  secondaryText?: string;
  onSecondary?: () => void;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmText,
  cancelText,
  secondaryText,
  onSecondary,
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useI18n();
  // Esc 取消：捕获阶段处理并阻止冒泡（保证只关本弹窗，不触发下层浮层 Esc）
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="modal-overlay confirm-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="modal modal-s confirm-dialog" role="alertdialog" aria-modal="true" aria-label={title}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onCancel} aria-label={t("common.cancel")}>
            ✕
          </button>
        </div>
        <div className="modal-body">
          <div className="confirm-message">{message}</div>
        </div>
        <div className="modal-footer">
          {secondaryText && onSecondary && (
            <button className="btn btn-ghost btn-md" style={{ marginRight: "auto" }} onClick={onSecondary}>
              {secondaryText}
            </button>
          )}
          <button className="btn btn-ghost btn-md" onClick={onCancel}>
            {cancelText ?? t("common.cancel")}
          </button>
          <button className={`btn btn-md ${danger ? "btn-danger" : "btn-primary"}`} onClick={onConfirm} autoFocus>
            {confirmText ?? t("common.confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}
