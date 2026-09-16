// 欢迎引导卡片（fb10 产品决策 裁决：引导独立层，不挂文档/不进文件列表/不参与侧栏状态）
// - 出现：仅 welcomeHidden=false 且本会话未 dismiss（首启默认 false）
// - 关闭：卡片「开始使用」→ welcomeHidden=true（持久）；打开/新建/编辑任何文档 → 会话级让路
// - 遮罩 pointer-events:none → 底下空文档编辑区可直接开打
import { useI18n } from "../i18n";

export function WelcomeGuide({ onStart }: { onStart: () => void }) {
  const { t } = useI18n();
  const points = t("welcome.guidePoints").split("\n").filter(Boolean);
  return (
    <div className="welcome-guide-overlay">
      <div className="welcome-guide-card" role="dialog" aria-label={t("welcome.guideTitle")}>
        <img
          src="/brand/inkflow-drop.png"
          alt=""
          className="welcome-guide-brand"
          draggable={false}
        />
        <h2 className="welcome-guide-title">{t("welcome.guideTitle")}</h2>
        <p className="welcome-guide-tagline">{t("welcome.guideTagline")}</p>
        <ul className="welcome-guide-points">
          {points.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
        <button className="btn btn-primary btn-lg welcome-guide-start" onClick={onStart}>
          {t("welcome.guideStart")}
        </button>
        <p className="welcome-guide-footnote">{t("welcome.guideFootnote")}</p>
      </div>
    </div>
  );
}
