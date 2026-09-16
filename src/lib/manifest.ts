// ============================================================
// Inkflow 文档集 manifest（第五轮 产品决策）
// 列表=用户显式添加的文档集，不扫目录。
// localStorage 存 path+name+mtime+openedAt；主列表按加入顺序稳定，
// 最近打开由 openedAt 独立分组（点文件不重排主列表）。
// 打开本地文件=显式加入清单；新建=立即进清单并进入编辑态；
// 删除=仅移出清单（磁盘文件保留）。
// ============================================================

export interface DocEntry {
  path: string;
  name: string;
  mtime: number;
  /** 最近打开时间；仅用于「最近」分组，不改变主列表位置 */
  openedAt?: number;
}

const KEY = "inkflow.manifest.v1";

function hasOpenedAt(d: DocEntry): boolean {
  return typeof d.openedAt === "number";
}

export function loadManifest(): DocEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as DocEntry[];
    if (!Array.isArray(arr)) return [];
    const list = arr.filter(
      (d) => d && typeof d.path === "string" && typeof d.name === "string"
    );
    // 存量兼容：全无 openedAt 时按当前 mtime 倒序初始化（旧用户看到的顺序），只迁一次
    if (list.length > 0 && !list.some(hasOpenedAt)) {
      list.sort((a, b) => b.mtime - a.mtime);
      for (const d of list) {
        d.openedAt = d.mtime;
      }
      saveManifest(list);
    }
    return list;
  } catch {
    return [];
  }
}

function saveManifest(list: DocEntry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* 忽略 */
  }
}

/** 加入/更新清单（打开或新建时调用）；记录 openedAt，不改变数组位置 */
export function upsertManifest(entry: { path: string; name: string; mtime?: number }): DocEntry[] {
  const list = loadManifest();
  const now = entry.mtime ?? Date.now();
  const idx = list.findIndex((d) => d.path === entry.path);
  if (idx >= 0) {
    list[idx] = { ...list[idx], path: entry.path, name: entry.name, mtime: now, openedAt: now };
  } else {
    list.push({ path: entry.path, name: entry.name, mtime: now, openedAt: now });
  }
  saveManifest(list);
  return list;
}

/** 打开文档时记录 openedAt（主列表位置不变，「最近」分组承接语义） */
export function touchManifest(path: string, name: string): DocEntry[] {
  return upsertManifest({ path, name });
}

/** 重命名后同步清单（不重排） */
export function renameManifest(oldPath: string, newPath: string, newName: string): DocEntry[] {
  const list = loadManifest();
  const idx = list.findIndex((d) => d.path === oldPath);
  if (idx >= 0) {
    list[idx] = { ...list[idx], path: newPath, name: newName, mtime: Date.now() };
    saveManifest(list);
  }
  return list;
}

/** 从清单移除（磁盘文件保留） */
export function removeFromManifest(path: string): DocEntry[] {
  const list = loadManifest().filter((d) => d.path !== path);
  saveManifest(list);
  return list;
}

/** 批量移除（磁盘保留）。paths 精确匹配；用于撤销上次导入 */
export function removeByPaths(paths: string[]): DocEntry[] {
  if (paths.length === 0) return loadManifest();
  const set = new Set(paths);
  const list = loadManifest().filter((d) => !set.has(d.path));
  saveManifest(list);
  return list;
}

/** 移出整个目录组（磁盘保留）。dir 前缀匹配：/a/b 下的 /a/b/c.md、/a/b/sub/d.md 都算 */
export function removeByDir(dir: string): DocEntry[] {
  const prefix = dir + "/";
  const list = loadManifest().filter((d) => !d.path.startsWith(prefix));
  saveManifest(list);
  return list;
}

/* ---- 最近一次导入记录（单槽，用于撤销上次导入） ---- */
export const LAST_IMPORT_KEY = "inkflow.lastImport.v1";

export interface LastImport {
  paths: string[];
  at: number;
}

export function saveLastImport(paths: string[]): void {
  try {
    if (paths.length === 0) {
      localStorage.removeItem(LAST_IMPORT_KEY);
      return;
    }
    localStorage.setItem(LAST_IMPORT_KEY, JSON.stringify({ paths, at: Date.now() } satisfies LastImport));
  } catch {
    /* 忽略 */
  }
}

