// ============================================================
// EditorTocIndicator — 编辑区左缘常驻目录指示条（0.9.2 反馈1）
// 形态：细竖线 + 章节刻度（当前章节加粗加深），hover 刻度显示标题
// 浮层、可点击跳转。数据来自 App 的 headings（H1-H3），滚动位置
// 通过查询 .editor-scroll + 各标题 DOM 实时计算。
// 仅 preview 模式显示（源码/分屏模式编辑区无 WYSIWYG 标题 DOM）。
// ============================================================

import { useEffect, useMemo, useRef, useState } from "react";

interface TocItem {
  text: string;
  level: number;
}

interface Props {
  headings: TocItem[];
  /** 跳转到第 index 个可见（H1-H3）标题 */
  onJump: (index: number) => void;
}

export function EditorTocIndicator({ headings, onJump }: Props) {
  const visible = useMemo(() => headings.filter((h) => h.level <= 3), [headings]);
  const [active, setActive] = useState(-1);
  const [hoverIdx, setHoverIdx] = useState(-1);
  // 刻度位置版本号：compute 后自增触发刻度重排（位置缓存在 ref 不触发渲染）
  const [tickVersion, setTickVersion] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  // 刻度位置缓存：写入 DOM ref 避免频繁 setState
  const tickTopsRef = useRef<number[]>([]);

  // 监听滚动/内容变化 → 重算刻度位置 + 当前章节
  useEffect(() => {
    if (visible.length === 0) return;
    let raf = 0;
    const zone = wrapRef.current?.closest(".editor-zone") as HTMLElement | null;
    const scroll = zone?.querySelector(".editor-scroll") as HTMLElement | null;
    const wrap = wrapRef.current;
    if (!zone || !scroll || !wrap) return;

    const compute = () => {
      raf = 0;
      const tickEls = Array.from(
        zone.querySelectorAll<HTMLElement>(".editor-milkdown h1, .editor-milkdown h2, .editor-milkdown h3")
      );
      if (tickEls.length === 0) return;
      const wrapH = wrap.clientHeight;
      const scrollTop = scroll.scrollTop;
      const scrollable = scroll.scrollHeight - scroll.clientHeight;
      const scrollRectTop = scroll.getBoundingClientRect().top;
      const tops: number[] = tickEls.map((el) => {
        const top = el.getBoundingClientRect().top - scrollRectTop + scrollTop;
        const ratio = scrollable > 0 ? top / scrollable : 0;
        return 6 + Math.max(0, Math.min(1, ratio)) * (wrapH - 12);
      });
      tickTopsRef.current = tops;
      // 当前章节 = 最后一个顶 <= 视口顶 + 8px 的标题
      let cur = -1;
      tickEls.forEach((el, i) => {
        if (el.getBoundingClientRect().top <= scrollRectTop + 8) cur = i;
      });
      setActive(cur);
      // 强制重渲染刻度（ticks 依赖 tops）
      setTickVersion((v) => v + 1);
    };
    compute();
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(compute);
    };
    scroll.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    const mo = new MutationObserver(onScroll);
    mo.observe(zone, { childList: true, subtree: true });
    const iv = setInterval(onScroll, 800);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      scroll.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      mo.disconnect();
      clearInterval(iv);
    };
  }, [visible.length]);

  if (visible.length === 0) return null;

  return (
    <div className="toc-indicator" ref={wrapRef} aria-hidden="true">
      <div className="toc-rail" />
      {visible.map((h, i) => {
        const t = tickTopsRef.current[i];
        const isActive = i === active;
        // tickVersion 仅作刻度位置重算后的渲染触发（位置缓存在 ref）
        void tickVersion;
        return (
          <div
            key={i}
            className={`toc-tick l${h.level} ${isActive ? "active" : ""}`}
            style={t !== undefined ? { top: t } : undefined}
            onMouseEnter={() => setHoverIdx(i)}
            onMouseLeave={() => setHoverIdx(-1)}
            onClick={() => onJump(i)}
          />
        );
      })}
      {hoverIdx >= 0 && (
        <div className="toc-hover" style={{ top: tickTopsRef.current[hoverIdx] ?? 0 }}>
          <span className="toc-hover-title">{visible[hoverIdx]?.text || "(无标题)"}</span>
        </div>
      )}
    </div>
  );
}
