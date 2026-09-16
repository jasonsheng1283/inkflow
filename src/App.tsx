// ============================================================
// Inkflow — AI 时代的 Typora
// 极简所见即所得 + 本地优先 + AI 内生 + 双端 + 一键发布
// ============================================================

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getFs, FsBackend, OpenDocument, ensurePathAccess } from "./lib/fs";
import {
  loadSettings,
  persistApiKey,
  saveSettings,
  Settings,
} from "./lib/settings";
import { applyFontSettings } from "./lib/fonts";
import { InkflowEditor, EditorHandle } from "./components/Editor";
import { Sidebar } from "./components/Sidebar";
import { Outline } from "./components/Outline";
import { EditorTocIndicator } from "./components/EditorTocIndicator";
import {
  AiCommandMenu,
  AiDiffView,
  AiProposalBlock,
  useAiController,
} from "./components/AiWidgets";
import { AiSidebar } from "./components/AiSidebar";
import { ShortcutOverlay } from "./components/ShortcutOverlay";
import { SettingsPanel } from "./components/SettingsPanel";
import { AboutDialog } from "./components/AboutDialog";
import { ToastHost } from "./components/ToastHost";
import { NewFileDialog } from "./components/NewFileDialog";
import { migrateDocSessions, pruneOrphanSessions } from "./lib/ai-sessions";
import { loadManifest, renameManifest, DocEntry, loadLastImport } from "./lib/manifest";
import { resolveWikiTarget, stripTrailingNl } from "./lib/vault";
import { passthroughRebuild } from "./lib/passthrough";
import { useI18n, setLang } from "./i18n";
import { useAppShortcuts } from "./hooks/useAppShortcuts";
import { useDocumentActions } from "./hooks/useDocumentActions";
import { useFileDrop } from "./hooks/useFileDrop";
import { useOpenUrl } from "./hooks/useOpenUrl";
import { WelcomeGuide } from "./components/WelcomeGuide";
import {
  PanelLeft,
  ListTree,
  Sun,
  Moon,
  SunMoon,
  Settings as SettingsIcon,
  FileText,
  BotMessageSquare,
  Download,
  FolderOpen,
  Undo2,
  FilePlus2,
} from "lucide-react";
import { ConfirmDialog } from "./components/ConfirmDialog";

/** 设置档 → 物理档。data-theme 只允许 light/dark；system 用 OS 偏好解析。 */
function resolvePhysicalTheme(theme: Settings["theme"]): "light" | "dark" {
  if (theme === "light" || theme === "dark") return theme;
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)")?.matches) {
    return "dark";
  }
  return "light";
}

