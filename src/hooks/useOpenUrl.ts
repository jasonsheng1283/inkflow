// ============================================================
// 文件关联打开（0.9.2）：双击 .md / 右键「打开方式」→ Inkflow
// fb10 A 方案（产品决策 裁决）：暂存区唯一源 + 信号模型
// - Rust 侧：所有入口（冷启动 argv / RunEvent::Opened / 单实例）只把路径写入
//   OpenedUrls 暂存，再 emit("opened") 空信号（payload 不承载路径）
// - 本 hook：先建立 listen（收到信号 → pull 拉取暂存），再 mount 拉取一次兜底
// - take_opened_urls 是 drain 单消费 → 无重复无丢失；busy/rerun 防信号并发丢路径
// 授权：复用拖拽授权机制（ensurePathAccessWithDialog），不新造
// 核心逻辑在 lib/open-url.ts（可单测），本 hook 只负责事件接线
// ============================================================

import { useCallback, useEffect, useRef } from "react";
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

  // fb10-2 修复：effect 只依赖稳定的 fs.isDesktop——handlePaths 每次 render 都可能变
  // （依赖链含 t 等），若进 effect 依赖数组会反复 cleanup/重挂，冷启动渲染风暴期间
  // pull 拿到路径后被 cancelled 打断 → take（drain 单消费）路径永久丢失 → 打开空文档。
  const handlePathsRef = useRef(handlePaths);
  handlePathsRef.current = handlePaths;

  useEffect(() => {
    if (!fs.isDesktop) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    // busy/rerun：pull 进行中又来信号 → rerun 标记，当前 pull 结束后再拉一轮，路径不滞留
    let busy = false;
    let rerun = false;

    const pull = async () => {
      if (busy) {
        rerun = true;
        return;
      }
      busy = true;
      try {
        do {
          rerun = false;
          const { invoke } = await import("@tauri-apps/api/core");
          const pending = (await invoke("take_opened_urls")) as string[];
          if (!cancelled && pending.length > 0) await handlePathsRef.current(pending);
        } while (rerun && !cancelled);
      } catch {
        /* 非 Tauri 运行时忽略 */
      } finally {
        busy = false;
      }
    };

    void (async () => {
      try {
        // 1) 先建立监听：之后的「打开文件」信号都能收到（冷启动早到的路径此时仍在暂存，不会被信号错过）
        const { listen } = await import("@tauri-apps/api/event");
        unlisten = await listen<string[]>("opened", () => {
          if (!cancelled) void pull();
        });
        if (cancelled) {
          unlisten?.();
          return;
        }
        // 2) mount 拉取一次：消费前端 ready 前已到达暂存的冷启动路径
        await pull();
      } catch {
        /* 非 Tauri 运行时忽略 */
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
    // fs.isDesktop 是稳定布尔（fs 对象本身 useRef 持有）——仅此依赖，杜绝重挂
  }, [fs.isDesktop]);

  return null;
}
