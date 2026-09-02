// ============================================================
// Inkflow 侧边栏 — 文档集列表（第五轮 产品决策重构）
// 列表 = manifest 文档集（用户显式添加/新建的文档，不扫目录）
//  - 主列表按数组原序稳定（点文件不重排）；顶部独立「最近」分组（openedAt 倒序，最多 5 个）
//  - 文件列表顶部固定「欢迎使用」条目（虚拟文档）
//  - hover 行尾 ⋯ 菜单（打开/重命名/删除）；右键同菜单
//  - 删除 = 仅移出列表（磁盘文件保留），走通用 ConfirmDialog
// ============================================================

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { FsBackend } from "../lib/fs";
import { DocEntry } from "../lib/manifest";
import { relativeTime } from "../lib/settings";
import { useI18n } from "../i18n";
import {
  Search, FilePlus2, FolderOpen, FileText, Trash2, Pencil, Sparkles, MoreHorizontal, ChevronUp,
} from "lucide-react";

const RECENT_LIMIT = 5;

interface SidebarProps {
  fs: FsBackend;
  currentPath: string | null;
  /** manifest 文档集（主列表按加入顺序；最近打开由 openedAt 在侧栏分组） */
  docs: DocEntry[];
  onOpenPath: (path: string) => void;
  onCreateFile: () => void;
  onOpenFile: () => void;
  onImportFolder: () => void;
  /** 打开欢迎文档（虚拟） */
  onOpenWelcome: () => void;
  /** 欢迎文档已隐藏（从列表删除后，设置可找回） */
  welcomeHidden?: boolean;
  /** 删除欢迎条目（仅隐藏，不落盘） */
  onHideWelcome: () => void;
  /** 从列表移除文档（磁盘文件保留） */
  onDeleteFile: (path: string) => Promise<boolean>;
  /** 重命名成功后通知 App（同步 manifest/当前文档/AI 会话） */
  onFileRenamed: (oldPath: string, newPath: string, newName: string) => void;
}

