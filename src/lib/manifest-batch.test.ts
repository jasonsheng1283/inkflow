import { beforeEach, describe, expect, it } from "vitest";
import {
  loadManifest,
  removeByPaths,
  removeByDir,
  saveLastImport,
  loadLastImport,
  clearLastImport,
  upsertMany,
  LAST_IMPORT_KEY,
} from "./manifest";

const memory = new Map<string, string>();

function installWebStorage() {
  memory.clear();
  const localStorage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, String(v));
    },
    removeItem: (k: string) => {
      memory.delete(k);
    },
    clear: () => memory.clear(),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorage });
  Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
}

const FIXTURE = [
  { path: "/home/user/A/docs/notes/a.md", name: "a.md", mtime: 100 },
  { path: "/home/user/A/docs/notes/b.md", name: "b.md", mtime: 200 },
  { path: "/home/user/A/docs/other/c.md", name: "c.md", mtime: 300 },
  { path: "/tmp/keep.md", name: "keep.md", mtime: 400 },
];

beforeEach(() => {
  installWebStorage();
  // 写入 fixture（直接落 localStorage）
  memory.set("inkflow.manifest.v1", JSON.stringify(FIXTURE));
});

describe("批量移除（fb13）", () => {
  it("removeByPaths 精确批量移出，磁盘保留（manifest 级）", () => {
    const list = removeByPaths(["/home/user/A/docs/notes/a.md", "/home/user/A/docs/notes/b.md"]);
    expect(list.map((d) => d.path).sort()).toEqual(["/home/user/A/docs/other/c.md", "/tmp/keep.md"]);
    // 磁盘文件不在此层操作（无 fs 调用）
  });

  it("removeByPaths 空数组不动", () => {
    const list = removeByPaths([]);
    expect(list.length).toBe(4);
  });

  it("removeByDir 移出整个目录组（含子目录）", () => {
    const list = removeByDir("/home/user/A/docs");
    expect(list.map((d) => d.path)).toEqual(["/tmp/keep.md"]);
  });

  it("removeByDir 只移该目录，其他目录保留", () => {
    const list = removeByDir("/home/user/A/docs/notes");
    expect(list.map((d) => d.path).sort()).toEqual(["/home/user/A/docs/other/c.md", "/tmp/keep.md"]);
  });

  it("removeByDir 前缀边界：docs2 不被 docs 误伤", () => {
    // 追加 docs2 前缀文件
    const cur = JSON.parse(memory.get("inkflow.manifest.v1")!) as { path: string; name: string }[];
    cur.push({ path: "/home/user/A/docs2/x.md", name: "x.md" });
    memory.set("inkflow.manifest.v1", JSON.stringify(cur));
    const list = removeByDir("/home/user/A/docs");
    // docs2 前缀（/home/user/A/docs2）不以 /home/user/A/docs/ 开头 → 保留
    expect(list.some((d) => d.path === "/home/user/A/docs2/x.md")).toBe(true);
    expect(list.some((d) => d.path.startsWith("/home/user/A/docs/"))).toBe(false);
  });
});

describe("上次导入记录（fb13 撤销）", () => {
  it("save/load 单槽往返", () => {
    saveLastImport(["/x/a.md", "/x/b.md"]);
    const rec = loadLastImport();
    expect(rec).not.toBeNull();
    expect(rec!.paths).toEqual(["/x/a.md", "/x/b.md"]);
  });

  it("clear 后 load 为 null", () => {
    saveLastImport(["/x/a.md"]);
    clearLastImport();
    expect(loadLastImport()).toBeNull();
    expect(memory.get(LAST_IMPORT_KEY)).toBeUndefined();
  });

  it("save 空数组 = 清空槽", () => {
    saveLastImport(["/x/a.md"]);
    saveLastImport([]);
    expect(loadLastImport()).toBeNull();
  });

  it("upsertMany + saveLastImport 协同（新条目入库）", () => {
    upsertMany([
      { path: "/z/new1.md", name: "new1.md", mtime: 999 },
      { path: "/z/new2.md", name: "new2.md", mtime: 0 },
    ]);
    const list = loadManifest();
    expect(list.length).toBe(6);
    // mtime=0 的条目：不造假成 now
    const new2 = list.find((d) => d.path === "/z/new2.md")!;
    expect(new2.mtime).toBe(0);
  });
});
