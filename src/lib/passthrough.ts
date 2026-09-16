// ============================================================
// 块级透传（block passthrough）——0.10 vault「不污染」的完备实现
// 背景（产品决策 终审 2026-09-13 确认项）：用户编辑 A 段后保存，整篇 remark
// 序列化会把没碰过的 B 段一起 normalize（_emphasis_→*emphasis*、行尾双空格
// →反斜杠换行）= 序列化反手动了用户没碰的内容。
//
// 原理：save 时对「打开时原文」与「编辑器序列化结果」做 top-level 块级对齐：
//  - 指纹相同（= 用户没碰该块，仅 remark normalize 差异）→ 写回原文中该块的
//    原始字节切片（remark AST 节点自带 position offset，直接 slice 原文，
//    含块后紧随空白；块间 ≥1 空行归一为一个空行——markdown 语义等价，
//    不属于内容字符，此取舍已在设计决策文档写死）
//  - 指纹不同（= 用户真的编辑了该块）→ 用编辑器序列化的块文本
//  - 原文有、序列化没有的块 = 被删除 → 跳过；序列化新增的块 = 新增 → 追加
// 磁盘零改动红线：本模块只在保存路径做字节选择，不改任何未编辑内容。
// ============================================================

import { unified } from "unified";
import remarkParse from "remark-parse";

const mdParser = unified().use(remarkParse);

/** 规范化指纹：剥掉 remark 会 normalize 的东西（空白/反斜杠/marker 字符），保留内容字符。
 *  编辑了实际内容字符 → 指纹必变；仅 marker 风格/空白差异 → 指纹不变。 */
function fingerprint(blockText: string): string {
  return blockText
    .replace(/\r\n?/g, "\n")
    .replace(/\s+/g, "")      // 空白全剥（行尾空格/缩进/空行差异）
    .replace(/[*_`~\\]/g, ""); // marker 风格字符剥除（*_`~ 与转义符）
}

interface BlockSpan {
  fp: string;
  text: string;  // 序列化形态文本（new 块输出用）
  start: number; // 原文切片起点（old 专属；new 无意义）
  end: number;   // 原文切片终点（old 专属）
}

/** top-level 块解析（old：原文位置；new：序列化文本） */
function parseBlocks(src: string, keepText: boolean): BlockSpan[] {
  const tree = mdParser.parse(src);
  const out: BlockSpan[] = [];
  for (const child of tree.children) {
    // 注意：offset 可为 0（首块），不能用 falsy 判断
    const start = child.position?.start?.offset;
    const end = child.position?.end?.offset;
    if (start === undefined || end === undefined) continue;
    const text = src.slice(start, end);
    out.push({ fp: fingerprint(text), text: keepText ? text : "", start, end });
  }
  return out;
}

/** old 块 k 的保真切片：[start, end + 紧随空白]，不超过下一 old 块 start（空白止于非空白前） */
function sliceWithTrailingBlank(src: string, blocks: BlockSpan[], k: number): string {
  const b = blocks[k];
  const hardEnd = k + 1 < blocks.length ? blocks[k + 1].start : src.length;
  let p = b.end;
  while (p < hardEnd && /\s/.test(src[p])) p++;
  // p 停在紧随空白之后（下一块起点或原文尾）——含本块与后块之间的空行
  return src.slice(b.start, p);
}

export function passthroughRebuild(original: string, serialized: string): string {
  if (!original) return serialized;
  const olds = parseBlocks(original, false);
  const news = parseBlocks(serialized, true);
  if (olds.length === 0) return serialized;

  // LCS 对齐（块数量级 = 文档块数，O(n·m) 足够）
  const n = olds.length;
  const m = news.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = olds[i].fp === news[j].fp ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const oldToNew = new Map<number, number>();
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (olds[i].fp === news[j].fp) {
      oldToNew.set(i, j);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  if (oldToNew.size === 0) return serialized; // 全部重排/全编辑 → 全用序列化

  // new 序输出：对上的块用原文切片（字节保真），未对上的用序列化文本（用户编辑/新增）
  const newToOld = new Map<number, number>();
  for (const [oi, nj] of oldToNew) newToOld.set(nj, oi);

  const segments: string[] = [];
  for (let nj = 0; nj < m; nj++) {
    const oi = newToOld.get(nj);
    if (oi !== undefined) {
      segments.push(sliceWithTrailingBlank(original, olds, oi).replace(/\s+$/, ""));
    } else {
      segments.push(news[nj].text.replace(/\s+$/, ""));
    }
  }

  // 拼接：段间统一 \n\n（块间空行归一，markdown 语义等价）
  const body = segments.join("\n\n");
  // 尾换行跟随原文（原文以换行结尾则保留一个 \n）
  const tail = original.endsWith("\n") ? "\n" : "";
  return body + tail;
}