export function Sidebar({
  fs,
  currentPath,
  docs,
  onOpenPath,
  onCreateFile,
  onOpenFile,
  onImportFolder,
  onOpenWelcome,
  welcomeHidden,
  onHideWelcome,
  onDeleteFile,
  onFileRenamed,
}: SidebarProps) {
  const { t } = useI18n();
  const [confirmDelete, setConfirmDelete] = useState<{ path: string; name: string } | null>(null);
  const [confirmWelcome, setConfirmWelcome] = useState(false);
  const [query, setQuery] = useState("");
  // 右键菜单状态
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; path: string; name: string } | null>(null);
  // 列表内重命名状态
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const editRef = useRef<HTMLInputElement>(null);

  // 点击空白处关闭右键菜单
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener("click", close);
    return () => {
      window.removeEventListener("click", close);
    };
  }, [ctxMenu]);

  // 右键/⋯ 菜单：点击外部或 Esc 关闭（检查清单：动作可逆或可逃逸）
  useEffect(() => {
    if (!ctxMenu) return;
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest(".ctx-menu")) setCtxMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCtxMenu(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [ctxMenu]);

  // 搜索过滤（文件名 + 路径）
  const filteredDocs = useMemo(() => {
    if (!query.trim()) return docs;
    const kw = query.trim().toLowerCase();
    return docs.filter((d) => d.name.toLowerCase().includes(kw) || d.path.toLowerCase().includes(kw));
  }, [docs, query]);

  const searching = query.trim().length > 0;
  const { recentDocs, mainDocs } = useMemo(() => {
    if (searching) {
      return { recentDocs: [] as DocEntry[], mainDocs: filteredDocs };
    }
    const recent = docs
      .filter((d) => typeof d.openedAt === "number")
      .sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0))
      .slice(0, RECENT_LIMIT);
    const recentPaths = new Set(recent.map((d) => d.path));
    return {
      recentDocs: recent,
      mainDocs: docs.filter((d) => !recentPaths.has(d.path)),
    };
  }, [docs, filteredDocs, searching]);

  /* ---------------- 列表内重命名 ---------------- */
  const startEditRename = useCallback((path: string, name: string) => {
    setEditingPath(path);
    setEditValue(name.replace(/\.md$/, ""));
    setCtxMenu(null);
    setTimeout(() => {
      editRef.current?.focus();
      editRef.current?.select();
    }, 30);
  }, []);

  const commitEditRename = useCallback(async () => {
    if (!editingPath) return;
    const oldPath = editingPath;
    const newName = (editValue.trim() || "untitled") + ".md";
    setEditingPath(null);
    if (newName === oldPath.split(/[\\\\/]/).pop()) return;
    const newPath = await fs.renameFile?.(oldPath, newName);
    if (newPath) onFileRenamed(oldPath, newPath, newName);
  }, [editingPath, editValue, fs, onFileRenamed]);

  /* ---------------- 删除（仅移出列表，磁盘保留） ---------------- */
  const handleDelete = useCallback((path: string, name: string) => {
    setCtxMenu(null);
    setConfirmDelete({ path, name });
  }, []);

  const doDelete = useCallback(async () => {
    if (!confirmDelete) return;
    const ok = await onDeleteFile(confirmDelete.path);
    if (!ok) return;
    setConfirmDelete(null);
  }, [confirmDelete, onDeleteFile]);

  /* ---------------- 渲染 ---------------- */
  const renderRow = (d: DocEntry) => (
    <div key={d.path}>
      <div
        className={`tree-node ${currentPath === d.path ? "active" : ""}`}
        style={{ paddingLeft: 8 }}
        onClick={() => onOpenPath(d.path)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setCtxMenu({ x: e.clientX, y: e.clientY, path: d.path, name: d.name });
        }}
        title={d.path}
      >
        <FileText size={14} />
        {editingPath === d.path ? (
          <input
            ref={editRef}
            className="rename-input tree-rename-input"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={() => void commitEditRename()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void commitEditRename();
              if (e.key === "Escape") setEditingPath(null);
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span className="tree-label">{d.name}</span>
        )}
        {editingPath !== d.path && (
          <>
            <span className="recent-time">{relativeTime(d.mtime)}</span>
            <button
              className="recent-remove"
              title={t("sidebar.moreOpsDesc")}
              aria-label={t("sidebar.moreOps")}
              onClick={(e) => {
                e.stopPropagation();
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setCtxMenu({ x: rect.right - 148, y: rect.bottom + 4, path: d.path, name: d.name });
              }}
            >
              <MoreHorizontal size={14} />
            </button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <aside className="sidebar">
      <div className="sidebar-search">
        <div style={{ position: "relative" }}>
          <Search size={15} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-tertiary)" }} />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder={t("sidebar.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="sidebar-body">
        {/* 欢迎使用：虚拟条目，始终可见（空态也显示）；可删除可从设置找回（产品决策：普通文件身份） */}
        {!welcomeHidden && (
          <div className="tree-node welcome-node" title={t("sidebar.openWelcome")} onClick={onOpenWelcome}>
            <Sparkles size={13} />
            <span className="tree-label">{t("sidebar.welcomeGroup")}</span>
            <button
              className="recent-remove"
              title={t("sidebar.deleteWelcomeDesc")}
              aria-label={t("sidebar.deleteWelcome")}
              onClick={(e) => {
                e.stopPropagation();
                setConfirmWelcome(true);
              }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        )}
        {filteredDocs.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-hint">
              {query
                ? t("sidebar.noMatch")
                : t("sidebar.emptyDocs")}
            </div>
            {!query && (
              <div className="empty-state-actions">
                <button className="btn btn-secondary btn-sm" onClick={onCreateFile}>
                  <FilePlus2 size={13} /> {t("sidebar.newDoc")}
                </button>
                <OpenMergedButton
                  isDesktop={fs.isDesktop}
                  onOpenFile={onOpenFile}
                  onImportFolder={onImportFolder}
                />
              </div>
            )}
          </div>
        ) : (
          <div role="list" aria-label={t("sidebar.docList")}>
            {searching ? (
              filteredDocs.map((d) => renderRow(d))
            ) : (
              <>
                {recentDocs.length > 0 && (
                  <div className="recent-section">
                    <div className="sidebar-section-title">最近</div>
                    {recentDocs.map((d) => renderRow(d))}
                  </div>
                )}
                {mainDocs.map((d) => renderRow(d))}
              </>
            )}
          </div>
        )}
      </div>

      {/* 右键菜单 */}
      {ctxMenu && (
        <div className="ctx-menu" style={{ left: ctxMenu.x, top: ctxMenu.y }}>
          <button
            className="ctx-item"
            onClick={() => {
              onOpenPath(ctxMenu.path);
              setCtxMenu(null);
            }}
          >
            <FileText size={13} /> {t("sidebar.openAction")}
          </button>
          <button
            className="ctx-item"
            onClick={() => startEditRename(ctxMenu.path, ctxMenu.name)}
          >
            <Pencil size={13} /> {t("sidebar.renameAction")}
          </button>
          <button className="ctx-item danger" onClick={() => handleDelete(ctxMenu.path, ctxMenu.name)}>
            <Trash2 size={13} /> {t("sidebar.removeAction")}
          </button>
        </div>
      )}

      {/* 欢迎条目删除确认（虚拟，仅从列表隐藏） */}
      <ConfirmDialog
        open={confirmWelcome}
        title={t("sidebar.deleteDoc")}
        message={<>{t("sidebar.confirmDeleteWelcome")}</>}
        confirmText={t("common.delete")}
        cancelText={t("common.cancel")}
        danger
        onConfirm={() => {
          onHideWelcome();
          setConfirmWelcome(false);
        }}
        onCancel={() => setConfirmWelcome(false)}
      />

      {/* 删除确认：仅移出列表，磁盘文件保留（第五轮评审） */}
      <ConfirmDialog
        open={!!confirmDelete}
        title={t("sidebar.removeFromList")}
        message={
          <>
            {t("sidebar.confirmRemoveFromList", { name: confirmDelete?.name ?? "" })}
            <br />
            {t("sidebar.confirmRemoveDetail", { path: confirmDelete?.path ?? "" })}
          </>
        }
        confirmText={t("sidebar.removeFromListDesc")}
        cancelText={t("common.cancel")}
        onConfirm={() => void doDelete()}
        onCancel={() => setConfirmDelete(null)}
      />

      <div className="sidebar-footer">
        <div className="sidebar-footer-actions">
          <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={onCreateFile}>
            <FilePlus2 size={14} /> {t("sidebar.newDoc")}
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <OpenMergedButton
              isDesktop={fs.isDesktop}
              onOpenFile={onOpenFile}
              onImportFolder={onImportFolder}
            />
          </div>
        </div>
      </div>
    </aside>
  );
}

