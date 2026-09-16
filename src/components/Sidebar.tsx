// ============================================================
// Inkflow 侧边栏 — 文档集列表（f45 父目录分组重构）
// 列表 = manifest 文档集（用户显式添加/新建的文档，不扫目录）
//  - 根目录文件平铺最上（无组头，高频新建/正在写一眼抓到）
//  - 其余按父目录扁平分组（目录 header 可折叠，折叠状态持久化）
//  - 组内/组间均按名称排序（localeCompare）；主列表不因打开重排
//  - 搜索态：忽略折叠全部展开，命中直接可见；退出恢复折叠记忆
//  - hover 行尾 ⋯ 菜单（打开/重命名/删除）；右键同菜单
//  - 删除 = 仅移出列表（磁盘文件保留），走通用 ConfirmDialog
// ============================================================

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { FsBackend } from "../lib/fs";
import { DocEntry, parentDirOf, disambiguateDirLabels, loadRecentFolders, removeRecentFolder } from "../lib/manifest";
import { relativeTime } from "../lib/settings";
import { useI18n } from "../i18n";
import {
  Search, FilePlus2, FolderOpen, FileText, Trash2, Pencil, MoreHorizontal, ChevronRight, ChevronDown, Folder, X,
} from "lucide-react";

/** 折叠状态持久化 key */
const COLLAPSE_KEY = "inkflow.sidebarCollapsed.v1";

/** fb7 C / fb8-2：最近使用的目录内嵌面板（footer 与空态共用；「打开文件夹…」展开） */
function RecentFoldersPanel({
  className,
  recentFolders,
  onPick,
  onRemove,
  onBrowse,
}: {
  className?: string;
  recentFolders: string[];
  onPick: (dir: string) => void;
  onRemove: (dir: string) => void;
  onBrowse: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className={`recent-folders-panel${className ? ` ${className}` : ""}`}>
      <div className="recent-folders-title">{t("sidebar.recentFolders")}</div>
      {recentFolders.length === 0 ? (
        <div className="recent-folders-empty">{t("sidebar.noRecentFolders")}</div>
      ) : (
        recentFolders.map((dir) => {
          const name = dir.split(/[\\/]/).filter(Boolean).pop() ?? dir;
          return (
            <div key={dir} className="recent-folder-row" title={dir}>
              <button
                type="button"
                className="recent-folder-pick"
                onClick={() => onPick(dir)}
              >
                <Folder size={16} />
                <span className="recent-folder-name">{name}</span>
              </button>
              <button
                type="button"
                className="recent-folder-x"
                aria-label={t("sidebar.removeRecentFolder")}
                title={t("sidebar.removeRecentFolder")}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(dir);
                }}
              >
                <X size={11} />
              </button>
            </div>
          );
        })
      )}
      <div className="recent-folders-sep" />
      <button
        type="button"
        className="recent-folder-browse"
        onClick={onBrowse}
      >
        <FolderOpen size={16} /> {t("sidebar.importFolderEllipsis")}
      </button>
    </div>
  );
}

