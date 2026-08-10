import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { EditorHandle } from "../components/Editor";
import type { FsBackend, OpenDocument } from "../lib/fs";
import { saveSettings, type Settings } from "../lib/settings";
import { useI18n } from "../i18n";

type AiShortcuts = {
  phase: { mode: string };
  close: () => void;
  accept: () => void;
  reject: () => void;
};

export type AppShortcutsOpts = {
  ai: AiShortcuts;
  openAiMenu: () => void;
  save: () => void | Promise<void> | Promise<boolean>;
  markdown: string;
  fs: FsBackend;
  showShortcuts: boolean;
  setShowShortcuts: Dispatch<SetStateAction<boolean>>;
  showSettings: boolean;
  setShowSettings: Dispatch<SetStateAction<boolean>>;
  aiSidebarOpen: boolean;
  setAiSidebarOpen: Dispatch<SetStateAction<boolean>>;
  settings: Settings;
  setSettings: Dispatch<SetStateAction<Settings>>;
  handleNewFile: () => void | Promise<void>;
  handleOpenDialog: () => void | Promise<void>;
  /** kept for original effect deps parity (unused in body) */
  handleImportFolder: () => void | Promise<void>;
  toast: (kind: "ok" | "err" | "info", msg: string, action?: string) => void;
  closeOverlays: () => void;
  toggleAiSidebar: () => void;
  toggleSourceMode: () => void;
  editorRef: MutableRefObject<EditorHandle | null>;
  docRef: MutableRefObject<OpenDocument>;
  /** kept for original effect deps parity (unused in body) */
  setViewMode: Dispatch<SetStateAction<"source" | "split" | "preview">>;
};

