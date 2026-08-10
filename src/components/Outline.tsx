// ============================================================
// Inkflow 大纲面板 — 文档 H1-H3 结构导航
// ============================================================

import { useEffect, useState } from "react";
import { ListTree } from "lucide-react";

export interface Heading {
  text: string;
  level: number;
}

interface OutlineProps {
  headings: Heading[];
  onJump: (index: number) => void;
}

export function Outline({ headings, onJump }: OutlineProps) {
  const [active, setActive] = useState(0);

  const visible = headings.filter((h) => h.level <= 3);

  useEffect(() => {
    setActive(0);
  }, [headings]);

  if (visible.length === 0) {
    return (
      <aside className="outline">
        <div className="outline-title">
          <ListTree size={12} /> 大纲
        </div>
        <div className="outline-empty">标题会出现在这里。使用 # 创建标题。</div>
      </aside>
    );
  }

  return (
    <aside className="outline">
      <div className="outline-title">
        <ListTree size={12} /> 大纲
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
            {h.text || "（无标题）"}
          </li>
        ))}
      </ul>
    </aside>
  );
}