/** 打开文件 + 导入文件夹合并为「打开」（桌面端下拉；Web 仅打开文件） */
function OpenMergedButton({
  isDesktop,
  onOpenFile,
  onImportFolder,
}: {
  isDesktop: boolean;
  onOpenFile: () => void;
  onImportFolder: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  if (!isDesktop) {
    return (
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        style={{ width: "100%" }}
        onClick={onOpenFile}
        title={t("sidebar.openFile")}
      >
        <FileText size={14} /> {t("sidebar.openAction")}
      </button>
    );
  }

  return (
    <div className="sidebar-open-wrap" ref={wrapRef}>
      <button
        type="button"
        className="btn btn-secondary btn-sm sidebar-open-btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={t("sidebar.importFolder")}
      >
        <FolderOpen size={14} /> {t("sidebar.openAction")}
        <ChevronUp size={12} className={open ? undefined : "sidebar-open-chevron-down"} />
      </button>
      {open && (
        <div className="sidebar-open-menu" role="menu">
          <button
            type="button"
            className="sidebar-open-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onOpenFile();
            }}
          >
            <FileText size={13} /> {t("sidebar.openFileAction")}
          </button>
          <button
            type="button"
            className="sidebar-open-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onImportFolder();
            }}
          >
            <FolderOpen size={13} /> {t("sidebar.importFolderAction")}
          </button>
        </div>
      )}
    </div>
  );
}