export default function App() {
  const fsRef = useRef<FsBackend>(getFs());
  const fs = fsRef.current;

  const [settings, setSettings] = useState<Settings>(() => {
    const s = loadSettings();
    // 首启检测后的语言/字体在第一帧生效（避免英文闪一下；只读公开设置）
    setLang(s.language);
    applyFontSettings(s.bodyFont, s.codeFont, document.documentElement.style);
    document.documentElement.setAttribute("data-theme", resolvePhysicalTheme(s.theme));
    document.documentElement.setAttribute("data-accent", s.accent === "terra" ? "terra" : "");
    // 响应式：<1024px 时侧边栏默认收起（产品决策，2026-08-08）
    if (typeof window !== "undefined" && window.innerWidth < 1024 && s.sidebarVisible) {
      return { ...s, sidebarVisible: false };
    }
    return s;
  });
  // 文档集（manifest）：用户显式添加/新建的文档；主列表按加入顺序稳定，最近打开由 openedAt 独立分组
  const [docs, setDocs] = useState<DocEntry[]>(() => loadManifest());
  // 启动时回收孤儿 AI 会话（文档已不在清单里的 path）
  useEffect(() => {
    const alive = new Set(loadManifest().map((d) => d.path));
    alive.add("/drafts/untitled.md");
    pruneOrphanSessions(alive);
  }, []);
  // 桌面端：为manifest 中已有路径登记授权根，避免重启后无法读写
  useEffect(() => {
    if (!fs.isDesktop) return;
    for (const d of docs) {
      void ensurePathAccess(d.path);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fs.isDesktop]);
  const [doc, setDoc] = useState<OpenDocument>({
    path: "/drafts/untitled.md",
    name: "untitled.md",
    content: "",
    isDraft: true,
  });
  const [markdown, setMarkdown] = useState("");
  // 三态视图（第五轮 产品决策）：source（源码，主）| split（源码+预览并排）| preview（所见即所得+块控点）
  // 0.9.2 反馈3：默认 preview（阅读为主）+ 启动记忆上次视图
  const [viewMode, setViewMode] = useState<"source" | "split" | "preview">(
    settings.lastView ?? "preview"
  );
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  // 视图切换统一入口：Ctrl+' 在edit↔preview 间循环；三态由顶栏 segmented 显性切换
  // 进入源码视图前先同步当前编辑器markdown 到sourceContent（双视图并存，编辑器始终存活）
  const startRename = useCallback(() => {
    setRenameValue(doc.name.replace(/\.md$/, ""));
    setRenaming(true);
  }, [doc.name]);

  const commitRename = useCallback(async () => {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenaming(false);
      return;
    }
    const newName = trimmed.endsWith(".md") ? trimmed : trimmed + ".md";
    if (newName === doc.name) {
      setRenaming(false);
      return;
    }
    setRenaming(false);
    // 重命名：先把当前内容写到旧路径（初始文档可能未落盘，确保草烀�0存在）→ 再重命名 →更新 doc + 最近打开
    const content = editorRef.current?.getMarkdown() ?? markdown;
    await fs.writeFile(doc.path, content);
    const newPath = fs.renameFile ? await fs.renameFile(doc.path, newName) : null;
    if (newPath) {
      const updated = { ...doc, name: newName, path: newPath };
      setDoc(updated);
      docRef.current = updated;
      // 文档集同步新路径（第五轮：manifest）
      setDocs(renameManifest(doc.path, newPath, newName));
      // AI 会话跟随新路径（产品决策：重命名不能让会话断链）
      migrateDocSessions(doc.path, newPath);
      setSidebarKey((k) => k + 1);
      toast("ok", t("toast.renamed", { name: newName }));
    } else {
      toast("err", t("toast.renameFailed"));
    }
  }, [renameValue, doc, fs, markdown]);
  const [sourceContent, setSourceContent] = useState("");
  const [saved, setSaved] = useState(true);

const setView = useCallback((mode: "source" | "split" | "preview") => {
    // 0.9.2 反馈3：记忆上次视图，下次启动恢复
    setSettings((s) => {
      if (s.lastView === mode) return s;
      const next = { ...s, lastView: mode };
      saveSettings(next);
      return next;
    });
    setViewMode((prev) => {
      // preview/split →source：渲染侧内容同步到源码（渲染侧是编辑侧）
      if (mode !== "preview" && prev === "preview") {
        setSourceContent(editorRef.current?.getMarkdown() ?? markdown);
      }
      // source →preview/split：源码内容同步到渲染侧（第十二轮全面走查发现 P0：
      // 源码模式是主编辑侧，切预览时渲染侧还停留在旧 markdown——用户「源码写→预览看」主路径踩坑）
      if (mode !== "source" && prev === "source") {
        setMarkdown(sourceContent);
        editorRef.current?.setMarkdown(sourceContent);
      }
      return mode;
    });
  }, [markdown, sourceContent]);
  const toggleSourceMode = useCallback(() => {
    setViewMode((prev) => {
      if (prev === "preview") setSourceContent(editorRef.current?.getMarkdown() ?? markdown);
      else {
        // source →preview 同setView 的同步分支
        setMarkdown(sourceContent);
        editorRef.current?.setMarkdown(sourceContent);
      }
      return prev === "preview" ? "source" : "preview";
    });
  }, [markdown, sourceContent]);

  // 重命名当前文档（顶栏标题点击编辑，回车失焦保存）
  
  const [saveFlash, setSaveFlash] = useState<"ok" | "err" | null>(null);
  // fb11-2：保存反馈改状态栏常显——最近一次保存时间；手动 Cmd+S 闪亮回落
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  // fb11-4：新建中的文件临时置顶+高亮（保存成功或点选其他后回落）
  const [newDocPath, setNewDocPath] = useState<string | null>(null);
  const [headings, setHeadings] = useState<{ text: string; level: number }[]>([]);
  const [hasSelection, setHasSelection] = useState(false);
  const [selectedText, setSelectedText] = useState("");
  const { t } = useI18n();
  const [showSettings, setShowSettings] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  /** fb8-3：自绘 File 菜单（Web 端；桌面用原生菜单）——「打开/撤销上次导入」 */
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [aiSidebarOpen, setAiSidebarOpen] = useState(false);
  const [showNewFile, setShowNewFile] = useState(false);
  /** fb8-3：撤销上次导入确认（存 N 数量）——从 Sidebar 迁到 App 层（File 菜单入口共用） */
  const [confirmUndoImport, setConfirmUndoImport] = useState<number | null>(null);
  /** fb8-3：是否有可撤销的上次导入（File 菜单入口显隐/可用） */
  const [lastImportN, setLastImportN] = useState<number | null>(() => {
    const rec = loadLastImport();
    return rec && rec.paths.length > 0 ? rec.paths.length : null;
  });

  // 面板优先级（产品决策 2026-08-08）：编辑区 > AI 侧栏 > 大纲 > 侧边栏
  // 编辑区宽度是硬约束；打开 AI 侧栏（深度编辑态）时收起大纲（导航，用完即走）
  const [toasts, setToasts] = useState<{ id: number; kind: "ok" | "err" | "info"; msg: string; action?: string }[]>([]);
  const [cursorContext, setCursorContext] = useState("");

  const editorRef = useRef<EditorHandle | null>(null);
  const savedRef = useRef(true);
  const docRef = useRef(doc);
  docRef.current = doc;

  const ai = useAiController(settings.ai);

  /* ---------------- 浮层互斥（产品决策 P1 2026-08-08）----------------
   * 全局单一「当前浮层」：任何新浮层打开先关旧的。
   * 覆盖 AI 魔法笔菜单提案/diff（ai.phase） 设置 + 发布 + 快捷键+ AI 对话。
   * 侧边栏/大纲是工作面板（z-100）不参与互斥，可与 AI 对话并存。*/
  const closeOverlays = useCallback(() => {
    ai.close();
    setShowSettings(false);
    setShowShortcuts(false);
    setShowAbout(false);
    setAiSidebarOpen(false);
    setShowNewFile(false);
  }, [ai]);

  const requestNewFile = useCallback(() => {
    closeOverlays();
    setShowNewFile(true);
  }, [closeOverlays]);

  // 面板优先级（产品决策 2026-08-08）：编辑区 > AI 侧栏 > 大纲 > 侧边栏
  // 打开 AI 侧栏（深度编辑态）时收起大纲；打开方向先关其他浮层（互斥P1）
  const toggleAiSidebar = useCallback(() => {
    if (!aiSidebarOpen) {
      ai.close();
      setShowSettings(false);
      setShowShortcuts(false);
    }
    setAiSidebarOpen(!aiSidebarOpen);
    setSettings((s) => {
      if (!s.outlineVisible) return s;
      const next = { ...s, outlineVisible: false };
      saveSettings(next);
      return next;
    });
  }, [aiSidebarOpen, ai]);

  /* ---------------- 主题 ---------------- */
  useEffect(() => {
    const applyPhysicalTheme = () => {
      const physical = resolvePhysicalTheme(settings.theme);
      document.documentElement.setAttribute("data-theme", physical);
      document.documentElement.setAttribute("data-accent", settings.accent === "terra" ? "terra" : "");
    };
    applyPhysicalTheme();
    document.documentElement.style.fontSize = `${settings.fontSize}px`;
    applyFontSettings(settings.bodyFont, settings.codeFont, document.documentElement.style);
    setLang(settings.language);

    if (settings.theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", applyPhysicalTheme);
    return () => mq.removeEventListener("change", applyPhysicalTheme);
  }, [settings.theme, settings.accent, settings.fontSize, settings.bodyFont, settings.codeFont, settings.language]);

  /* ---------------- Toast ---------------- */
  const toast = useCallback((kind: "ok" | "err" | "info", msg: string, action?: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, msg, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 8000);
  }, []);

  const closeToast = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const [editorKey, setEditorKey] = useState(0);
  const [sidebarKey, setSidebarKey] = useState(0);

  /* ---- 欢迎引导（fb10 产品决策 裁决：独立 overlay，不挂文档/不进文件列表） ----
   * 显示 = !welcomeHidden（首启默认 false）&& !guideDismissed（会话级让路）
   * 「开始使用」→ welcomeHidden=true 持久关闭；打开/新建/编辑任何文档 → 会话级消失 */
  const [guideDismissed, setGuideDismissed] = useState(false);
  const guideInitRef = useRef<{ path: string; md: string; sc: string; key: number } | null>(null);
  useEffect(() => {
    const cur = { path: doc.path, md: markdown, sc: sourceContent, key: editorKey };
    if (!guideInitRef.current) {
      guideInitRef.current = cur;
      return;
    }
    const init = guideInitRef.current;
    if (cur.path !== init.path || cur.md !== init.md || cur.sc !== init.sc || cur.key !== init.key) {
      setGuideDismissed(true);
    }
  }, [doc.path, markdown, sourceContent, editorKey]);

  const handleStartGuide = useCallback(() => {
    // 「开始使用」：持久关闭（此后任何冷启动不再自动显示；设置里可重新查看）
    setSettings((s) => {
      const next = { ...s, welcomeHidden: true };
      saveSettings(next);
      return next;
    });
    setGuideDismissed(true);
  }, [setSettings]);

  const handleReviewGuide = useCallback(() => {
    // 设置面板「重新查看欢迎引导」：恢复首启态并立即显示
    setSettings((s) => {
      const next = { ...s, welcomeHidden: false };
      saveSettings(next);
      return next;
    });
    setGuideDismissed(false);
  }, [setSettings]);

  /* fb14（真机反馈）：提案块是「当前文档+当前视图」的上下文物——
     切文档（openDoc 必 bump editorKey）或切视图模式时自动收掉，
     避免提案钉在屏幕上跟着新文档走（AI 侧栏重开时由用户重新发起）。 */
  const aiPhaseRef = useRef(ai.phase);
  aiPhaseRef.current = ai.phase;
  useEffect(() => {
    if (aiPhaseRef.current.mode !== "idle") {
      ai.close();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorKey, viewMode]);

  /* ---------------- 保存 ---------------- */
  /* fb15-2：保存三态指示器——saving 态覆盖自动保存与手动保存 */
  const [saving, setSaving] = useState(false);
  const save = useCallback(async (opts?: { silent?: boolean }) => {
    const current = docRef.current;
    // 虚拟草稿（/drafts/ 前缀，welcome/untitled）不落盘：内容仅内存，保存无意义（fb6 #2 收口）
    if (current.isDraft) {
      savedRef.current = true;
      setSaved(true);
      return true;
    }
    // 源码为主模式：最后在源码 textarea 编辑则保存源码内容，否则取milkdown 内容（第五轮 产品决策）
    let content = lastEditedRef.current === "source" ? sourceContent : (editorRef.current?.getMarkdown() ?? markdown);
    // 0.10 vault 往返守门（任务卡 5.1 硬验收 + 产品决策 终审块级透传）：
    // ①「仅尾换行差」= 未编辑 → 写回原文（字节级保真）
    // ② 真编辑 → 块级透传：没碰过的块写回原文字节，只让编辑过的块走序列化
    //    （防 remark normalize 反手改写 _emphasis_/行尾双空格等用户没碰的内容）
    if (lastEditedRef.current !== "source") {
      const original = docRef.current.content ?? "";
      if (original && stripTrailingNl(content) !== stripTrailingNl(original)) {
        // 真编辑 → 块级透传重建（未碰块字节保真）
        content = passthroughRebuild(original, content);
      } else if (original) {
        // 未编辑（含 remark 补尾换行差）→ 写回原文
        content = original;
      }
    }
    setMarkdown(content);
    setSaving(true);
    const ok = await fs.writeFile(current.path, content);
    setSaving(false);
    if (ok) {
      // 更新守门基准：本次写入内容成为新的「磁盘原文」（连续保存不再与陈旧原文比对）
      const updated = { ...current, content };
      docRef.current = updated;
      setDoc(updated);
    }
    savedRef.current = ok;
    setSaved(ok);
    setSaveFlash(ok ? "ok" : "err");
    if (ok) {
      setLastSavedAt(Date.now());
      // fb11-4：保存成功 → 新建置顶高亮回落（名称排序位）
      setNewDocPath((cur) => (cur === current.path ? null : cur));
    }
    setTimeout(() => setSaveFlash(null), 1600);
    // fb11-2：保存成功不再弹右上角 toast（干扰），改状态栏常显「已保存 HH:MM:SS」+ 手动闪亮
    if (!ok) {
      if (opts?.silent) toast("err", t("toast.autoSaveFailed"), "retry");
      else toast("err", t("toast.saveFailedRetry"), "retry");
    }
    return ok;
  }, [fs, markdown, sourceContent, toast]);

  // 自动保存：未保存变更后 1.5s debounce（虚拟草稿不自动落盘）
  // fb11-2：Web 端同批补齐（原仅桌面端）——Web 端 writeFile 落 localStorage drafts
  useEffect(() => {
    if (doc.isDraft) return;
    if (saved) return;
    const timer = window.setTimeout(() => {
      void save({ silent: true });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [fs.isDesktop, doc.isDraft, doc.path, saved, markdown, sourceContent, save]);

  const {
    openPath,
    openMany,
    handleOpenDialog,
    handleImportFolder,
    importDirByPath,
    handleNewFile,
    handleDeleteFile,
    handleUndoLastImport,
    handleRemoveDir,
  } = useDocumentActions({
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
    onLastImportChanged: (n) => setLastImportN(n),
    onNewFileCreated: setNewDocPath,
  });

  const { dragging: fileDragging } = useFileDrop({
    fs,
    toast,
    openMany,
  });

  /** fb8-3：File 菜单「撤销上次导入…」→ 弹确认（有可撤销记录时） */
  const handleRequestUndoImport = useCallback(() => {
    const rec = loadLastImport();
    if (!rec || rec.paths.length === 0) {
      toast("info", t("sidebar.noUndoImport"));
      return;
    }
    setConfirmUndoImport(rec.paths.length);
  }, [toast, t]);

  // 文件关联打开（双击 .md / 打开方式 → Inkflow）
  useOpenUrl({
    fs,
    toast,
    openMany,
  });

  /* ---------------- macOS 原生菜单事件（0.9.2 反馈1：菜单无响应修复） ----------------
   * Rust 侧 RunEvent::MenuEvent → emit "menu-event"（payload=menu_id），
   * 前端统一收口分发：about/settings/ai_key/new_file/open_file/save_file */
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    void import("@tauri-apps/api/event").then(({ listen }) => {
      if (cancelled) return;
      void listen<string>("menu-event", (e) => {
        const id = e.payload;
        switch (id) {
          case "about":
            closeOverlays();
            setShowAbout(true);
            break;
          case "settings":
            closeOverlays();
            setShowSettings(true);
            break;
          case "ai_key":
            closeOverlays();
            setShowSettings(true); // AI Key 在设置面板内（apiKey 区）
            break;
          case "new_file":
            requestNewFile();
            break;
          case "open_file":
            handleOpenDialog();
            break;
          case "save_file":
            void save();
            break;
          case "undo_import":
            // fb8-3：File 菜单「撤销上次导入…」（无快捷键）→ 弹确认
            handleRequestUndoImport();
            break;
          default:
            break;
        }
      }).then((u) => {
        // 组件已卸载 → 立即取消监听；否则保存 unlisten 供 cleanup
        if (cancelled) u();
        else unlisten = u;
      });
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 导出下拉/自绘 File 菜单：点击外部/Esc 关闭
  useEffect(() => {
    if (!exportMenuOpen && !fileMenuOpen) return;
    const close = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest(".export-wrap")) {
        setExportMenuOpen(false);
        setFileMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExportMenuOpen(false);
        setFileMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [exportMenuOpen, fileMenuOpen]);

  /* ---------------- 编辑器ready ---------------- */
  const handleEditorReady = useCallback((handle: EditorHandle) => {
    editorRef.current = handle;
    setHeadings(handle.getHeadings());
  }, []);

  // 记录最后编辑侧（源码 textarea / 所见即所得），保存时取正确内容源（第五轮：源码为主模式）
  const lastEditedRef = useRef<"source" | "preview">("preview");
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;

  const handleMarkdownChange = useCallback((md: string) => {
    const fromSource = lastEditedRef.current === "source"; // 先记录再覆盖（guard 顺序）
    lastEditedRef.current = "preview";
    setMarkdown(md);
    // 分屏双向同步：渲染侧编辑 →源码栏同步（2026-08-09 产品决策 B 简化版配套）
    // guard：source 写回触发的markdownUpdated 反馈不再写回 sourceContent（防 textarea 光标跳动）
    if (viewModeRef.current === "split" && !fromSource) setSourceContent(md);
    savedRef.current = false;
    setSaved(false);
    const h = editorRef.current?.getHeadings();
    if (h) setHeadings(h);
  }, []);

  const handleSourceChange = useCallback((text: string) => {
    lastEditedRef.current = "source";
    setSourceContent(text);
    // 分屏双向同步：源码栏编辑 →渲染侧实时更新（2026-08-09 产品决策 B 简化版配套）
    if (viewModeRef.current === "split") {
      setMarkdown(text);
      editorRef.current?.setMarkdown(text);
    }
    savedRef.current = false;
    setSaved(false);
  }, []);

  const handleSelectionChange = useCallback((has: boolean, text: string) => {
    setHasSelection(has);
    setSelectedText(text);
    if (editorRef.current) setCursorContext(editorRef.current.getCursorContext());
  }, []);

  /* ---------------- 0.10 vault：[[ ]] 点击跳转 ---------------- */
  // 解析目标 → 已索引文档（basename 不区分大小写、多命中取最短路径）→ 打开；
  // 未命中 → toast 提示，绝不创建文件（磁盘零改动红线）
  const handleWikiClick = useCallback(
    (payload: { target: string }) => {
      const resolved = resolveWikiTarget(payload.target, docs);
      if (resolved) {
        void openPath(resolved);
      } else {
        toast("info", t("toast.wikiTargetNotFound", { target: payload.target }));
      }
    },
    [docs, openPath, toast, t]
  );

  /* ---------------- AI 触发 ---------------- */
  // AI 菜单触发点锚定（第十二轮）：WYSIWYG 选区 →选区 rect；源码 textarea 聚焦 →光标行估算
  const getAiAnchorRect = (): { x: number; y: number } | null => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
      const r = sel.getRangeAt(0).getBoundingClientRect();
      if (r.width > 0 || r.height > 0) return { x: r.left, y: r.bottom };
    }
    const ta = document.querySelector(".editor-source") as HTMLTextAreaElement | null;
    if (ta && document.activeElement === ta) {
      const tr = ta.getBoundingClientRect();
      const before = ta.value.slice(0, ta.selectionStart).split("\n").length;
      const lh = parseFloat(getComputedStyle(ta).lineHeight) || 24.5;
      const padTop = parseFloat(getComputedStyle(ta).paddingTop) || 0;
      const y = tr.top + padTop + (before - 1) * lh - ta.scrollTop + lh;
      return { x: tr.left + 16, y };
    }
    return null;
  };

  const openAiMenu = useCallback(() => {
    closeOverlays(); // 浮层互斥：开 AI 菜单先关设置/发布/快捷键AI 对话
    const sel = editorRef.current?.getSelectionText() ?? "";
    setHasSelection(sel.trim().length > 0);
    setSelectedText(sel);
    if (editorRef.current) setCursorContext(editorRef.current.getCursorContext());
    // 菜单位置锚定触发点（第十二轮 产品决策：触发点在哪浮层就在哪，同手柄「越界翻转」，
    // 选区贴底时向上翻，一次做对防 R3 还债）
    const MENU_W = 320;
    const MENU_H = 420; // 一AiCommandMenu 内部最大高度一致
    const anchor = getAiAnchorRect();
    if (anchor) {
      let x = anchor.x;
      let y = anchor.y + 8; // 默认出现在触发点下方
      // 越界翻转：贴底→翻到上方；贴右→左移（与手柄越界翻转同一原则）
      if (y + MENU_H > window.innerHeight - 12) y = Math.max(8, anchor.y - MENU_H - 8);
      if (x + MENU_W > window.innerWidth - 12) x = Math.max(8, window.innerWidth - MENU_W - 12);
      ai.openMenu({ x, y });
      return;
    }
    // 无选区/无光标锚点（异常兜底）：编辑区中部偏上
    const rect = document.querySelector(".editor-zone")?.getBoundingClientRect();
    ai.openMenu({
      x: rect ? rect.left + rect.width / 2 - 160 : window.innerWidth / 2 - 160,
      y: rect ? rect.top + 90 : 120,
    });
  }, [ai, closeOverlays]);

  const executeAi = useCallback(
    (commandId: string, customPrompt?: string) => {
      ai.execute(commandId, customPrompt, {
        selection: selectedText,
        cursorContext,
        replaceSelection: (text) => editorRef.current?.replaceSelection(text),
        insertAtCursor: (text) => editorRef.current?.insertAtCursor(text),
      });
    },
    [ai, selectedText, cursorContext]
  );

    /* ---------------- 快捷键 ---------------- */
  useAppShortcuts({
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
    handleNewFile: requestNewFile,
    handleOpenDialog,
    handleImportFolder,
    toast,
    closeOverlays,
    toggleAiSidebar,
    toggleSourceMode,
    editorRef,
    docRef,
    setViewMode,
  });

  // 视图变化时更新内容（从源码视图切回编辑视图：把源码内容写回编辑器（
  useEffect(() => {
    if (viewMode === "preview") {
      if (sourceContent !== markdown) {
        setMarkdown(sourceContent);
        savedRef.current = false;
        setSaved(false);
        editorRef.current?.setMarkdown(sourceContent);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode]);

  const wordCount = useMemo(() => {
    const md = viewMode === "preview" ? markdown : sourceContent;
    return md.replace(/[#>*`\-\s]/g, "").length;
  }, [markdown, sourceContent, viewMode]);

  /* ================= 渲染 ================= */
  const docTitle = doc.name.replace(/\.md$/, "") || t("common.untitled");


  
  return (
    <div className="app-shell">
      {fileDragging && (
        <div className="file-drop-overlay" aria-live="polite">
          <div className="file-drop-card">
            <FileText size={28} strokeWidth={1.5} />
            <div className="file-drop-title">{t("editor.dropTitle")}</div>
            <div className="file-drop-sub">{t("editor.dropSub")}</div>
          </div>
        </div>
      )}
            <div className="app-main">
        {/* 顶部迷你工具栏（极简：只有必要图标） */}
        <div className="topbar">
          <div className="topbar-left">
            {/* fb8-3：Web 端自绘 File 菜单（镜像桌面原生 File 菜单；撤销上次导入仅在可撤销时出现） */}
            {!fs.isDesktop && (
              <div className="export-wrap" style={{ position: "relative" }}>
                <button
                  className={`file-menu-trigger ${fileMenuOpen ? "active" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setFileMenuOpen((v) => !v);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={fileMenuOpen}
                >
                  {t("toolbar.file")}
                </button>
                {fileMenuOpen && (
                  <div className="export-menu file-menu" role="menu" style={{ position: "absolute", left: 0, top: "calc(100% + 6px)" }}>
                    <button
                      type="button"
                      className="export-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setFileMenuOpen(false);
                        requestNewFile();
                      }}
                    >
                      <FilePlus2 size={13} /> {t("sidebar.newDoc")}
                    </button>
                    <button
                      type="button"
                      className="export-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setFileMenuOpen(false);
                        handleOpenDialog();
                      }}
                    >
                      <FolderOpen size={13} /> {t("sidebar.openFileEllipsis")}
                    </button>
                    {lastImportN !== null && (
                      <>
                        <div className="export-menu-sep" />
                        <button
                          type="button"
                          className="export-menu-item"
                          role="menuitem"
                          onClick={() => {
                            setFileMenuOpen(false);
                            handleRequestUndoImport();
                          }}
                        >
                          <Undo2 size={13} /> {t("sidebar.undoImportAction", { n: lastImportN })}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
            <button
              className={`icon-btn ${settings.sidebarVisible ? "active" : ""}`}
              onClick={() =>
                setSettings((s) => {
                  const next = { ...s, sidebarVisible: !s.sidebarVisible };
                  saveSettings(next);
                  return next;
                })
              }
              title={t("toolbar.sidebar")}
            >
              <PanelLeft size={16} />
            </button>
            <button
              className={`icon-btn ${settings.outlineVisible ? "active" : ""}`}
              onClick={() =>
                setSettings((s) => {
                  const next = { ...s, outlineVisible: !s.outlineVisible };
                  saveSettings(next);
                  return next;
                })
              }
              title={t("toolbar.outline")}
            >
              <ListTree size={16} />
            </button>
            <span
              className={`topbar-title${renaming ? " renaming" : ""}`}
              title={t("sidebar.rename")}
            >
              <FileText size={14} />
              {renaming ? (
                <input
                  className="rename-input"
                  value={renameValue}
                  autoFocus
                  onChange={(e) => setRenameValue(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename();
                    if (e.key === "Escape") setRenaming(false);
                  }}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <span className="rename-trigger" onClick={startRename}>
                  {docTitle}
                </span>
              )}
              {!saved && <span className="dirty-dot" title={t("common.unsaved")} />}
            </span>
          </div>
          <div className="topbar-right">
            {/* 三态视图切换：预览 | 分屏 | 源码（0.9.2 反馈3：预览默认+入口第一） */}
            <div className="view-switch" role="group" aria-label={t("toolbar.viewSwitch")}>
              <button
                className={`view-switch-btn ${viewMode === "preview" ? "active" : ""}`}
                onClick={() => setView("preview")}
                title={t("toolbar.preview")}
              >
                {t("toolbar.preview")}
              </button>
              <button
                className={`view-switch-btn ${viewMode === "split" ? "active" : ""}`}
                onClick={() => setView("split")}
                title={t("toolbar.split")}
              >
                {t("toolbar.split")}
              </button>
              <button
                className={`view-switch-btn ${viewMode === "source" ? "active" : ""}`}
                onClick={() => setView("source")}
                title={t("toolbar.source")}
              >
                {t("toolbar.source")}
              </button>
            </div>
            <span className="topbar-divider" />
            {/* 导出：Markdown / HTML（0.9.2 反馈4：支持 html 导出，服务文件发送） */}
            <div className="export-wrap" style={{ position: "relative" }}>
              <button
                className={`icon-btn ${exportMenuOpen ? "active" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setExportMenuOpen((v) => !v);
                }}
                title={t("toolbar.exportTo")}
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
              >
                <Download size={16} />
              </button>
              {exportMenuOpen && (
                <div className="export-menu" role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 6px)" }}>
                  <button
                    type="button"
                    className="export-menu-item"
                    role="menuitem"
                    onClick={async () => {
                      setExportMenuOpen(false);
                      const md = editorRef.current?.getMarkdown() ?? markdown;
                      try {
                        const ok = await fs.exportFile(`${docTitle}.md`, md, "md");
                        if (ok) toast("ok", fs.isDesktop ? t("toast.exportedTo") : t("toast.exported"));
                      } catch {
                        toast("err", t("toast.exportFailed"));
                      }
                    }}
                  >
                    <FileText size={13} /> Markdown (.md)
                  </button>
                  <button
                    type="button"
                    className="export-menu-item"
                    role="menuitem"
                    onClick={async () => {
                      setExportMenuOpen(false);
                      try {
                        const body = editorRef.current?.getDocHtml() ?? "";
                        const html = body
                          ? `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${docTitle}</title><style>body{max-width:820px;margin:40px auto;padding:0 20px;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Segoe UI",sans-serif;line-height:1.75;color:#1f2328}pre{background:#f6f8fa;padding:14px;border-radius:8px;overflow-x:auto}code{background:#f6f8fa;padding:2px 5px;border-radius:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.9em}pre code{background:none;padding:0}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d0d7de;padding:6px 12px}th{background:#f6f8fa}blockquote{border-left:4px solid #d0d7de;margin:0;padding-left:16px;color:#57606a}img{max-width:100%}</style></head><body>${body}</body></html>`
                          : "";
                        const ok = await fs.exportFile(`${docTitle}.html`, html, "html");
                        if (ok) toast("ok", fs.isDesktop ? t("toast.exportedTo") : t("toast.exported"));
                      } catch {
                        toast("err", t("toast.exportFailed"));
                      }
                    }}
                  >
                    <FileText size={13} /> HTML (.html)
                  </button>
                </div>
              )}
            </div>
                        <span className="topbar-divider" />
            {/* 创作区 */}
            <button className="icon-btn" onClick={openAiMenu} title={t("toolbar.aiPen")}>
              ✨
            </button>
            <button
              className={`icon-btn ${aiSidebarOpen ? "active" : ""}`}
              onClick={toggleAiSidebar}
              title={t("toolbar.aiChat")}
            >
              <BotMessageSquare size={16} />
            </button>
            <span className="topbar-divider" />
            {/* 偏好区：主题纯点击轮转（0.9.2 反馈5 修正：跟随系统→浅色→深色循环，无菜单）
                图标 = 当前档位（浅=太阳/深=月亮/跟随=SunMoon 半日半月），点击瞬间切换即反馈 */}
            <button
              className="icon-btn"
              onClick={() =>
                setSettings((s) => {
                  const order = ["system", "light", "dark"] as const;
                  const idx = order.indexOf(s.theme as (typeof order)[number]);
                  const next: Settings = { ...s, theme: order[(idx + 1) % order.length] };
                  saveSettings(next);
                  return next;
                })
              }
              title={t("toolbar.theme")}
            >
              {settings.theme === "system" ? (
                <SunMoon size={16} />
              ) : settings.theme === "dark" ? (
                <Moon size={16} />
              ) : (
                <Sun size={16} />
              )}
            </button>
            <button
              className="icon-btn"
              onClick={() => { closeOverlays(); setShowSettings(true); }}
              title={t("common.settings")}
            >
              <SettingsIcon size={16} />
            </button>

          </div>
        </div>

        {/* 主体 */}
        <div className="app-body">
          {settings.sidebarVisible && (
            <Sidebar
              key={sidebarKey}
              fs={fs}
              currentPath={doc.path}
              docs={docs}
              onOpenPath={(p) => {
                // fb11-4：点选其他文件 → 新建置顶高亮回落
                setNewDocPath((cur) => (cur && cur !== p ? null : cur));
                openPath(p);
              }}
              onCreateFile={requestNewFile}
              onOpenFile={handleOpenDialog}
              onImportFolder={handleImportFolder}
              onImportDirByPath={importDirByPath}
              onDeleteFile={handleDeleteFile}
              onRemoveDir={handleRemoveDir}
              onFileRenamed={(oldPath, newPath, newName) => {
                // 列表内重命名：同步当前文档+ manifest
                if (docRef.current.path === oldPath) {
                  const d = { ...docRef.current, path: newPath, name: newName };
                  docRef.current = d;
                  setDoc(d);
                }
                setDocs(renameManifest(oldPath, newPath, newName));
              }}
              pinnedPath={newDocPath}
            />
          )}

          <main className={`editor-zone view-${viewMode}`}>
            <div className="editor-scroll">
              <div className="editor-inner">
                <InkflowEditor
                  key={editorKey}
                  initialMarkdown={markdown}
                  fontSize={settings.fontSize}
                  onMarkdownChange={handleMarkdownChange}
                  onReady={handleEditorReady}
                  onSelectionChange={handleSelectionChange}
                  viewMode={viewMode}
                  sourceContent={sourceContent}
                  onSourceChange={handleSourceChange}
                  onWikiClick={handleWikiClick}
                />
              </div>
            </div>

            {/* 0.9.2 反馈1：编辑区左缘常驻目录指示条（preview 模式） */}
            {viewMode === "preview" && (
              <EditorTocIndicator
                headings={headings}
                onJump={(index) => editorRef.current?.jumpToHeading(index)}
              />
            )}

            {/* 划词操作条：选中文字时出现在编辑区底部*/}
            {hasSelection && ai.phase.mode === "idle" && (
              <div className="selection-hint">
                <span>{t("editor.selectedChars", { n: selectedText.length })}</span>
                <button className="btn btn-primary btn-sm" onClick={openAiMenu}>
                  {t("ai.penShortLabel")}
                </button>
              </div>
            )}
          </main>

          {settings.outlineVisible && (
            <Outline
              headings={headings}
              onJump={(index) => {
                // 滚动定位到对应标题（大纲跳转）
                editorRef.current?.jumpToHeading(index);
              }}
            />
          )}

          {aiSidebarOpen && (
            <AiSidebar
              aiConfig={settings.ai}
              docPath={doc.path}
              docName={doc.name}
              selectionText={selectedText}
              fullDoc={viewMode === "preview" ? markdown : sourceContent}
              siblingDocs={docs
                .filter((d) => d.path !== doc.path)
                .map((d) => ({ path: d.path, name: d.name }))}
              loadDocContent={async (path) => {
                if (path === doc.path) {
                  return viewMode === "preview" ? markdown : sourceContent;
                }
                try {
                  return await fs.readFile(path);
                } catch {
                  return "";
                }
              }}
              onClose={() => setAiSidebarOpen(false)}
              onInsert={(text) => {
                // 插入到光标处 →以提案块形式进入编辑器（规格书§3.2：禁止直接写正文）
                ai.showProposal(text, selectedText || markdown, t("ai.insertLabel"), {
                  insertAtCursor: (t) => editorRef.current?.insertAtCursor(t),
                });
                setAiSidebarOpen(false);
              }}
              onReplaceDoc={(text) => {
                setMarkdown(text);
                setSourceContent(text);
                editorRef.current?.setMarkdown(text);
                savedRef.current = false;
                setSaved(false);
                toast("ok", t("toast.writeBackFull"));
              }}
            />
          )}
        </div>

        {/* 状态栏 —— fb15-1/2：保存状态收口右下角单一三态指示器（未保存●/保存中◌/已保存✓+时间），左下角只留字数 */}
        <div className="statusbar">
          <div className="status-left">
            {settings.showWordCount && (
              <span className="status-item">
                <span className="status-dot accent" />
                {t("editor.wordCountLabel", { n: wordCount })}
              </span>
            )}
            {saveFlash === "err" && (
              <span className="status-item">
                <span className="status-dot error" />
                {t("toast.saveFailed")}
              </span>
            )}
          </div>
          <div className="status-right">
            <span className="status-item">{fs.isDesktop ? t("statusbar.desktop") : t("statusbar.web")}</span>
            {fs.isDesktop ? (
              <span
                className={`status-item save-state ${
                  saveFlash === "err" ? "is-error" : saving ? "is-saving" : saved ? (saveFlash === "ok" ? "is-saved-flash" : "is-saved") : "is-unsaved"
                }`}
                title={
                  saveFlash === "err"
                    ? t("toast.saveFailed")
                    : saving
                      ? t("statusbar.saving")
                      : saved
                        ? lastSavedAt !== null
                          ? t("statusbar.autoSavedAt", { time: new Date(lastSavedAt).toLocaleTimeString([], { hour12: false }) })
                          : t("statusbar.saved")
                        : t("statusbar.unsaved")
                }
              >
                {saveFlash === "err" ? (
                  <>
                    <span className="status-dot error" />
                    {t("toast.saveFailed")}
                  </>
                ) : saving ? (
                  <>
                    <span className="save-spinner" aria-hidden="true" />
                    {t("statusbar.saving")}
                  </>
                ) : saved ? (
                  <>
                    <span className="status-dot success" />
                    {saveFlash === "ok" && lastSavedAt !== null
                      ? t("statusbar.autoSavedAt", { time: new Date(lastSavedAt).toLocaleTimeString([], { hour12: false }) })
                      : t("statusbar.saved")}
                  </>
                ) : (
                  <>
                    <span className="status-dot unsaved" />
                    {t("statusbar.unsaved")}
                  </>
                )}
              </span>
            ) : (
              <span className="status-item">{t("statusbar.localOnly")}</span>
            )}
          </div>
        </div>
      </div>

      {/* AI 浮层 */}
      {ai.phase.mode === "menu" && (
        <AiCommandMenu
          position={ai.phase.position}
          hasSelection={hasSelection}
          onExecute={(cmdId, custom) => executeAi(cmdId, custom)}
          onClose={ai.close}
        />
      )}

      {ai.phase.mode === "proposal" && (
        <div className="ai-proposal-layer">
          <AiProposalBlock
            proposal={ai.phase.proposal}
            onAccept={ai.accept}
            onReject={ai.reject}
            onCompare={ai.compare}
            onInterrupt={ai.interrupt}
            onRetry={ai.retry}
          />
        </div>
      )}

      {ai.phase.mode === "diff" && (
        <AiDiffView
          original={ai.phase.original}
          revised={ai.phase.revised}
          onAccept={ai.accept}
          onReject={ai.reject}
          onClose={() => ai.close()}
        />
      )}

      {/* 新建命名 */}
      <NewFileDialog
        open={showNewFile}
        onCancel={() => setShowNewFile(false)}
        onConfirm={async (fileName) => {
          await handleNewFile(fileName);
          setShowNewFile(false);
        }}
      />

      {/* 快捷键速查浮层 */}
      {showShortcuts && <ShortcutOverlay onClose={() => setShowShortcuts(false)} />}

      {/* 设置面板 */}
      {showSettings && (
        <SettingsPanel
          settings={settings}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onReviewGuide={handleReviewGuide}
          onApplyFonts={(bodyFont, codeFont) => {
            setSettings((s) => {
              if (s.bodyFont === bodyFont && s.codeFont === codeFont) return s;
              const next = { ...s, bodyFont, codeFont };
              saveSettings(next);
              return next;
            });
          }}
          onSave={(next, opts) => {
            setSettings(next);
            saveSettings(next);
            if (opts?.persistSecret) void persistApiKey(next.ai.apiKey ?? "");
            setShowSettings(false);
            toast("ok", t("settings.saved"));
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* 关于弹窗（0.9.2 反馈B：菜单 About → Typora 式弹窗） */}
      {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}

      {/* fb8-3：撤销上次导入确认（File 菜单入口；从侧栏迁至 App 层统一） */}
      <ConfirmDialog
        open={confirmUndoImport !== null}
        title={t("sidebar.undoImportTitle")}
        message={
          <>
            {t("sidebar.confirmUndoImport", { n: confirmUndoImport ?? 0 })}
            <br />
            {t("sidebar.confirmRemoveDetail")}
          </>
        }
        confirmText={t("sidebar.undoImportConfirm")}
        cancelText={t("common.cancel")}
        danger
        onConfirm={() => {
          const n = confirmUndoImport;
          setConfirmUndoImport(null);
          if (n !== null) void handleUndoLastImport();
        }}
        onCancel={() => setConfirmUndoImport(null)}
      />

      {/* 欢迎引导（fb10：独立 overlay；首启 welcomeHidden=false 且会话未 dismiss 时显示；遮罩不拦底下编辑区） */}
      {!settings.welcomeHidden && !guideDismissed && (
        <WelcomeGuide onStart={handleStartGuide} />
      )}

      {/* Toast */}
      <ToastHost
        toasts={toasts}
        onClose={closeToast}
        onRetry={() => void save()}
        onOpenAck={() => toast("info", t("toast.publishDownloaded"))}
      />
    </div>
  );
}