export function loadLastImport(): LastImport | null {
  try {
    const raw = localStorage.getItem(LAST_IMPORT_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as LastImport;
    if (!o || !Array.isArray(o.paths) || o.paths.length === 0) return null;
    return o;
  } catch {
    return null;
  }
}

export function clearLastImport(): void {
  try {
    localStorage.removeItem(LAST_IMPORT_KEY);
  } catch {
    /* 忽略 */
  }
}

/* ---- 最近使用的目录（多槽，供「打开文件夹…」内嵌最近列表；fb7 C 方案新增） ---- */
export const RECENT_FOLDERS_KEY = "inkflow.recentFolders.v1";
/** 保留条数上限 */
export const RECENT_FOLDERS_MAX = 8;

export interface RecentFolder {
  path: string;
  at: number;
}

/** 记录一次成功打开的目录：去重置顶、超限截断 */
export function pushRecentFolder(path: string): RecentFolder[] {
  const list = loadRecentFolders();
  const rest = list.filter((f) => f.path !== path);
  rest.unshift({ path, at: Date.now() });
  const next = rest.slice(0, RECENT_FOLDERS_MAX);
  try {
    localStorage.setItem(RECENT_FOLDERS_KEY, JSON.stringify(next));
  } catch {
    /* 忽略 */
  }
  return next;
}

export function loadRecentFolders(): RecentFolder[] {
  try {
    const raw = localStorage.getItem(RECENT_FOLDERS_KEY);
    if (!raw) return [];
    const o = JSON.parse(raw) as RecentFolder[];
    if (!Array.isArray(o)) return [];
    return o.filter((f) => f && typeof f.path === "string");
  } catch {
    return [];
  }
}

/** 移除一条最近目录（目录被移出/失效时） */
export function removeRecentFolder(path: string): RecentFolder[] {
  const next = loadRecentFolders().filter((f) => f.path !== path);
  try {
    localStorage.setItem(RECENT_FOLDERS_KEY, JSON.stringify(next));
  } catch {
    /* 忽略 */
  }
  return next;
}

/** 从完整路径解析父目录（去掉文件名末段）。返回空串表示根目录（无目录层级）。
 *  注意：`/drafts/untitled.md` 这种单层虚拟路径视为根级（父目录为空串），
 *  只有父目录含 ≥2 层（如 /a/b/file.md → /a/b）才归组——
 *  Inkflow 新建/欢迎文件落在 /drafts/ 应平铺在根。 */
export function parentDirOf(path: string): string {
  const idx = path.lastIndexOf("/");
  if (idx <= 0) return "";
  const dir = path.slice(0, idx);
  // 单层父目录（如 /drafts——去掉开头斜杠后不再含 "/"）视为根级散文件
  if (!dir.slice(1).includes("/")) return "";
  return dir;
}

/** 从完整路径取文件名末段 */
export function baseNameOf(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx >= 0 ? path.slice(idx + 1) : path;
}

/**
 * 截取路径末尾 depth 级（不含文件名），供目录 header 展示。
 * 例：tailPath("/home/user/Downloads/notes", 2) = "Downloads/notes"
 */
export function tailPath(path: string, depth: number): string {
  const parts = path.split("/").filter(Boolean);
  if (parts.length <= depth) return path;
  return parts.slice(-depth).join("/");
}

/**
 * 目录展示名消歧：全部组先取末 2 级；若最短展示名出现重复，
 * 重复组逐级加深（多取 1 级）直到同屏无撞名；最深取完整路径。
 * 返回 Map<完整目录, 展示名>。
 */
export function disambiguateDirLabels(dirs: string[]): Map<string, string> {
  const labelOf = new Map<string, string>();
  for (const d of dirs) labelOf.set(d, tailPath(d, 2));
  // 循环加深撞名的目录，直到无冲突或所有 label 到顶（tailPath 返回完整路径）
  for (let depth = 3; depth <= 20; depth++) {
    const count = new Map<string, number>();
    for (const d of dirs) {
      const l = labelOf.get(d)!;
      count.set(l, (count.get(l) ?? 0) + 1);
    }
    const hasCollision = [...count.values()].some((c) => c > 1);
    if (!hasCollision) break;
    for (const d of dirs) {
      if ((count.get(labelOf.get(d)!) ?? 0) > 1) {
        labelOf.set(d, tailPath(d, depth));
      }
    }
  }
  return labelOf;
}

/**
 * 批量加入清单（导入文件夹时用）。
 * - 新条目：mtime 用磁盘真实值（缺省/0 → now）
 * - 已存在且「从未打开过」（无 openedAt）：磁盘 mtime 回填（旧数据导入时误标为 now 的修正）
 * - 已打开过的条目：保留原 mtime/openedAt 不被覆盖
 */
export function upsertMany(entries: { path: string; name: string; mtime?: number }[]): DocEntry[] {
  const list = loadManifest();
  for (const e of entries) {
    const idx = list.findIndex((d) => d.path === e.path);
    const diskMtime = e.mtime && e.mtime > 0 ? e.mtime : undefined;
    if (idx < 0) {
      // 拿不到磁盘 mtime → 0（列表显示「—」），不造假成导入时刻
      list.push({ path: e.path, name: e.name, mtime: diskMtime ?? 0 });
    } else {
      const d = list[idx];
      // 未打开过（无 openedAt）且磁盘有真实 mtime → 回填（修正导入时刻误标）
      if (!d.openedAt && diskMtime) {
        list[idx] = { ...d, mtime: diskMtime };
      }
      // 打开过的保留原状
    }
  }
  saveManifest(list);
  return list;
}
