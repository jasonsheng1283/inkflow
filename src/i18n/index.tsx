// Inkflow i18n — global store & hook
// 用法：组件内 const { t, lang, setLang } = useI18n(); t("common.cancel")
// 语言为全局状态（useSyncExternalStore）：App 启动时 setLang(settings.language)，
// 设置面板切换时 setLang(code) 即时生效。
import { useMemo, useSyncExternalStore } from "react";
import en from "./en";
import zhCN from "./zh-CN";
import ja from "./ja";
import { LANGS, type Lang, type Dict } from "./dict";

const dicts: Record<Lang, Dict> = { en, "zh-CN": zhCN, ja };

let currentLang: Lang = "en";
const listeners = new Set<() => void>();
function emit() {
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function getLang() {
  return currentLang;
}

/** 设置全局语言（立即生效；同时写 settings 持久化由调用方负责） */
export function setLang(l: Lang) {
  if (l === currentLang) return;
  currentLang = l;
  emit();
}

export function useAppLang(): Lang {
  return useSyncExternalStore(subscribe, getLang);
}

export interface I18nCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  /** 按 "section.key" 取翻译；支持 {name} 插值；找不到时回退英文，再找不到返回 key 本身（便于发现漏译） */
  t: (path: string, params?: Record<string, string | number>) => string;
}

/** 平台修饰键：macOS 显示 ⌘，其他平台显示 Ctrl（快捷键文案用 {mod} 占位） */
export function platformMod(): string {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  return /Mac|iPhone|iPad/.test(ua) ? "⌘" : "Ctrl";
}

function makeT(lang: Lang): I18nCtx["t"] {
  return (path: string, params?: Record<string, string | number>): string => {
    const lookup = (dict: Dict): string | null => {
      let v: unknown = dict;
      for (const seg of path.split(".")) {
        if (v && typeof v === "object") v = (v as Record<string, unknown>)[seg];
        else return null;
      }
      return typeof v === "string" ? v : null;
    };
    let v = lookup(dicts[lang]);
    if (v == null) v = lookup(dicts.en);
    if (v == null) return path;
    // 自动注入 {mod}（平台修饰键），调用方可覆盖
    const merged: Record<string, string | number> = { mod: platformMod(), ...(params ?? {}) };
    return v.replace(/\{(\w+)\}/g, (_, k) => (k in merged ? String(merged[k]) : `{${k}}`));
  };
}

/** 模块级翻译（不依赖 hook，可在 lib 层使用）；语言 = 当前全局语言 */
export function tt(path: string, params?: Record<string, string | number>): string {
  return makeT(currentLang)(path, params);
}

export function useI18n(): I18nCtx {
  const lang = useAppLang();
  // fb10-2 修复：t/setLang 必须引用稳定（依赖 t 的 useCallback/effect 不能每次 render 重建，
  // 否则 useOpenUrl 等 effect 反复重挂 → 冷启动文件打开竞态丢路径）
  return useMemo(() => ({ lang, setLang, t: makeT(lang) }), [lang]);
}

export { LANGS };
export type { Lang };