function loadCollapsed(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(COLLAPSE_KEY);
    if (!raw) return {};
    const o = JSON.parse(raw) as Record<string, boolean>;
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

interface SidebarProps {
  fs: FsBackend;
  currentPath: string | null;
  /** manifest 文档集（主列表按加入顺序；最近打开由 openedAt 在侧栏分组） */
  docs: DocEntry[];
  onOpenPath: (path: string) => void;
  onCreateFile: () => void;
  onOpenFile: () => void;
  onImportFolder: () => void;
  /** 按路径导入目录（最近目录点选） */
  onImportDirByPath: (dir: string) => Promise<void>;
  /** 从列表移除文档（磁盘文件保留） */
  onDeleteFile: (path: string) => Promise<boolean>;
  /** 移出整个目录组（磁盘保留） */
  onRemoveDir: (dir: string) => Promise<number>;
  /** 重命名成功后通知 App（同步 manifest/当前文档/AI 会话） */
  onFileRenamed: (oldPath: string, newPath: string, newName: string) => void;
  /** fb11-4：新建中的文件临时置顶+高亮（保存成功或点选其他后回落名称排序位） */
  pinnedPath?: string | null;
}

export function Sidebar({
  fs,
  currentPath,
  docs,
  onOpenPath,
  onCreateFile,
  onOpenFile,
  onImportFolder,
  onImportDirByPath,
  onDeleteFile,
  onRemoveDir,
  onFileRenamed,
  pinnedPath = null,
}: SidebarProps) {
  const { t } = useI18n();
  const [confirmDelete, setConfirmDelete] = useState<{ path: string; name: string } | null>(null);
  /** 移出目录组确认（dir + 组内数量） */
  const [confirmRemoveDir, setConfirmRemoveDir] = useState<{ dir: string; n: number } | null>(null);
  // fb7 C 方案：最近使用的目录（「打开文件夹…」内嵌展开面板数据源）
  const [recentFolders, setRecentFolders] = useState<string[]>(() =>
    loadRecentFolders().map((f) => f.path)
  );
  // 最近目录面板是否展开（footer/空态「打开文件夹…」点击后；点外部/再点收起）
  const [recentPanelOpen, setRecentPanelOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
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

  /** 真空空态：无文档且非搜索态（fb8-2：此态隐藏底部常驻区，中部为唯一动作区） */
  const isVoidEmpty = !searching && filteredDocs.length === 0;

  // 折叠状态（持久化到 localStorage；搜索态忽略折叠）
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => loadCollapsed());

  const toggleDir = useCallback((dir: string) => {
    setCollapsed((prev) => {
      const next = { ...prev, [dir]: !prev[dir] };
      try {
        localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next));
      } catch {
        /* 忽略 */
      }
      return next;
    });
  }, []);

  // 分组模型：根文件平铺最上 + 父目录分组（组内按名称排序，组间按目录名排序）
  const { rootDocs, groups, labels } = useMemo(() => {
    const list = searching ? filteredDocs : docs;
    const roots: DocEntry[] = [];
    const map = new Map<string, DocEntry[]>();
    for (const d of list) {
      const dir = parentDirOf(d.path);
      if (!dir) {
        roots.push(d);
      } else {
        let arr = map.get(dir);
        if (!arr) {
          arr = [];
          map.set(dir, arr);
        }
        arr.push(d);
      }
    }
    // 名称排序（localeCompare：中文按拼音、英文按字母）
    const byName = (a: DocEntry, b: DocEntry) => a.name.localeCompare(b.name);
    roots.sort(byName);
    // fb11-4：新建中的文件临时置顶（不改变整体排序规则，回落自然）
    if (pinnedPath) {
      const pi = roots.findIndex((d) => d.path === pinnedPath);
      if (pi >= 0) {
        const [pinned] = roots.splice(pi, 1);
        roots.unshift(pinned);
      } else {
        for (const g of map.values()) {
          const gi = g.findIndex((d) => d.path === pinnedPath);
          if (gi >= 0) {
            const [pinned] = g.splice(gi, 1);
            g.unshift(pinned);
            break;
          }
        }
      }
    }
    const groups = [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([dir, arr]) => {
        arr.sort(byName);
        return { dir, docs: arr };
      });
    return {
      rootDocs: roots,
      groups,
      labels: disambiguateDirLabels(groups.map((g) => g.dir)),
    };
  }, [docs, filteredDocs, searching, pinnedPath]);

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

  /* ---------------- fb7 C：打开文件夹（内嵌最近目录面板） ----------------
     桌面：按钮「打开文件夹…」→ 有最近目录记录则展开内嵌面板（点条目直接导入），
            无记录或点面板底部「打开文件夹…」→ 系统目录对话框。
     Web：无目录对话框能力，按钮退化为「打开文件…」直开文件对话框。 */
  const openFolderBtnLabel = fs.isDesktop ? t("sidebar.importFolderEllipsis") : t("sidebar.openFileEllipsis");

  const handleOpenFolderClick = useCallback(() => {
    if (!fs.isDesktop) {
      onOpenFile();
      return;
    }
    if (recentFolders.length > 0) {
      // 有最近目录 → 展开内嵌面板（再点收起）
      setRecentPanelOpen((v) => !v);
    } else {
      // 无最近目录 → 直接系统目录对话框
      setRecentPanelOpen(false);
      void onImportFolder();
    }
  }, [fs.isDesktop, onImportFolder, onOpenFile, recentFolders.length]);

  const handlePickRecentFolder = useCallback(
    (dir: string) => {
      setRecentPanelOpen(false);
      void onImportDirByPath(dir);
    },
    [onImportDirByPath]
  );

  const handleRemoveRecentFolder = useCallback(
    (dir: string) => {
      const next = removeRecentFolder(dir);
      setRecentFolders(next.map((f) => f.path));
    },
    []
  );

  // 点外部关闭最近目录面板（面板可能渲染在空态或 footer，统一按类判断）
  useEffect(() => {
    if (!recentPanelOpen) return;
    const close = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest(".sidebar-footer") && !t.closest(".empty-state") && !t.closest(".recent-folders-panel")) {
        setRecentPanelOpen(false);
      }
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [recentPanelOpen]);

  /* ---------------- 渲染 ---------------- */
  // 渲染单行；indent 控制缩进（根文件 8，分组内文件更深）
  const renderRow = (d: DocEntry, indent = 8) => (
    <div key={d.path}>
      <div
        className={`tree-node ${currentPath === d.path ? "active" : ""} ${editingPath === d.path ? "editing" : ""} ${d.path === pinnedPath ? "pinned" : ""}`}
        style={{ paddingLeft: indent }}
        onClick={() => onOpenPath(d.path)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setCtxMenu({ x: e.clientX, y: e.clientY, path: d.path, name: d.name });
        }}
        title={d.path}
      >
        <FileText size={16} />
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
            <span className="recent-time">{d.mtime > 0 ? relativeTime(d.mtime) : t("time.noTime")}</span>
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
            ref={searchRef}
            className="input sidebar-search-input"
            style={{ paddingLeft: 32 }}
            placeholder={t("sidebar.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="sidebar-search-clear"
              aria-label={t("sidebar.clearSearch")}
              title={t("sidebar.clearSearch")}
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="sidebar-body">
        {filteredDocs.length === 0 ? (
          <div className="empty-state">
            {/* 2026-09-04 E 品牌标点：空态墨滴（只在真空文档列表，搜索无果不加） */}
            {!query && (
              <img
                src="/brand/inkflow-drop.png"
                alt=""
                className="empty-state-icon drop-mark"
                draggable={false}
              />
            )}
            <div className="empty-state-hint">
              {query
                ? t("sidebar.noMatch")
                : t("sidebar.emptyDocs")}
            </div>
            {!query && (
              <>
                <div className="empty-state-actions">
                  <button className="btn btn-secondary btn-lg sidebar-action-btn" onClick={onCreateFile}>
                    <FilePlus2 size={16} /> {t("sidebar.newDoc")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-lg sidebar-action-btn"
                    onClick={handleOpenFolderClick}
                    title={fs.isDesktop ? t("sidebar.openFolder") : t("sidebar.openFile")}
                  >
                    {fs.isDesktop ? <FolderOpen size={16} /> : <FileText size={16} />} {openFolderBtnLabel}
                  </button>
                </div>
                {/* fb8-2：真空空态底部常驻区隐藏时，「打开文件夹…」的最近目录面板就近在按钮下方展开 */}
                {recentPanelOpen && (
                  <RecentFoldersPanel
                    className="empty-state-recent-panel"
                    recentFolders={recentFolders}
                    onPick={handlePickRecentFolder}
                    onRemove={handleRemoveRecentFolder}
                    onBrowse={() => {
                      setRecentPanelOpen(false);
                      void onImportFolder();
                    }}
                  />
                )}
              </>
            )}
          </div>
        ) : (
          <div role="list" aria-label={t("sidebar.docList")}>
            {searching ? (
              filteredDocs.map((d) => renderRow(d))
            ) : (
              <>
                {/* 根目录文件：平铺最上（产品决策：不进「其他」组，高频新建/正在写一眼抓到） */}
                {rootDocs.map((d) => renderRow(d))}
                {groups.map((g) => {
                  const isCollapsed = !!collapsed[g.dir];
                  const groupId = `dir-${g.dir}`;
                  return (
                    <div key={g.dir} className="dir-group">
                      <div
                        className="dir-header"
                        role="button"
                        aria-expanded={!isCollapsed}
                        tabIndex={0}
                        onClick={() => toggleDir(g.dir)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            toggleDir(g.dir);
                          }
                        }}
                        title={g.dir}
                      >
                        {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                        <Folder size={16} className="dir-header-icon" />
                        <span className="dir-header-label">{labels.get(g.dir) ?? g.dir}</span>
                        <button
                          type="button"
                          className="dir-header-remove"
                          title={t("sidebar.removeDirDesc", { n: g.docs.length })}
                          aria-label={t("sidebar.removeDirDesc", { n: g.docs.length })}
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmRemoveDir({ dir: g.dir, n: g.docs.length });
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      {!isCollapsed && (
                        <div role="group" aria-labelledby={groupId}>
                          {g.docs.map((d) => renderRow(d, 26))}
                        </div>
                      )}
                    </div>
                  );
                })}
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

      {/* 删除确认：仅移出列表，磁盘文件保留（第五轮评审） */}
      <ConfirmDialog
        open={!!confirmDelete}
        title={t("sidebar.removeFromList")}
        message={
          <>
            {t("sidebar.confirmRemoveFromListPre")}
            <strong className="confirm-file-name">{confirmDelete?.name ?? ""}</strong>
            {t("sidebar.confirmRemoveFromListPost")}
            <br />
            {t("sidebar.confirmRemoveDetail")}
          </>
        }
        confirmText={t("sidebar.removeFromListDesc")}
        cancelText={t("common.cancel")}
        onConfirm={() => void doDelete()}
        onCancel={() => setConfirmDelete(null)}
      />

      {/* 移出目录组确认 */}
      <ConfirmDialog
        open={!!confirmRemoveDir}
        title={t("sidebar.removeDirTitle")}
        message={
          <>
            {t("sidebar.confirmRemoveDir", { n: confirmRemoveDir?.n ?? 0 })}
            <br />
            {t("sidebar.confirmRemoveDetail")}
          </>
        }
        confirmText={t("sidebar.removeDirConfirm")}
        cancelText={t("common.cancel")}
        danger
        onConfirm={() => {
          const d = confirmRemoveDir;
          setConfirmRemoveDir(null);
          if (d) void onRemoveDir(d.dir);
        }}
        onCancel={() => setConfirmRemoveDir(null)}
      />

      <div className="sidebar-footer">
        {/* fb8-2：真空空态时隐藏底部常驻区（中部已是唯一动作区，避免双入口重复）。
            非空态（有文档列表）底部常驻保留——列表长时滚到底还能新建/开文件夹。 */}
        {!isVoidEmpty && (
          <>
            {/* fb7 C：最近使用的目录内嵌面板（「打开文件夹…」展开；无浮层不溢出） */}
            {recentPanelOpen && (
              <RecentFoldersPanel
                recentFolders={recentFolders}
                onPick={handlePickRecentFolder}
                onRemove={handleRemoveRecentFolder}
                onBrowse={() => {
                  setRecentPanelOpen(false);
                  void onImportFolder();
                }}
              />
            )}
            <div className="sidebar-footer-actions">
              <button className="btn btn-secondary btn-lg sidebar-action-btn" style={{ flex: 1 }} onClick={onCreateFile}>
                <FilePlus2 size={16} /> {t("sidebar.newDoc")}
              </button>
              <button
                type="button"
                className={`btn btn-secondary btn-lg sidebar-action-btn sidebar-open-btn${recentPanelOpen ? " active" : ""}`}
                style={{ flex: 1, minWidth: 0 }}
                onClick={handleOpenFolderClick}
                title={fs.isDesktop ? t("sidebar.openFolder") : t("sidebar.openFile")}
              >
                {fs.isDesktop ? <FolderOpen size={16} /> : <FileText size={16} />} {openFolderBtnLabel}
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
