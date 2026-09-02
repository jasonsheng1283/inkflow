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

/** 批量加入清单（导入文件夹时用，跳过已存在条目） */
export function upsertMany(entries: { path: string; name: string; mtime?: number }[]): DocEntry[] {
  const list = loadManifest();
  const now = Date.now();
  for (const e of entries) {
    if (!list.some((d) => d.path === e.path)) {
      list.push({ path: e.path, name: e.name, mtime: e.mtime ?? now });
    }
  }
  saveManifest(list);
  return list;
}
