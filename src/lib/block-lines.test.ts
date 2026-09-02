// @vitest-environment happy-dom
// 表格行级锚点：buildBlockLines 记录每行 startLine；第 N 行 ↔ 第 N 个 tr；
// 分隔线/单元格折行跳过；非表格块回归；防回环值验证。
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Editor, rootCtx, defaultValueCtx, editorViewCtx } from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import {
  buildBlockLines,
  buildRenderLineMap,
  findBlockIndex,
  isProgScrollEcho,
  isTableSeparator,
  isWrappedTableRow,
  pickLeftSyncTarget,
  pickRightSyncStartLine,
  resolveTableRowIndex,
  type BlockLine,
} from "./block-lines";

const NON_TABLE_MD = `# 标题

段落一行
段落二行

- 列表甲
- 列表乙

> 引用

\`\`\`js
const a = 1;
\`\`\`
`;

/** 改前（块级不做行级）非表格块的 startLine 契约：不得因表格锚点改动而变化 */
const NON_TABLE_EXPECTED: { startLine: number; type: string }[] = [
  { startLine: 0, type: "heading" },
  { startLine: 2, type: "para" },
  { startLine: 5, type: "list" },
  { startLine: 8, type: "quote" },
  { startLine: 10, type: "code" },
];

function makeTable(rows: string[][]): HTMLTableElement {
  const table = document.createElement("table");
  const tbody = document.createElement("tbody");
  rows.forEach((cells, ri) => {
    const tr = document.createElement("tr");
    if (ri === 0) tr.setAttribute("data-is-header", "true");
    cells.forEach((text) => {
      const cell = document.createElement(ri === 0 ? "th" : "td");
      const p = document.createElement("p");
      p.textContent = text;
      cell.appendChild(p);
      tr.appendChild(cell);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  return table;
}

describe("isTableSeparator", () => {
  it("识别 GFM 分隔线并拒绝数据行", () => {
    expect(isTableSeparator("| --- | --- |")).toBe(true);
    expect(isTableSeparator("|---|---|")).toBe(true);
    expect(isTableSeparator("| :--- | :---: | ---: |")).toBe(true);
    expect(isTableSeparator("| 列A | 列B |")).toBe(false);
    expect(isTableSeparator("| 1 | 2 |")).toBe(false);
    expect(isTableSeparator("# 标题")).toBe(false);
  });
});

describe("buildBlockLines 非表格回归", () => {
  it("标题/段落/列表/引用/代码块 startLine 与改前完全一致", () => {
    const blocks = buildBlockLines(NON_TABLE_MD);
    expect(blocks.map(({ startLine, type }) => ({ startLine, type }))).toEqual(NON_TABLE_EXPECTED);
    for (const b of blocks) {
      expect(b.tableRows).toBeUndefined();
    }
  });
});

describe("buildBlockLines 表格行级锚点", () => {
  it("表头 startLine=0，分隔线跳过，数据行按行计", () => {
    const md = `| 列A | 列B |
| --- | --- |
| 1 | 2 |
| 3 | 4 |`;
    const blocks = buildBlockLines(md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe("table");
    expect(blocks[0].startLine).toBe(0);
    // 表头=0，分隔线行 1 跳过，数据行 2、3
    expect(blocks[0].tableRows).toEqual([0, 2, 3]);
  });

  it("表格在文档中间时 startLine 是绝对行号，非表格块 startLine 不变", () => {
    const md = `# 标题

前段

| A | B |
| --- | --- |
| 1 | 2 |
| 3 | 4 |

后段
`;
    const blocks = buildBlockLines(md);
    expect(blocks.map(({ startLine, type }) => ({ startLine, type }))).toEqual([
      { startLine: 0, type: "heading" },
      { startLine: 2, type: "para" },
      { startLine: 4, type: "table" },
      { startLine: 9, type: "para" },
    ]);
    expect(blocks[2].tableRows).toEqual([4, 6, 7]);
  });

  it("单元格折行占的多行不做锚点（该行跳过），后续单行数据行仍计", () => {
    const md = `| A | B |
| --- | --- |
| 1 | 2 |
| multi
line | x |
| 3 | 4 |`;
    const lines = md.split("\n");
    expect(isWrappedTableRow(lines, 3)).toBe(true);
    const blocks = buildBlockLines(md);
    expect(blocks[0].tableRows).toEqual([0, 2, 5]);
    // 折行起始行 3、延续行 4 都不在 tableRows 里
    expect(blocks[0].tableRows).not.toContain(3);
    expect(blocks[0].tableRows).not.toContain(4);
  });
});

describe("行号映射 第 N 行 ↔ 第 N 个 tr", () => {
  const tableRows = [4, 6, 7]; // 文档中间的表：表头=4(N=0)，数据=6(N=1)、7(N=2)

  it("源码第 N 行（表头=0，跳过分隔线）对应 tableRows 下标 N", () => {
    expect(resolveTableRowIndex(tableRows, 4)).toBe(0);
    expect(resolveTableRowIndex(tableRows, 5)).toBe(0); // 分隔线落到表头，不错位
    expect(resolveTableRowIndex(tableRows, 6)).toBe(1);
    expect(resolveTableRowIndex(tableRows, 7)).toBe(2);
  });

  it("左→右：第 N 行对齐第 N 个 tr（含表头）", () => {
    const table = makeTable([
      ["列A", "列B"],
      ["1", "2"],
      ["3", "4"],
    ]);
    const bl: BlockLine = { startLine: 4, type: "table", tableRows };
    const trs = table.querySelectorAll("tr");
    expect(trs).toHaveLength(3);
    expect(pickLeftSyncTarget(table, bl, 4)).toBe(trs[0]);
    expect(pickLeftSyncTarget(table, bl, 6)).toBe(trs[1]);
    expect(pickLeftSyncTarget(table, bl, 7)).toBe(trs[2]);
  });

  it("右→左：第 N 个 tr 对应源码 tableRows[N]", () => {
    const table = makeTable([["列A"], ["1"], ["3"]]);
    const trs = [...table.querySelectorAll("tr")] as HTMLElement[];
    const tops = new Map(trs.map((tr, i) => [tr, i * 20] as const));
    const contentTop = (el: HTMLElement) => tops.get(el) ?? 0;
    const bl: BlockLine = { startLine: 4, type: "table", tableRows };
    expect(pickRightSyncStartLine(table, bl, 0, contentTop)).toBe(4);
    expect(pickRightSyncStartLine(table, bl, 20, contentTop)).toBe(6);
    expect(pickRightSyncStartLine(table, bl, 40, contentTop)).toBe(7);
  });

  it("非表格块：pick 返回块元素本身、startLine 不变", () => {
    const p = document.createElement("p");
    const h = document.createElement("h1");
    const ul = document.createElement("ul");
    const quote = document.createElement("blockquote");
    const pre = document.createElement("pre");
    const para: BlockLine = { startLine: 2, type: "para" };
    const heading: BlockLine = { startLine: 0, type: "heading" };
    const list: BlockLine = { startLine: 5, type: "list" };
    const q: BlockLine = { startLine: 8, type: "quote" };
    const code: BlockLine = { startLine: 10, type: "code" };
    expect(pickLeftSyncTarget(p, para, 2)).toBe(p);
    expect(pickLeftSyncTarget(h, heading, 0)).toBe(h);
    expect(pickLeftSyncTarget(ul, list, 5)).toBe(ul);
    expect(pickLeftSyncTarget(quote, q, 8)).toBe(quote);
    expect(pickLeftSyncTarget(pre, code, 10)).toBe(pre);
    expect(pickRightSyncStartLine(p, para, 0, () => 0)).toBe(2);
    expect(pickRightSyncStartLine(h, heading, 0, () => 0)).toBe(0);
    expect(pickRightSyncStartLine(ul, list, 0, () => 0)).toBe(5);
    expect(pickRightSyncStartLine(quote, q, 0, () => 0)).toBe(8);
    expect(pickRightSyncStartLine(pre, code, 0, () => 0)).toBe(10);
  });

  it("findBlockIndex 非表格文档与表格文档都按 startLine 找块（表格仍是一块）", () => {
    const plain = buildBlockLines(NON_TABLE_MD);
    expect(findBlockIndex(plain, 0)).toBe(0);
    expect(findBlockIndex(plain, 2)).toBe(1);
    expect(findBlockIndex(plain, 3)).toBe(1); // 段落第二行仍属同一块
    expect(findBlockIndex(plain, 5)).toBe(2);
    expect(findBlockIndex(plain, 10)).toBe(4);

    const withTable = buildBlockLines(`# 标题

| A | B |
| --- | --- |
| 1 | 2 |
`);
    expect(withTable).toHaveLength(2); // heading + 一整张表，不是每行一块
    expect(findBlockIndex(withTable, 0)).toBe(0);
    expect(findBlockIndex(withTable, 2)).toBe(1);
    expect(findBlockIndex(withTable, 4)).toBe(1);
  });
});

describe("防回环 lastProg 值验证", () => {
  it("程序滚动值仍等于当前 scrollTop 时忽略（用户未动）", () => {
    const lastProg = { side: "right" as const, value: 120 };
    expect(isProgScrollEcho(lastProg, "right", 120)).toBe(true);
    expect(isProgScrollEcho(lastProg, "right", 120.4)).toBe(true);
    expect(isProgScrollEcho(lastProg, "left", 120)).toBe(false);
    expect(isProgScrollEcho(lastProg, "right", 200)).toBe(false);
    expect(isProgScrollEcho(null, "right", 120)).toBe(false);
  });
});

describe("buildRenderLineMap（渲染块行号映射，修复索引错位）", () => {
  const srcLines = `# 标题
段落一
段落二

| 列A | 列B |
| --- | --- |
| 1 | 2 |
| 3 | 4 |

- 列表项一
- 列表项二

> 引用块
`.split("\n");

  function el(tag: string, text: string): HTMLElement {
    const e = document.createElement(tag);
    e.textContent = text;
    return e;
  }
  // 表格 helper：创建带 tr>th 结构的真实表格（buildRenderLineMap 取 first cell）
  function makeTableEl(headerCells: string[]): HTMLTableElement {
    const table = document.createElement("table");
    const tr = document.createElement("tr");
    headerCells.forEach((c) => {
      const th = document.createElement("th");
      th.textContent = c;
      tr.appendChild(th);
    });
    table.appendChild(tr);
    return table;
  }

  it("渲染块数 ≠ 源码块数（表格展开）时，用文本匹配定位源码行", () => {
    // 渲染侧：标题、段落、表格拆成多个 tr（渲染块数 > 源码块数）
    const renderBlocks = [
      { el: el("h1", "⋮⋮标题"), tag: "H1" },
      { el: el("p", "⋮⋮段落一"), tag: "P" },
      { el: el("p", "⋮⋮段落二"), tag: "P" },
      { el: makeTableEl(["列A", "列B"]), tag: "TABLE" }, // first cell = 列A
      { el: (() => { const u = document.createElement("ul"); const li = document.createElement("li"); li.textContent = "列表项一"; u.appendChild(li); return u; })(), tag: "UL" }, // first li = 列表项一
      { el: el("blockquote", "⋮⋮引用块"), tag: "BLOCKQUOTE" },
    ];
    const map = buildRenderLineMap(renderBlocks, srcLines);
    // 标题→0、段落一→1、段落二→2、表格→4（表头行）、列表→9、引用→12
    expect(map).toEqual([0, 1, 2, 4, 9, 12]);
  });

  it("相邻同类块（两个段落）不因索引错位而错配", () => {
    const renderBlocks = [
      { el: el("p", "⋮⋮段落一"), tag: "P" },
      { el: el("p", "⋮⋮段落二"), tag: "P" },
    ];
    const map = buildRenderLineMap(renderBlocks, srcLines);
    expect(map).toEqual([1, 2]); // 各自对应正确行，不是都指向第一行
  });

  it("空文本块返回 null，不干扰后续匹配", () => {
    const renderBlocks = [
      { el: el("h1", "⋮⋮标题"), tag: "H1" },
      { el: el("div", ""), tag: "DIV" },
      { el: el("p", "⋮⋮段落一"), tag: "P" },
    ];
    const map = buildRenderLineMap(renderBlocks, srcLines);
    expect(map).toEqual([0, null, 1]);
  });
});

describe("Milkdown 真实表格 DOM：第 N 行 ↔ 第 N 个 tr", () => {
  let host: HTMLDivElement;
  let editor: Editor;

  beforeEach(async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    editor = await Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, host);
        ctx.set(
          defaultValueCtx,
          `| 列A | 列B |
| --- | --- |
| 1 | 2 |
| 3 | 4 |`
        );
      })
      .use(commonmark)
      .use(gfm)
      .create();
  });

  afterEach(() => {
    editor.destroy();
    host.remove();
  });

  it("tableRows 条数等于 tr 数，第 N 个 tr 文本对应源码第 N 行", () => {
    const md = `| 列A | 列B |
| --- | --- |
| 1 | 2 |
| 3 | 4 |`;
    const blocks = buildBlockLines(md);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    const table = view.dom.querySelector("table");
    expect(table).toBeTruthy();
    const trs = table!.querySelectorAll("tr");
    expect(blocks[0].tableRows).toEqual([0, 2, 3]);
    expect(trs.length).toBe(blocks[0].tableRows!.length);

    const bl = blocks[0];
    expect(pickLeftSyncTarget(table as HTMLElement, bl, 0).textContent).toContain("列A");
    expect(pickLeftSyncTarget(table as HTMLElement, bl, 2).textContent).toContain("1");
    expect(pickLeftSyncTarget(table as HTMLElement, bl, 3).textContent).toContain("3");
    expect(pickLeftSyncTarget(table as HTMLElement, bl, 0)).toBe(trs[0]);
    expect(pickLeftSyncTarget(table as HTMLElement, bl, 2)).toBe(trs[1]);
    expect(pickLeftSyncTarget(table as HTMLElement, bl, 3)).toBe(trs[2]);
  });
});
