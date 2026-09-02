// 正文字体 / 代码字体选项。UI 字体不开放。
// default → 不覆盖 CSS 变量，沿用 tokens.css（默认即现状）。

export const BODY_FONT_IDS = ["default", "system", "source-han", "georgia"] as const;
export type BodyFont = (typeof BODY_FONT_IDS)[number];

export const CODE_FONT_IDS = ["default", "system", "cascadia"] as const;
export type CodeFont = (typeof CODE_FONT_IDS)[number];

/** 非 default 才写入 --font-serif；default 为 null（删除内联覆盖） */
export const BODY_FONT_STACKS: Record<BodyFont, string | null> = {
  default: null,
  system: 'ui-serif, "Songti SC", "Songti TC", "SimSun", "Noto Serif CJK SC", serif',
  "source-han": '"Noto Serif CJK SC", "Source Han Serif SC", "Source Serif 4", serif',
  georgia: 'Georgia, "Palatino Linotype", "Source Serif 4", "Noto Serif CJK SC", serif',
};

export const CODE_FONT_STACKS: Record<CodeFont, string | null> = {
  default: null,
  system: 'ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace',
  cascadia: '"Cascadia Code", "Cascadia Mono", Consolas, "Courier New", monospace',
};

export function isBodyFont(v: unknown): v is BodyFont {
  return typeof v === "string" && (BODY_FONT_IDS as readonly string[]).includes(v);
}

export function isCodeFont(v: unknown): v is CodeFont {
  return typeof v === "string" && (CODE_FONT_IDS as readonly string[]).includes(v);
}

type StyleTarget = {
  setProperty: (name: string, value: string) => void;
  removeProperty: (name: string) => string;
};

function resolveStack<T extends string>(
  id: string | undefined,
  stacks: Record<T, string | null>
): string | null {
  if (!id || !(id in stacks)) return null;
  return stacks[id as T];
}

/** 把字体选择写到 --font-serif / --font-mono。default 或未知值 → 移除内联，回到 tokens.css */
export function applyFontSettings(
  bodyFont?: string,
  codeFont?: string,
  target?: StyleTarget | null
): void {
  const root =
    target ??
    (typeof document !== "undefined" ? document.documentElement.style : null);
  if (!root) return;
  const body = resolveStack(bodyFont, BODY_FONT_STACKS);
  const code = resolveStack(codeFont, CODE_FONT_STACKS);
  if (body) root.setProperty("--font-serif", body);
  else root.removeProperty("--font-serif");
  if (code) root.setProperty("--font-mono", code);
  else root.removeProperty("--font-mono");
}
