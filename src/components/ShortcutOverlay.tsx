// ============================================================
// Inkflow 快捷键速查 — Ctrl+/ 唤起、Esc 关闭（第四轮重构，产品决策）
//  - 全量列出（含 Milkdown 内置），分组 + 搜索
//  - 可「固定到角落」变右下角小窗格，边编辑边对照（弹窗需记忆无法同时编辑）
//  - 快捷键对齐平台习惯（VSCode/Notion/Typora），用户肌肉记忆就是规范
// ============================================================

import { useEffect, useMemo, useState } from "react";
import { Keyboard, Pin, PinOff } from "lucide-react";

interface Shortcut {
  keys: string;
  desc: string;
}

const GROUPS: { title: string; items: Shortcut[] }[] = [
  {
    title: "文件",
    items: [
      { keys: "Ctrl + N", desc: "新建文档（先命名）" },
      { keys: "Ctrl + O", desc: "打开文件（加入文档集）" },
      { keys: "Ctrl + S", desc: "保存" },
      { keys: "Ctrl + Shift + S", desc: "导出到本地（可选位置）" },
      { keys: "Ctrl + Shift + P", desc: "发布到线上" },
    ],
  },
  {
    title: "编辑",
    items: [
      { keys: "Ctrl + B", desc: "加粗（源码模式包 **）" },
      { keys: "Ctrl + I", desc: "斜体（源码模式包 *）" },
      { keys: "Ctrl + E", desc: "行内代码" },
      { keys: "Ctrl + \\", desc: "当前块源码预览" },
      { keys: "预览态 ⋮⋮", desc: "拖拽块/列表项排序（hover 左侧）" },
      { keys: "Ctrl + Z / Ctrl + Y", desc: "撤销 / 重做" },
      { keys: "Ctrl + A", desc: "全选" },
    ],
  },
  {
    title: "视图",
    items: [
      { keys: "Ctrl + Shift + B", desc: "切换侧边栏" },
      { keys: "Ctrl + Shift + O", desc: "大纲面板" },
      { keys: "Ctrl + '", desc: "编辑 / 源码切换" },
    ],
  },
  {
    title: "AI",
    items: [
      { keys: "Ctrl + K", desc: "AI 魔法笔（生成/改写/润色）" },
      { keys: "Ctrl + Shift + K", desc: "AI 对话" },
      { keys: "F1 / F2 / F3", desc: "润色 / 改写 / 扩写（选中文字）" },
    ],
  },
  {
    title: "Milkdown 内置（编辑区内）",
    items: [
      { keys: "Ctrl + Alt + 1~6", desc: "标题 H1-H6" },
      { keys: "Ctrl + Shift + B", desc: "引用块" },
      { keys: "Ctrl + Alt + C", desc: "代码块" },
      { keys: "Ctrl + Alt + 7 / 8", desc: "有序 / 无序列表" },
      { keys: "**文字** / *文字*", desc: "直接输入 Markdown 语法自动转换" },
    ],
  },
  {
    title: "其他",
    items: [
      { keys: "Ctrl + /", desc: "快捷键速查" },
      { keys: "Esc", desc: "逐层关闭浮层 / 弹窗" },
      { keys: "Tab / Shift + Tab", desc: "列表缩进 / 反缩进" },
    ],
  },
];

interface Props {
  onClose: () => void;
}

export function ShortcutOverlay({ onClose }: Props) {
  const [query, setQuery] = useState("");
  const [docked, setDocked] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const filtered = useMemo(() => {
    if (!query.trim()) return GROUPS;
    const kw = query.trim().toLowerCase();
    return GROUPS.map((g) => ({
      ...g,
      items: g.items.filter(
        (it) => it.desc.toLowerCase().includes(kw) || it.keys.toLowerCase().includes(kw)
      ),
    })).filter((g) => g.items.length > 0);
  }, [query]);

  const list = (
    <div className={`shortcut-body ${docked ? "docked" : ""}`}>
      <div className="shortcut-search">
        <input
          className="input"
          placeholder="搜索快捷键…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
      </div>
      {filtered.map((g) => (
        <div key={g.title} className="shortcut-group">
          <div className="shortcut-group-title">{g.title}</div>
          <table className="shortcut-table">
            <tbody>
              {g.items.map((it) => (
                <tr key={it.keys + it.desc}>
                  <td>{it.keys}</td>
                  <td>{it.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {filtered.length === 0 && <div className="empty-state-hint" style={{ padding: 16 }}>未找到匹配快捷键。</div>}
    </div>
  );

  if (docked) {
    return (
      <div className="shortcut-dock">
        <div className="shortcut-dock-head">
          <span className="shortcut-dock-title"><Keyboard size={13} /> 快捷键</span>
          <button className="icon-btn" title="还原为弹窗" onClick={() => setDocked(false)}>
            <PinOff size={14} />
          </button>
          <button className="icon-btn" title="关闭 (Esc)" onClick={onClose} aria-label="关闭 (Esc)">
            ✕
          </button>
        </div>
        {list}
      </div>
    );
  }

  return (
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal modal-md shortcut-modal">
        <div className="modal-header">
          <h3><Keyboard size={15} /> 快捷键</h3>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button className="icon-btn" title="固定到角落（边编辑边对照）" onClick={() => setDocked(true)}>
              <Pin size={14} />
            </button>
            <button className="icon-btn" onClick={onClose} aria-label="关闭 (Esc)">✕</button>
          </div>
        </div>
        {list}
      </div>
    </div>
  );
}
