/** 拖放入窗：识别 Markdown / 非 Markdown（R2） */

const MD_EXT = /\.(md|markdown|txt)$/i;

export function isMarkdownFileName(name: string): boolean {
  return MD_EXT.test(name.trim());
}

export function fileNameFromPath(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export type DropClassifyResult = {
  markdown: string[];
  other: string[];
};

/** 桌面端：按路径扩展名分类 */
export function classifyDropPaths(paths: string[]): DropClassifyResult {
  const markdown: string[] = [];
  const other: string[] = [];
  for (const p of paths) {
    if (!p) continue;
    if (isMarkdownFileName(fileNameFromPath(p))) markdown.push(p);
    else other.push(p);
  }
  return { markdown, other };
}

/** Web 端：按 File.name 分类 */
export function classifyDropFiles(files: File[]): {
  markdown: File[];
  other: File[];
} {
  const markdown: File[] = [];
  const other: File[] = [];
  for (const f of files) {
    if (isMarkdownFileName(f.name)) markdown.push(f);
    else other.push(f);
  }
  return { markdown, other };
}
