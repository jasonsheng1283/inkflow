// ============================================================
// Inkflow 大纲面板 — 文档 H1-H3 结构导航
// ============================================================

import { useEffect, useState } from "react";
import { ListTree } from "lucide-react";
import { useI18n } from "../i18n";

export interface Heading {
  text: string;
  level: number;
}

interface OutlineProps {
  headings: Heading[];
  onJump: (index: number) => void;
}

export function Outline({ headings, onJump }: OutlineProps) {
  const { t } = useI18n();
  const [active, setActive] = useState(0);

  const visible = headings.filter((h) => h.level <= 3);

  useEffect(() => {
    setActive(0);
  }, [headings]);

  if (visible.length === 0) {
    return (
      <aside className="outline">
        <div className="outline-title">
          <ListTree size={12} /> {t("outline.title")}
        </div>
        <div className="outline-empty">{t("outline.emptyHint")}</div>
      </aside>
    );
  }

  return (
    <aside className="outline">
      <div className="outline-title">
        <ListTree size={12} /> {t("outline.title")}
      </div>
      <ul className="outline-list" role="list">
        {visible.map((h, i) => (
          <li
            key={i}
            role="listitem"
            className={`outline-item l${h.level} ${i === active ? "active" : ""}`}
            onMouseEnter={() => setActive(i)}
            onClick={() => {
              setActive(i);
              onJump(i);
            }}
          >
            {h.text || t("outline.noTitle")}
          </li>
        ))}
      </ul>
    </aside>
  );
}
