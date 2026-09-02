// 文件关联打开核心逻辑测试（2026-09-01，0.9.2）
// 覆盖：路径过滤（只收 md/markdown）、授权失败跳过、读取失败 toast、多文件 openMany、toast 文案
import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleOpenedPaths } from "./open-url";
import type { FsBackend } from "./fs";

const messages = {
  readFailedFile: (name: string) => `读取失败:${name}`,
  openedOne: (name: string) => `已打开:${name}`,
  openedMany: (n: number) => `已打开 ${n} 个`,
};

function makeOpts(over: Partial<Parameters<typeof handleOpenedPaths>[1]> = {}) {
  const fs = {
    isDesktop: true,
    readFile: vi.fn(async (p: string) => `content:${p}`),
    openFileDialog: vi.fn(),
    openDirDialog: vi.fn(),
    listDir: vi.fn(),
    writeFile: vi.fn(),
    createFile: vi.fn(),
    exportFile: vi.fn(),
  } as unknown as FsBackend;
  const toast = vi.fn();
  const openMany = vi.fn(async (_docs: { path: string; name: string; content: string }[]) => {});
  const opts: Parameters<typeof handleOpenedPaths>[1] = {
    fs,
    toast,
    openMany,
    messages,
    ...over,
  };
  return { fs, toast, openMany, opts };
}

describe("handleOpenedPaths（文件关联打开核心逻辑）", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("空/undefined 路径 → 直接返回 0，不调 openMany", async () => {
    const { toast, openMany, opts } = makeOpts();
    expect(await handleOpenedPaths(undefined, opts)).toBe(0);
    expect(await handleOpenedPaths([], opts)).toBe(0);
    expect(openMany).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("只处理 .md/.markdown，忽略其他文件", async () => {
    const { fs, toast, openMany, opts } = makeOpts();
    const n = await handleOpenedPaths(["/a/note.md", "/b/note.markdown", "/c/readme.txt", "/d/image.png"], opts);
    expect(n).toBe(2);
    expect(fs.readFile).toHaveBeenCalledTimes(2);
    expect(fs.readFile).toHaveBeenCalledWith("/a/note.md");
    expect(fs.readFile).toHaveBeenCalledWith("/b/note.markdown");
    expect(openMany).toHaveBeenCalledTimes(1);
    const docs = openMany.mock.calls[0][0];
    expect(docs.map((d: { path: string }) => d.path)).toEqual(["/a/note.md", "/b/note.markdown"]);
    expect(toast).toHaveBeenCalledWith("ok", "已打开 2 个");
  });

  it("授权失败（ensure 返回 false）→ 跳过该文件并 toast err", async () => {
    const { fs, toast, openMany, opts } = makeOpts({
      ensureAccess: vi.fn(async (p: string) => p !== "/a/blocked.md"),
    });
    const n = await handleOpenedPaths(["/a/blocked.md", "/b/ok.md"], opts);
    expect(n).toBe(1);
    expect(fs.readFile).toHaveBeenCalledTimes(1);
    expect(fs.readFile).toHaveBeenCalledWith("/b/ok.md");
    expect(toast).toHaveBeenCalledWith("err", "读取失败:blocked.md");
    expect(openMany).toHaveBeenCalledTimes(1);
    void openMany;
  });

  it("读取失败（fs.readFile reject）→ 跳过并 toast err", async () => {
    const { fs, toast, opts } = makeOpts();
    fs.readFile = vi.fn(async (p: string) => {
      if (p.includes("broken")) throw new Error("boom");
      return `content:${p}`;
    });
    const n = await handleOpenedPaths(["/a/broken.md", "/b/good.md"], opts);
    expect(n).toBe(1);
    expect(toast).toHaveBeenCalledWith("err", "读取失败:broken.md");
    expect(toast).toHaveBeenCalledWith("ok", "已打开:good.md");
  });

  it("单文件 → openedOne 文案，首文件成为当前编辑", async () => {
    const { toast, openMany, opts } = makeOpts();
    const n = await handleOpenedPaths(["/x/single.md"], opts);
    expect(n).toBe(1);
    expect(openMany).toHaveBeenCalledTimes(1);
    const docs = openMany.mock.calls[0][0];
    expect(docs[0]).toMatchObject({ path: "/x/single.md", name: "single.md" });
    expect(docs[0].content).toBe("content:/x/single.md");
    expect(toast).toHaveBeenCalledWith("ok", "已打开:single.md");
  });

  it("全部非 md → 0，无 toast 无 openMany", async () => {
    const { toast, openMany, opts } = makeOpts();
    const n = await handleOpenedPaths(["/a/photo.png", "/b/data.csv"], opts);
    expect(n).toBe(0);
    expect(openMany).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });
});