export function useAppShortcuts(opts: AppShortcutsOpts) {
  const { t } = useI18n();
  const {
    ai,
    openAiMenu,
    save,
    markdown,
    fs,
    showShortcuts,
    setShowShortcuts,
    showSettings,
    setShowSettings,
    aiSidebarOpen,
    setAiSidebarOpen,
    settings,
    setSettings,
    handleNewFile,
    handleOpenDialog,
    handleImportFolder,
    toast,
    closeOverlays,
    toggleAiSidebar,
    toggleSourceMode,
    editorRef,
    docRef,
    setViewMode,
  } = opts;

  /* ---------------- 快捷键 ---------------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc 分级退出（产品决策：模态 Esc 链路，逐层退出不卡死）：
      // 优先级 快捷键浮层 > 设置 > 发布 > AI 对话 > 大纲；stopImmediatePropagation
      // 阻止下层浮层同时收到 Esc（确认弹窗在组件内以 capture 优先处理）
      if (e.key === "Escape") {
        // AI 魔法笔菜单最临时、最不该卡死用户——放 Esc 链最前（产品决策 2026-08-08）
        if (ai.phase.mode !== "idle") {
          ai.close();
          e.stopImmediatePropagation();
          return;
        }
        if (showShortcuts) { setShowShortcuts(false); e.stopImmediatePropagation(); return; }
        if (showSettings) { setShowSettings(false); e.stopImmediatePropagation(); return; }
        if (aiSidebarOpen) { setAiSidebarOpen(false); e.stopImmediatePropagation(); return; }
        if (settings.outlineVisible) {
          setSettings((s) => ({ ...s, outlineVisible: false }));
          e.stopImmediatePropagation();
          return;
        }
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();

      // Ctrl+K 唤起 AI 魔法笔（Inkflow 特色；WYSIWYG 内选中文字/编辑区外均可）
      if (k === "k" && !e.shiftKey) {
        e.preventDefault();
        if (ai.phase.mode !== "idle") return;
        openAiMenu();
        return;
      }
      // Ctrl+S 保存
      if (k === "s" && !e.shiftKey) {
        e.preventDefault();
        void save();
        return;
      }
      // Ctrl+Shift+S 导出到本地（桌面端可选路径；Web 下载）
      if (k === "s" && e.shiftKey) {
        e.preventDefault();
        const md = editorRef.current?.getMarkdown() ?? markdown;
        const name = `${docRef.current.name.replace(/\.md$/i, "") || "untitled"}.md`;
        void (async () => {
          try {
            const ok = await fs.exportFile(name, md);
            if (ok) toast("ok", fs.isDesktop ? t("toast.exportedTo") : t("toast.exported"));
          } catch {
            toast("err", t("toast.exportFailed"));
          }
        })();
        return;
      }
      // Ctrl+N 新建文档
      if (k === "n" && !e.shiftKey) {
        e.preventDefault();
        void handleNewFile();
        return;
      }
      // Ctrl+O 打开文件（显式加入文档集）
      if (k === "o" && !e.shiftKey) {
        e.preventDefault();
        void handleOpenDialog();
        return;
      }
      // Ctrl+B 加粗：WYSIWYG 内让位 Milkdown（Mod-b 原生）；源码 textarea 包 **（2026-08-08 用户反馈）
      if (k === "b" && !e.shiftKey) {
        const t = e.target as HTMLElement;
        const inSource = !!t.closest?.(".editor-source");
        if (!inSource) return; // WYSIWYG 由 Milkdown 处理；编辑区外无操作
        e.preventDefault();
        editorRef.current?.toggleBold();
        return;
      }
      // Ctrl+I 斜体：同理（Milkdown Mod-i / 源码包 *）
      if (k === "i" && !e.shiftKey) {
        const t = e.target as HTMLElement;
        const inSource = !!t.closest?.(".editor-source");
        if (!inSource) return;
        e.preventDefault();
        editorRef.current?.toggleItalic();
        return;
      }
      // Ctrl+Shift+B 侧边栏（Ctrl+B 让位给加粗——平台惯例，产品决策）
      if (k === "b" && e.shiftKey) {
        e.preventDefault();
        setSettings((s) => {
          const next = { ...s, sidebarVisible: !s.sidebarVisible };
          saveSettings(next);
          return next;
        });
        return;
      }
      // Ctrl+Shift+O 大纲
      if (k === "o" && e.shiftKey) {
        e.preventDefault();
        setSettings((s) => {
          const next = { ...s, outlineVisible: !s.outlineVisible };
          saveSettings(next);
          return next;
        });
        return;
      }
      // Ctrl+Shift+K AI 侧栏（多轮对话）
      if (k === "k" && e.shiftKey) {
        e.preventDefault();
        toggleAiSidebar();
        return;
      }
      // Ctrl+' 编辑/源码视图切换
      if (k === "'") {
        e.preventDefault();
        toggleSourceMode();
        return;
      }
      // Ctrl+\ 当前块源码预览（P1-2 挂账方案②）
      if (e.key === "\\" || k === "\\") {
        e.preventDefault();
        editorRef.current?.toggleBlockPeek();
        return;
      }
      // Ctrl+/ 快捷键速查浮层（打开方向先关其他浮层——互斥 P1，第十二轮走查发现叠加）
      if (k === "/") {
        e.preventDefault();
        if (!showShortcuts) closeOverlays();
        setShowShortcuts((v) => !v);
        return;
      }
      // Ctrl+1/2/3 标题（MVP：源码模式才有效；所见即所得由 Milkdown 处理）
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ai.phase.mode, openAiMenu, save, markdown, fs, setViewMode, showShortcuts, showSettings, aiSidebarOpen, settings.outlineVisible, handleNewFile, handleImportFolder, handleOpenDialog, toast, closeOverlays, editorRef, docRef, toggleAiSidebar, toggleSourceMode]);

  // Tab 接受 / Esc 拒绝（提案阶段）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ai.phase.mode === "proposal") {
        if (e.key === "Tab") {
          e.preventDefault();
          ai.accept();
        } else if (e.key === "Escape") {
          e.preventDefault();
          ai.reject();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ai]);
}
