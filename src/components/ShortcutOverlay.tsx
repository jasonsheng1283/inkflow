// ============================================================
// Inkflow 快捷键速查 — Ctrl+/ 唤起、Esc 关闭（第四轮重构，产品决策）
//  - 全量列出（含 Milkdown 内置），分组 + 搜索
//  - 可「固定到角落」变右下角小窗格，边编辑边对照（弹窗需记忆无法同时编辑）
//  - 快捷键对齐平台习惯（VSCode/Notion/Typora），用户肌肉记忆就是规范
// ============================================================

import { useEffect, useMemo, useState } from "react";
import { Keyboard, Pin, PinOff } from "lucide-react";
import { platformMod, useI18n } from "../i18n";

interface Shortcut {
  keys: string;
  desc: string;
}

// 平台适配：macOS 用 ⇧⌘S / ⌥⌘S 风格，其他平台 Ctrl+Shift+S
// 输入 "Ctrl + Shift + S" → macOS: "⇧⌘S" / 其他: "Ctrl+Shift+S"
// 不以 Ctrl 开头（如 Tab / Esc / 符号输入）只做 Shift 符号替换，不加 ⌘
function plat(keys: string): string {
  const isMac = platformMod() === "⌘";
  if (!keys.startsWith("Ctrl + ")) {
    return isMac ? keys.replace(/Shift \+ /g, "⇧") : keys.replace(/ \+ /g, "+");
  }
  if (isMac) {
    // 解析修饰键顺序：macOS 惯例 ⇧ 或 ⌥ 在前、⌘ 在后（⇧⌘S / ⌥⌘S）
    // 兼容 "Ctrl + Z / Ctrl + Y" 这类多组合串：整串先按 / 拆，再逐段转换
    return keys
      .split(" / ")
      .map((seg) => {
        const parts = seg.split(" + ");
        const shift = parts.includes("Shift");
        const alt = parts.includes("Alt");
        const main = parts.filter((p) => p !== "Ctrl" && p !== "Shift" && p !== "Alt").join("+");
        return (shift ? "⇧" : "") + (alt ? "⌥" : "") + "⌘" + main;
      })
      .join(" / ");
  }
  return keys.replace(/ \+ /g, "+");
}


interface Props {
  onClose: () => void;
}

export function ShortcutOverlay({ onClose }: Props) {
  const { t } = useI18n();

  const GROUPS: { title: string; items: Shortcut[] }[] = [
    {
      title: t("shortcuts.groupFile"),
      items: [
        { keys: plat("Ctrl + N"), desc: t("shortcuts.newDoc") },
        { keys: plat("Ctrl + O"), desc: t("shortcuts.openFile") },
        { keys: plat("Ctrl + S"), desc: t("common.save") },
        { keys: plat("Ctrl + Shift + S"), desc: t("shortcuts.export") },
        { keys: plat("Ctrl + Shift + P"), desc: t("shortcuts.publish") },
      ],
    },
    {
      title: t("shortcuts.groupEdit"),
      items: [
        { keys: plat("Ctrl + B"), desc: t("shortcuts.bold") },
        { keys: plat("Ctrl + I"), desc: t("shortcuts.italic") },
        { keys: plat("Ctrl + E"), desc: t("shortcuts.inlineCode") },
        { keys: plat("Ctrl + \\"), desc: t("shortcuts.blockSource") },
        { keys: plat("预览态 ⋮⋮"), desc: t("shortcuts.dragBlocks") },
        { keys: plat("Ctrl + Z / Ctrl + Y"), desc: t("shortcuts.undoRedo") },
        { keys: plat("Ctrl + A"), desc: t("shortcuts.selectAll") },
      ],
    },
    {
      title: t("shortcuts.groupView"),
      items: [
        { keys: plat("Ctrl + Shift + B"), desc: t("shortcuts.toggleSidebar") },
        { keys: plat("Ctrl + Shift + O"), desc: t("shortcuts.outlinePanel") },
        { keys: plat("Ctrl + '"), desc: t("shortcuts.editSourceToggle") },
      ],
    },
    {
      title: "AI",
      items: [
        { keys: plat("Ctrl + K"), desc: t("shortcuts.aiPen") },
        { keys: plat("Ctrl + Shift + K"), desc: t("shortcuts.aiChat") },
        { keys: plat("F1 / F2 / F3"), desc: t("shortcuts.aiPen") },
      ],
    },
    {
      title: t("shortcuts.groupEdit"),
      items: [
        { keys: plat("Ctrl + Alt + 1~6"), desc: t("shortcuts.headings") },
        { keys: plat("Ctrl + Shift + B"), desc: t("shortcuts.quote") },
        { keys: plat("Ctrl + Alt + C"), desc: t("shortcuts.codeBlock") },
        { keys: plat("Ctrl + Alt + 7 / Ctrl + Alt + 8"), desc: t("shortcuts.orderedList") },
        { keys: plat("**文字** / *文字*"), desc: t("shortcuts.directInput") },
      ],
    },
    {
      title: t("shortcuts.groupOther"),
      items: [
        { keys: plat("Ctrl + /"), desc: t("shortcuts.panelTitle") },
        { keys: plat("Esc"), desc: t("shortcuts.escChain") },
        { keys: plat("Tab / Shift + Tab"), desc: t("shortcuts.listIndent") },
      ],
    },
  ];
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
          placeholder={t("shortcuts.searchPlaceholder")}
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
      {filtered.length === 0 && <div className="empty-state-hint" style={{ padding: 16 }}>{t("shortcuts.noMatch")}</div>}
    </div>
  );

  if (docked) {
    return (
      <div className="shortcut-dock">
        <div className="shortcut-dock-head">
          <span className="shortcut-dock-title"><Keyboard size={13} /> {t("shortcuts.panelTitle")}</span>
          <button className="icon-btn" title={t("shortcuts.restoreDialog")} onClick={() => setDocked(false)}>
            <PinOff size={14} />
          </button>
          <button className="icon-btn" title={t("shortcuts.close")} onClick={onClose} aria-label={t("shortcuts.close")}>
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
          <h3><Keyboard size={15} /> {t("shortcuts.panelTitle")}</h3>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button className="icon-btn" title={t("shortcuts.pinned")} onClick={() => setDocked(true)}>
              <Pin size={14} />
            </button>
            <button className="icon-btn" onClick={onClose} aria-label={t("shortcuts.close")}>✕</button>
          </div>
        </div>
        {list}
      </div>
    </div>
  );
}
