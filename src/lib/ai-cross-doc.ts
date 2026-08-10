/** 跨文档问答：拼装附加文档上下文（R2） */

import { tt } from "../i18n";
export const CROSS_DOC_MAX = 3;
export const CROSS_DOC_CHARS = 3500;

export type CrossDocPiece = { name: string; content: string };

export function truncateDocContent(content: string, max = CROSS_DOC_CHARS): string {
  const t = content.trim();
  if (t.length <= max) return t;
  const notice = `\n\n${tt("ai.truncated", { n: t.length })}`;
  const keep = Math.max(0, max - notice.length);
  return `${t.slice(0, keep)}${notice}`;
}

/** 把附加文档拼进用户消息上下文块 */
export function appendCrossDocContext(
  baseContext: string,
  extras: CrossDocPiece[]
): string {
  if (extras.length === 0) return baseContext;
  const blocks = extras.map(
    (d) => `${tt("ai.attachedDoc", { name: d.name })}\n${truncateDocContent(d.content)}`
  );
  const extra = blocks.join("\n\n");
  if (!baseContext.trim()) return extra;
  return `${baseContext.trim()}\n\n${extra}`;
}

export function crossDocLabel(extraCount: number, baseLabel: string): string {
  if (extraCount <= 0) return baseLabel;
  return tt("ai.crossDocCount", { base: baseLabel, n: extraCount });
}
