// ============================================================
// Inkflow Toast 浮层
// ============================================================

export type ToastItem = {
  id: number;
  kind: "ok" | "err" | "info";
  msg: string;
  action?: string;
};

export function ToastHost({
  toasts,
  onClose,
  onRetry,
  onOpenAck,
}: {
  toasts: ToastItem[];
  onClose: (id: number) => void;
  onRetry?: () => void;
  onOpenAck?: () => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-wrap">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          {/* 2026-09-04 E 品牌标点：ok（保存成功等）toast 前置墨滴——「墨已落」语义 */}
          {t.kind === "ok" && (
            <img
              src="/brand/inkflow-drop.png"
              alt=""
              className="toast-drop"
              draggable={false}
            />
          )}
          <span className="toast-msg">{t.msg}</span>
          {t.action === "retry" && onRetry && (
            <button className="toast-action" onClick={onRetry}>
              重试
            </button>
          )}
          {t.action === "open" && onOpenAck && (
            <button className="toast-action" onClick={onOpenAck}>
              OK
            </button>
          )}
          <button
            className="icon-btn toast-close"
            style={{ width: 24, height: 24 }}
            onClick={() => onClose(t.id)}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
