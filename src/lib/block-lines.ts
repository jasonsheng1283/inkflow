// ============================================================
// 分屏同步滚动：源码块解析 + 表格行级锚点
// 非表格块仍是块级（标题/段落/列表/引用/代码块）；表格记录每行 startLine，
// 第 N 行 ↔ 预览第 N 个 tr（表头=0，分隔线与单元格折行跳过）
// ============================================================

export type BlockLine = {
  startLine: number;
  type: string;
  /** 仅表格：可对齐的源码行号（表头 + 单行数据行；不含分隔线、不含折行） */
  tableRows?: number[];
};

/** GFM 表格分隔线（|---| / | --- | :---: | 等），不参与行级对齐 */
export function isTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t || !t.includes("-")) return false;
  if (!/^[|:\-\s]+$/.test(t)) return false;
  const cells = t.replace(/^\|/, "").replace(/\|$/, "").split("|");
  return cells.length > 0 && cells.every((c) => /^\s*:?-{1,}:?\s*$/.test(c));
}

/** 单元格折行：本行是 | 表格行，下一非空行不以 | 开头（延续单元格内容） */
export function isWrappedTableRow(lines: string[], i: number): boolean {
  if (i + 1 >= lines.length) return false;
  const nt = lines[i + 1].trim();
  if (nt === "") return false;
  if (nt.startsWith("|")) return false;
  if (isTableSeparator(lines[i + 1])) return false;
  if (/^#{1,6}\s/.test(nt)) return false;
  if (/^```|^~~~/.test(nt)) return false;
  return true;
}

/** 吞掉折行起始行之后的延续行，停在下一表格行或块边界 */
function skipPastWrappedRow(lines: string[], i: number): number {
  let j = i + 1;
  while (j < lines.length) {
    const nt = lines[j].trim();
    if (nt === "") break;
    if (nt.startsWith("|")) break;
    if (/^#{1,6}\s/.test(nt)) break;
    if (/^```|^~~~/.test(nt)) break;
    j++;
  }
  return j;
}

