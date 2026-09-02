// ============================================================
// 文件关联打开核心逻辑（0.9.2）：.md 路径 → 授权 → 读取 → 文档集
// 与 useOpenUrl hook 分离，便于单测（与 openpath-drafts 同思路）
// ============================================================

import { fileNameFromPath } from "./file-drop";
import type { FsBackend, OpenDocument } from "./fs";

// 文件关联打开：只收 md/markdown（tauri.conf.json fileAssociations 声明范围）
// 注意：file-drop 的 classifyDropPaths 含 txt（拖拽收 txt 是既有行为），这里不用它
const FILE_ASSOC_EXT = /\.(md|markdown)$/i;

export type OpenUrlToastFn = (kind: "ok" | "err" | "info", msg: string) => void;

export type OpenUrlHandlerOpts = {
  fs: FsBackend;
  toast: OpenUrlToastFn;
  /** 打开一批文档（首个成为当前编辑） */
  openMany: (docs: OpenDocument[]) => Promise<void>;
  /** 路径授权（默认复用拖拽授权：弹对话框让用户选目录） */
  ensureAccess?: (path: string) => Promise<boolean>;
  /** toast 文案（测试可注入；生产用 i18n t()） */
  messages: {
    readFailedFile: (name: string) => string;
    openedOne: (name: string) => string;
    openedMany: (n: number) => string;
  };
};

/** 处理一批文件关联路径：过滤 md → 逐个授权 → 读取 → openMany → toast */
export async function handleOpenedPaths(
  paths: string[] | undefined | null,
  opts: OpenUrlHandlerOpts
): Promise<number> {
  if (!paths || paths.length === 0) return 0;
  const markdown = paths.filter((p) => p && FILE_ASSOC_EXT.test(fileNameFromPath(p)));
  if (markdown.length === 0) return 0;

  const ensure = opts.ensureAccess ?? (async (p: string) => {
    const { ensurePathAccessWithDialog } = await import("./fs");
    return ensurePathAccessWithDialog(p);
  });

  const docs: OpenDocument[] = [];
  for (const path of markdown) {
    try {
      const granted = await ensure(path);
      if (!granted) {
        opts.toast("err", opts.messages.readFailedFile(fileNameFromPath(path)));
        continue;
      }
      const content = await opts.fs.readFile(path);
      docs.push({ path, name: fileNameFromPath(path), content });
    } catch {
      opts.toast("err", opts.messages.readFailedFile(fileNameFromPath(path)));
    }
  }
  if (docs.length === 0) return 0;
  await opts.openMany(docs);
  opts.toast(
    "ok",
    docs.length === 1
      ? opts.messages.openedOne(docs[0].name)
      : opts.messages.openedMany(docs.length)
  );
  return docs.length;
}
