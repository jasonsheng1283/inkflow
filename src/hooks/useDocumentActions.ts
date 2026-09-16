// ============================================================
// Inkflow 文档集操作：打开 / 新建 / 导入 / 移出列表
// ============================================================

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { EditorHandle } from "../components/Editor";
import { clearDocSessions } from "../lib/ai-sessions";
import type { FsBackend, OpenDocument } from "../lib/fs";
import {
  loadManifest,
  removeFromManifest,
  removeByPaths,
  removeByDir,
  loadLastImport,
  clearLastImport,
  saveLastImport,
  upsertManifest,
  upsertMany,
  pushRecentFolder,
  type DocEntry,
} from "../lib/manifest";
import { normalizeNewFileName } from "../lib/new-file";
import { walkCollectMd } from "../lib/vault";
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
  /** fb8-3：可撤销导入数变化时通知 App（n=null 表示无可撤销记录）——File 菜单入口状态同步 */
  onLastImportChanged?: (n: number | null) => void;
  /** fb11-4：新建文件成功后通知 App（临时置顶+高亮） */
  onNewFileCreated?: (path: string) => void;
};

export function useDocumentActions(opts: UseDocumentActionsOpts) {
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
    onLastImportChanged,
    onNewFileCreated,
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
            content: "",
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
    [fs, openDoc, toast]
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

  const handleOpenDialog = useCallback(async () => {
    try {
      const d = await fs.openFileDialog();
      if (d) await openDoc(d);
    } catch (e) {
      toast("err", t("toast.openFailedMsg", { msg: e instanceof Error ? e.message : t("toast.unknownError") }));
    }
  }, [fs, openDoc, toast]);

  /** 按路径导入目录（系统对话框选目录 与 最近目录点选 共用）：walk .md → upsert → 记录最近 */
  const importDirByPath = useCallback(
    async (dir: string): Promise<void> => {
      if (!dir) return;
      try {
        localStorage.setItem("inkflow.lastFolder.v1", dir);
        // fb7 C 方案：最近使用的目录多槽记录（供侧栏「打开文件夹…」内嵌最近列表）
        pushRecentFolder(dir);
      } catch {
        /* 忽略 */
      }
      const collected: { path: string; name: string; mtime?: number }[] = [];
      // 0.10 vault 兼容：walk 换 walkCollectMd——跳点目录（.obsidian/.trash/.git/
      // node_modules/一切隐藏项）不进入、不读取；单目录失败剪枝不中断整树
      try {
        collected.push(...(await walkCollectMd(dir, (p) => fs.listDir(p))));
      } catch {
        toast("err", t("toast.readFolderFailed"));
        return;
      }
      // 高阈值闸：一次性导入 > 200 个先确认（日常导入不打扰）
      if (collected.length > 200) {
        const ok = window.confirm(t("toast.importConfirmMany", { n: collected.length }));
        if (!ok) return;
      }
      const beforeList = loadManifest();
      const before = beforeList.length;
      const beforeSet = new Set(beforeList.map((d) => d.path));
      setDocs(upsertMany(collected));
      const added = loadManifest().length - before;
      if (added > 0) {
        // 记录本次导入路径集合（撤销上次导入用）：仅新加入的
        saveLastImport(collected.filter((c) => !beforeSet.has(c.path)).map((c) => c.path));
        onLastImportChanged?.(loadLastImport()?.paths.length ?? null);
      }
      toast(
        added > 0 ? "ok" : "info",
        added > 0 ? t("toast.addedDocs", { n: added }) : t("toast.noNewMd")
      );
    },
    [fs, setDocs, toast]
  );

  const handleImportFolder = useCallback(async () => {
    if (!fs.isDesktop) {
      await handleOpenDialog();
      return;
    }
    const dir = await fs.openDirDialog();
    if (!dir) return;
    await importDirByPath(dir);
  }, [fs, handleOpenDialog, importDirByPath]);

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
      // fb11-1（P0）：新建文件写盘成功后 isDraft 必须翻 false——
      // 否则 save() 开头 `if (current.isDraft) return` 永久跳过写盘，
      // 内容只留内存，切走再切回 readFile 读到磁盘空文件 = 空文档。
      // 产品决策 裁方案一（写盘成功翻 false），不选 path 前缀判断（会误伤
      // 「已保存但仍在草稿目录」的文件）。
      let wrote = false;
      try {
        wrote = await fs.writeFile(path, "");
      } catch {
        /* web 端草稿直接内存 */
      }
      if (wrote) d.isDraft = false;
      setDocs(upsertManifest({ path: d.path, name: d.name }));
      await openDoc(d);
      setSidebarKey((k) => k + 1);
      setTimeout(() => editorRef.current?.focus(), 100);
      // fb11-4：通知 App 临时置顶+高亮新建文件
      onNewFileCreated?.(d.path);
    },
    [docRef, editorRef, fs, openDoc, onNewFileCreated, setDocs, setSidebarKey, toast]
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
        }
        // 列表已空：不自动新建同名文件（fb6 #2 产品决策 P1 裁决——显式移出≠新建入口，
        // 系统不得替用户决定在原目录新建同名文件塞回列表；空态已有「新建/打开」引导）
        // 重置编辑区回初始空白草稿（内存虚拟 /drafts/untitled.md：不落盘、不进 manifest，
        // 与 App 启动初始态一致）
        const blank: OpenDocument = {
          path: "/drafts/untitled.md",
          name: "untitled.md",
          content: "",
          isDraft: true,
        };
        setDoc(blank);
        docRef.current = blank;
        setMarkdown("");
        setSourceContent("");
        savedRef.current = true;
        setSaved(true);
        setEditorKey((k) => k + 1);
      }
      setSidebarKey((k) => k + 1);
      toast("ok", t("toast.removedFromList"));
      return true;
    },
    [docRef, fs, handleNewFile, openDoc, setDocs, setSidebarKey, toast]
  );

  /** 撤销上次导入：按槽内路径集合整批移出（磁盘保留）。返回移出数量 */
  const handleUndoLastImport = useCallback(async (): Promise<number> => {
    const rec = loadLastImport();
    if (!rec || rec.paths.length === 0) return 0;
    const before = loadManifest();
    const beforePaths = new Set(before.map((d) => d.path));
    // 只移出仍在列表里的
    const present = rec.paths.filter((p) => beforePaths.has(p));
    if (present.length === 0) {
      clearLastImport();
      return 0;
    }
    const list = removeByPaths(present);
    setDocs(list);
    // 当前打开的文档若被移出 → 切到下一个
    if (docRef.current.path && present.includes(docRef.current.path)) {
      const next = list.filter((d) => d.path !== docRef.current.path);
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
    present.forEach((p) => clearDocSessions(p));
    clearLastImport();
    onLastImportChanged?.(null);
    setSidebarKey((k) => k + 1);
    toast("ok", t("toast.undoImportDone", { n: present.length }));
    return present.length;
  }, [docRef, fs, handleNewFile, openDoc, setDocs, setSidebarKey, toast]);

  /** 移出整个目录组（磁盘保留）。返回移出数量 */
  const handleRemoveDir = useCallback(async (dir: string): Promise<number> => {
    const before = loadManifest();
    const dirSet = new Set(before.filter((d) => d.path.startsWith(dir + "/")).map((d) => d.path));
    if (dirSet.size === 0) return 0;
    const list = removeByDir(dir);
    setDocs(list);
    if (docRef.current.path && dirSet.has(docRef.current.path)) {
      const next = list.filter((d) => d.path !== docRef.current.path);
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
    dirSet.forEach((p) => clearDocSessions(p));
    setSidebarKey((k) => k + 1);
    toast("ok", t("toast.dirRemoved", { n: dirSet.size }));
    return dirSet.size;
  }, [docRef, fs, handleNewFile, openDoc, setDocs, setSidebarKey, toast]);

  return {
    openDoc,
    openPath,
    openMany,
    handleOpenDialog,
    handleImportFolder,
    importDirByPath,
    handleNewFile,
    handleDeleteFile,
    handleUndoLastImport,
    handleRemoveDir,
  };
}
