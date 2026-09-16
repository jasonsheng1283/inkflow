// Inkflow「关于」弹窗（0.9.2 反馈B → 修正：Typora 式纯展示，无确认按钮）
// 关闭路径：Esc / 点遮罩（与 Typora 非红点关闭同构）
// 版本/名称单一来源：vite define 注入（package.json），桌面/Web 口径一致
import { useEffect } from "react";

const SLOGAN = "写得下想法，理得清结构";

export function AboutDialog({ onClose }: { onClose: () => void }) {
  // Esc 关闭 + 点遮罩关闭
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay about-overlay" onMouseDown={onClose}>
      <div
        className="modal about-modal"
        role="dialog"
        aria-label="About Inkflow"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="about-body">
          {/* 品牌 icon：陶土橙渐变圆角方块 + 墨滴（与 App icon 同一颗墨滴，2026-09-04 品牌统一） */}
          <div className="about-icon" aria-hidden>
            <img src="/brand/inkflow-drop.png" alt="" className="about-icon-img" draggable={false} />
          </div>
          <div className="about-name">{__APP_NAME__}</div>
          <div className="about-version">版本 {__APP_VERSION__}</div>
          <div className="about-slogan">{SLOGAN}</div>
          {/* 官网链接：预留位，本期不显示 */}
        </div>
      </div>
    </div>
  );
}
