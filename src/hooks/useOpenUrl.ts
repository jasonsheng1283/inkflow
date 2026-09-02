// ============================================================
// 文件关联打开（0.9.2）：双击 .md / 右键「打开方式」→ Inkflow
// 桌面端：监听 Tauri "opened" 事件（RunEvent::Opened / 单实例转发）
// 冷启动：invoke take_opened_urls 拉取暂存路径（前端 ready 前到达的）
// 授权：复用拖拽授权机制（ensurePathAccessWithDialog），不新造
// 核心逻辑在 lib/open-url.ts（可单测），本 hook 只负责事件接线
// ============================================================

import { useCallback, useEffect } from "react";
import type { FsBackend, OpenDocument } from "../lib/fs";
import { handleOpenedPaths } from "../lib/open-url";
import { useI18n } from "../i18n";

export type OpenUrlToast = (kind: "ok" | "err" | "info", msg: string) => void;

type Opts = {
  fs: FsBackend;
  toast: OpenUrlToast;
  /** 打开一批文档（首个成为当前编辑）；由 useDocumentActions 提供 */
  openMany: (docs: OpenDocument[]) => Promise<void>;
};

export function useOpenUrl({ fs, toast, openMany }: Opts) {
  const { t } = useI18n();

  const handlePaths = useCallback(
    (paths: string[]) =>
      handleOpenedPaths(paths, {
        fs,
        toast,
        openMany,
        messages: {
          readFailedFile: (name: string) => t("toast.readFailedFile", { name }),
          openedOne: (name: string) => t("toast.openedOne", { name }),
          openedMany: (n: number) => t("toast.openedMany", { n }),
        },
      }),
    [fs, openMany, toast, t]
  );

  useEffect(() => {
    if (!fs.isDesktop) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        // 冷启动暂存路径（前端 ready 前 RunEvent::Opened 已触发）
        const { invoke } = await import("@tauri-apps/api/core");
        const pending = (await invoke("take_opened_urls")) as string[];
        if (!cancelled && pending.length > 0) void handlePaths(pending);
        // 运行中事件（双击文件 / 单实例转发）
        const { listen } = await import("@tauri-apps/api/event");
        unlisten = await listen<string[]>("opened", (e) => {
          if (!cancelled) void handlePaths(e.payload);
        });
        if (cancelled) unlisten?.();
      } catch {
        /* 非 Tauri 运行时忽略 */
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [fs.isDesktop, handlePaths]);

  return null;
}
