/** 去掉 AI 常包的 ```markdown … ``` 围栏，便于直接写回文档 */
export function unwrapAiMarkdown(raw: string): string {
  const t = raw.trim();
  const m = t.match(/^```(?:markdown|md)?\r?\n([\s\S]*?)\r?\n```$/i);
  if (m) return m[1].replace(/\s+$/, "");
  return t;
}