function isBlockBoundary(trimmed: string): boolean {
  if (trimmed === "") return true;
  if (/^#{1,6}\s/.test(trimmed)) return true;
  if (/^```|^~~~/.test(trimmed)) return true;
  return false;
}

/**
 * 把 markdown 源码按行解析为块列表。
 * 表格：一块一条目（startLine=表头），tableRows 记录每行 startLine（表头=0 起算的绝对行号）。
 * 非表格：与历史行为一致（块级不做行级）。
 */
export function buildBlockLines(md: string): BlockLine[] {
  const lines = md.split("\n");
  const blocks: BlockLine[] = [];
  let i = 0;
  let inCode = false;
  while (i < lines.length) {
    const t = lines[i].trim();
    if (t.startsWith("```") || t.startsWith("~~~")) {
      if (!inCode) blocks.push({ startLine: i, type: "code" });
      inCode = !inCode;
      i++;
      continue;
    }
    if (inCode) {
      i++;
      continue;
    }
    if (t === "") {
      i++;
      continue;
    }
    let type = "para";
    if (/^#{1,6}\s/.test(t)) type = "heading";
    else if (/^>\s?/.test(t)) type = "quote";
    else if (/^[-*+]\s/.test(t) || /^\d+[.)]\s/.test(t)) type = "list";
    else if (t.startsWith("|")) type = "table";

    if (type === "table") {
      const start = i;
      const tableRows: number[] = [];
      while (i < lines.length) {
        const nl = lines[i].trim();
        if (isBlockBoundary(nl) && !nl.startsWith("|")) break;
        if (!nl.startsWith("|") && !isTableSeparator(lines[i])) break;
        if (isTableSeparator(lines[i])) {
          i++;
          continue;
        }
        if (isWrappedTableRow(lines, i)) {
          i = skipPastWrappedRow(lines, i);
          continue;
        }
        tableRows.push(i);
        i++;
      }
      blocks.push({ startLine: start, type: "table", tableRows });
      continue;
    }

    blocks.push({ startLine: i, type });
    i++;
    while (i < lines.length) {
      const nl = lines[i].trim();
      if (nl === "") break;
      if (/^#{1,6}\s/.test(nl)) break;
      if (/^```|^~~~/.test(nl)) break;
      i++;
    }
  }
  return blocks;
}

/** 可视顶行落在哪个块（最后一个 startLine ≤ line 的块） */
export function findBlockIndex(blocks: BlockLine[], line: number): number {
  let idx = 0;
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].startLine <= line) idx = i;
    else break;
  }
  return idx;
}

/** 表格内：源码行 → tableRows 下标（即第 N 个可对齐行 / 第 N 个 tr） */
export function resolveTableRowIndex(tableRows: number[], line: number): number {
  let rowIdx = 0;
  for (let r = 0; r < tableRows.length; r++) {
    if (tableRows[r] <= line) rowIdx = r;
    else break;
  }
  return rowIdx;
}

/**
 * 左（源码）→ 右（渲染）：非表格返回块元素；表格返回第 N 个 tr。
 * 分隔线行落到上一可对齐行（通常是表头），不产生错位。
 */
export function pickLeftSyncTarget(blockEl: HTMLElement, bl: BlockLine, line: number): HTMLElement {
  if (bl.type === "table" && bl.tableRows && bl.tableRows.length > 0 && blockEl.tagName === "TABLE") {
    const rowIdx = resolveTableRowIndex(bl.tableRows, line);
    const tr = blockEl.querySelectorAll("tr")[rowIdx];
    if (tr instanceof HTMLElement) return tr;
  }
  return blockEl;
}

/**
 * 右（渲染）→ 左（源码）：非表格返回块 startLine；表格按第 N 个 tr 取 tableRows[N]。
 */
export function pickRightSyncStartLine(
  blockEl: HTMLElement,
  bl: BlockLine,
  topOffset: number,
  contentTopFn: (el: HTMLElement) => number
): number {
  if (bl.type === "table" && bl.tableRows && bl.tableRows.length > 0 && blockEl.tagName === "TABLE") {
    const trs = Array.from(blockEl.querySelectorAll("tr")).filter(
      (el): el is HTMLTableRowElement => el instanceof HTMLTableRowElement
    );
    const n = Math.min(trs.length, bl.tableRows.length);
    let rowIdx = 0;
    for (let r = 0; r < n; r++) {
      if (contentTopFn(trs[r]) <= topOffset) rowIdx = r;
      else break;
    }
    return bl.tableRows[rowIdx] ?? bl.startLine;
  }
  return bl.startLine;
}

/** 防回环：程序滚动目标值仍等于当前 scrollTop（用户未动）则忽略该 scroll 事件 */
export function isProgScrollEcho(
  lastProg: { side: "left" | "right"; value: number } | null,
  side: "left" | "right",
  current: number,
  epsilon = 1
): boolean {
  return lastProg !== null && lastProg.side === side && Math.abs(current - lastProg.value) < epsilon;
}

/** 渲染块文本 → 源码行号映射
 * 解决「源码块数 ≠ 渲染块数（索引错位）」：给每个渲染块算源码起始行，
 * 用行号做匹配键，替代数组下标对齐。
 * 匹配策略：按渲染顺序逐块在源码中顺序扫描（指针只前进不回溯），
 * 用「块文本（剥 ⋮⋮ 手柄）+ 块标签」定位；找不到时回退到上一个已知行。
 */
export function buildRenderLineMap(
  renderBlocks: { el: HTMLElement; tag: string }[],
  srcLines: string[]
): (number | null)[] {
  const out: (number | null)[] = [];
  let scanFrom = 0; // 源码扫描指针（只前进）
  for (const b of renderBlocks) {
    // 剥掉块拖拽手柄（⋮⋮）和空白，取核心文本
    // 表格/列表用「第一个子行元素」文本做探针（textContent 拼接所有单元格会与源码错位）
    let text = "";
    if (b.tag === "TABLE") {
      const firstTr = b.el.querySelector("tr");
      const firstCell = firstTr ? firstTr.querySelector("th,td") : null;
      text = (firstCell?.textContent || "").trim();
    } else if (b.tag === "UL" || b.tag === "OL") {
      const firstLi = b.el.querySelector("li");
      text = (firstLi?.textContent || "").trim();
    } else {
      text = (b.el.textContent || "").replace(/⋮⋮/g, "").trim();
    }
    if (text.length === 0) {
      out.push(null);
      continue;
    }
    const probe = text.slice(0, 12); // 前 12 字符做探针（避免超长/歧义）
    let foundLine: number | null = null;
    for (let i = scanFrom; i < srcLines.length; i++) {
      const line = srcLines[i].trim();
      // 源码行包含探针文本（忽略 Markdown 符号差异：如 #、-、|、管道分隔）
      const lineClean = line.replace(/^\|/, "").replace(/\|/g, " ").replace(/^>\s*/, "").replace(/\s+/g, " ").trim();
      const probeClean = probe.replace(/^#+\s*/, "").replace(/^[-*+]\s*/, "").replace(/^\|/, "").replace(/\|/g, " ").replace(/^>\s*/, "").replace(/\s+/g, " ");
      if (lineClean.length > 0 && lineClean.includes(probeClean.trim())) {
        foundLine = i;
        break;
      }
    }
    if (foundLine !== null) {
      scanFrom = foundLine; // 指针推进到该行（后续块只在其后找）
      out.push(foundLine);
    } else {
      out.push(null); // 找不到（如代码块内容变化），由调用方回退
    }
  }
  return out;
}
