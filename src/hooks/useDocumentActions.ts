// ============================================================
// Inkflow 文档集操作：打开 / 新建 / 导入 / 移出列表 / 欢迎文档
// ============================================================

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { EditorHandle } from "../components/Editor";
import { clearDocSessions } from "../lib/ai-sessions";
import type { FsBackend, OpenDocument } from "../lib/fs";
import {
  loadManifest,
  removeFromManifest,
  upsertManifest,
  upsertMany,
  type DocEntry,
} from "../lib/manifest";
import { saveSettings, type Settings } from "../lib/settings";
import { getWelcomeDoc } from "../lib/welcome";
import { useAppLang } from "../i18n";
import { normalizeNewFileName } from "../lib/new-file";
import { useI18n } from "../i18n";

export type DocToast = (kind: "ok" | "err" | "info", msg: string, action?: string) => void;

export type UseDocumentActionsOpts = {
  fs: FsBackend;
  toast: DocToast;
  docRef: MutableRefObject<OpenDocument>;
  editorRef: MutableRefObject<EditorHandle | null>;
  setDoc: Dispatch<SetStateAction<OpenDocument>>;
  setDocs: Dispatch<SetStateAction<DocEntry[]>>;
  setMarkdown: Dispatch<SetStateAction<string>>;
  setSourceContent: Dispatch<SetStateAction<string>>;
  setSaved: Dispatch<SetStateAction<boolean>>;
  savedRef: MutableRefObject<boolean>;
  setEditorKey: Dispatch<SetStateAction<number>>;
  setSidebarKey: Dispatch<SetStateAction<number>>;
  setSettings: Dispatch<SetStateAction<Settings>>;
};

