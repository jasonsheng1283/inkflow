// ============================================================
// 拖放入窗（R2）：.md/.markdown/.txt 打开进文档集；非 md 提示忽略
// 桌面：Tauri onDragDropEvent；Web：HTML5 File drop
// ============================================================

import { useCallback, useEffect, useState } from "react";
import {
  classifyDropFiles,
  classifyDropPaths,
  fileNameFromPath,
} from "../lib/file-drop";
import { ensurePathAccessWithDialog, type FsBackend, type OpenDocument } from "../lib/fs";
import { useI18n } from "../i18n";

export type DropToast = (kind: "ok" | "err" | "info", msg: string) => void;

type Opts = {
  fs: FsBackend;
  toast: DropToast;
  /** 打开一批文档（首个成为当前编辑）；由 useDocumentActions 提供 */
  openMany: (docs: OpenDocument[]) => Promise<void>;
};

export function useFileDrop({ fs, toast, openMany }: Opts) {
  const { t } = useI18n();
  const [dragging, setDragging] = useState(false);

  const handleMdDocs = useCallback(
    async (docs: OpenDocument[], skipped: number) => {
      if (skipped > 0) {
        toast("info", t("toast.ignoredFiles", { n: skipped }));
      }
      if (docs.length === 0) return;
      await openMany(docs);
      toast(
        "ok",
        docs.length === 1 ? t("toast.openedOne", { name: docs[0].name }) : t("toast.openedMany", { n: docs.length })
      );
    },
    [openMany, toast]
  );

  const onDesktopPaths = useCallback(
    async (paths: string[]) => {
      const { markdown, other } = classifyDropPaths(paths);
      const docs: OpenDocument[] = [];
      for (const path of markdown) {
        try {
          const granted = await ensurePathAccessWithDialog(path);
          if (!granted) {
            toast("err", t("toast.readFailedFile", { name: fileNameFromPath(path) }));
            continue;
          }
          const content = await fs.readFile(path);
          docs.push({ path, name: fileNameFromPath(path), content });
        } catch {
          toast("err", t("toast.readFailedFile", { name: fileNameFromPath(path) }));
        }
      }
      await handleMdDocs(docs, other.length);
    },
    [fs, handleMdDocs, toast]
  );

  const onWebFiles = useCallback(
    async (files: File[]) => {
      const { markdown, other } = classifyDropFiles(files);
      const docs: OpenDocument[] = [];
      for (const file of markdown) {
        try {
          const content = await file.text();
          const stamp = Date.now();
          docs.push({
            path: `/picked/${stamp}-${file.name}`,
            name: file.name,
            content,
            isDraft: true,
          });
        } catch {
          toast("err", t("toast.readFailedFile", { name: file.name }));
        }
      }
      await handleMdDocs(docs, other.length);
    },
    [handleMdDocs, toast]
  );

  // 桌面：Tauri 拖放
  useEffect(() => {
    if (!fs.isDesktop) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        unlisten = await getCurrentWindow().onDragDropEvent((event) => {
          const t = event.payload.type;
          if (t === "enter" || t === "over") setDragging(true);
          else if (t === "leave") setDragging(false);
          else if (t === "drop") {
            setDragging(false);
            void onDesktopPaths(event.payload.paths ?? []);
          }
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
  }, [fs.isDesktop, onDesktopPaths]);

  // Web：HTML5 拖放（桌面端不用，避免与 Tauri 双触发）
  useEffect(() => {
    if (fs.isDesktop) return;

    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes("Files");

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      setDragging(true);
    };
    const onDragLeave = (e: DragEvent) => {
      // 离开窗口
      if (e.relatedTarget === null) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      const list = e.dataTransfer?.files;
      if (!list || list.length === 0) return;
      void onWebFiles(Array.from(list));
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [fs.isDesktop, onWebFiles]);

  return { dragging };
}