export function useDocumentActions(opts: UseDocumentActionsOpts) {
  const lang = useAppLang();
  const { t } = useI18n();
  const {
    fs,
    toast,
    docRef,
    editorRef,
    setDoc,
    setDocs,
    setMarkdown,
    setSourceContent,
    setSaved,
    savedRef,
    setEditorKey,
    setSidebarKey,
    setSettings,
  } = opts;

  const openDoc = useCallback(
    async (d: OpenDocument) => {
      setDoc(d);
      setMarkdown(d.content);
      setSourceContent(d.content);
      savedRef.current = true;
      setSaved(true);
      setDocs(upsertManifest({ path: d.path, name: d.name }));
      setEditorKey((k) => k + 1);
    },
    [savedRef, setDoc, setDocs, setEditorKey, setMarkdown, setSaved, setSourceContent]
  );

  const openPath = useCallback(
    async (path: string) => {
      try {
        const name = path.split(/[\\/]/).pop() ?? "untitled.md";
        // 虚拟草稿（/drafts/ 前缀，如 welcome.md）：磁盘上无此文件，走内存模板打开（2026-08-31 修：切语言后点 welcome 报 Failed to read file）
        if (path.startsWith("/drafts/")) {
          const d: OpenDocument = {
            path,
            name,
            content: path.endsWith("welcome.md") ? getWelcomeDoc(lang) : "",
            isDraft: true,
          };
          await openDoc(d);
          return;
        }
        const content = await fs.readFile(path);
        await openDoc({ path, name, content });
      } catch {
        toast("err", t("toast.readFailed"));
      }
    },
    [fs, openDoc, toast, lang]
  );

  /** 拖放/批量打开：全部写入文档集，第一个成为当前编辑 */
  const openMany = useCallback(
    async (docs: OpenDocument[]) => {
      if (docs.length === 0) return;
      for (const d of docs) {
        setDocs(upsertManifest({ path: d.path, name: d.name }));
      }
      await openDoc(docs[0]);
      setSidebarKey((k) => k + 1);
    },
    [openDoc, setDocs, setSidebarKey]
  );

  const handleOpenWelcome = useCallback(() => {
    const d: OpenDocument = {
      path: "/drafts/welcome.md",
      name: t("sidebar.welcomeDocName"),
      content: getWelcomeDoc(lang),
      isDraft: true,
    };
    void openDoc(d);
  }, [openDoc]);

  const handleHideWelcome = useCallback(() => {
    setSettings((s) => {
      const next = { ...s, welcomeHidden: true };
      saveSettings(next);
      return next;
    });
    toast("ok", t("toast.deleteWelcomeDone"));
  }, [setSettings, toast]);

  const handleRecreateWelcome = useCallback(() => {
    setSettings((s) => {
      const next = { ...s, welcomeHidden: false };
      saveSettings(next);
      return next;
    });
    handleOpenWelcome();
  }, [handleOpenWelcome, setSettings]);

  const handleOpenDialog = useCallback(async () => {
    try {
      const d = await fs.openFileDialog();
      if (d) await openDoc(d);
    } catch (e) {
      toast("err", t("toast.openFailedMsg", { msg: e instanceof Error ? e.message : t("toast.unknownError") }));
    }
  }, [fs, openDoc, toast]);

  const handleImportFolder = useCallback(async () => {
    if (!fs.isDesktop) {
      await handleOpenDialog();
      return;
    }
    const dir = await fs.openDirDialog();
    if (!dir) return;
    try {
      localStorage.setItem("inkflow.lastFolder.v1", dir);
    } catch {
      /* 忽略 */
    }
    const collected: { path: string; name: string }[] = [];
    const walk = async (p: string) => {
      const entries = await fs.listDir(p);
      for (const e of entries) {
        if (e.isDir) await walk(e.path);
        else if (/\.(md|markdown)$/i.test(e.name)) collected.push({ path: e.path, name: e.name });
      }
    };
    try {
      await walk(dir);
    } catch {
      toast("err", t("toast.readFolderFailed"));
      return;
    }
    const before = loadManifest().length;
    setDocs(upsertMany(collected));
    const added = loadManifest().length - before;
    toast(
      added > 0 ? "ok" : "info",
      added > 0 ? t("toast.addedDocs", { n: added }) : t("toast.noNewMd")
    );
  }, [fs, handleOpenDialog, setDocs, toast]);

  /** @param rawName 已规范化或用户输入；省略则用默认「未命名文档.md」（删光后兜底） */
  const handleNewFile = useCallback(
    async (rawName?: string) => {
      const name = normalizeNewFileName(rawName ?? t("common.untitledDoc"));
      const path = await (async () => {
        if (fs.isDesktop) {
          if (!docRef.current.path.startsWith("/drafts")) {
            const base = docRef.current.path.replace(/[\\/][^\\/]*$/, "");
            return `${base}/${name}`;
          }
          const last = localStorage.getItem("inkflow.lastFolder.v1");
          if (last && last !== "null") return `${last.replace(/[\\/]$/, "")}/${name}`;
          const dir = await fs.openDirDialog();
          if (dir) {
            try {
              localStorage.setItem("inkflow.lastFolder.v1", dir);
            } catch {
              /* 忽略 */
            }
            return `${dir.replace(/[\\/]$/, "")}/${name}`;
          }
          const home = await fs.homeDir?.();
          if (home) return `${home.replace(/[\\/]$/, "")}/${name}`;
          toast("info", t("toast.selectLocation"));
          return null;
        }
        return `/drafts/${name}`;
      })();
      if (!path) return;
      const d: OpenDocument = { path, name, content: "", isDraft: true };
      try {
        await fs.writeFile(path, "");
      } catch {
        /* web 端草稿直接内存 */
      }
      setDocs(upsertManifest({ path: d.path, name: d.name }));
      await openDoc(d);
      setSidebarKey((k) => k + 1);
      setTimeout(() => editorRef.current?.focus(), 100);
    },
    [docRef, editorRef, fs, openDoc, setDocs, setSidebarKey, toast]
  );

  const handleDeleteFile = useCallback(
    async (path: string): Promise<boolean> => {
      const list = removeFromManifest(path);
      setDocs(list);
      clearDocSessions(path);
      if (docRef.current.path === path) {
        const next = list.filter((d) => d.path !== path);
        if (next.length > 0) {
          const f = next[0];
          try {
            const content = await fs.readFile(f.path);
            await openDoc({ path: f.path, name: f.name, content });
          } catch {
            await handleNewFile();
          }
        } else {
          await handleNewFile();
        }
      }
      setSidebarKey((k) => k + 1);
      toast("ok", t("toast.removedFromList"));
      return true;
    },
    [docRef, fs, handleNewFile, openDoc, setDocs, setSidebarKey, toast]
  );

  return {
    openDoc,
    openPath,
    openMany,
    handleOpenWelcome,
    handleHideWelcome,
    handleRecreateWelcome,
    handleOpenDialog,
    handleImportFolder,
    handleNewFile,
    handleDeleteFile,
  };
}
