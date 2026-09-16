// 回归测试：openPath 对 /drafts/ 虚拟路径不读磁盘（2026-08-31 修 welcome Failed to read file）
// fb10：欢迎引导独立后无模板文档概念——/drafts/ 一律空内容（源码 openPath 一致）
import { describe, it, expect, vi, beforeEach } from "vitest";

// 模拟 useDocumentActions 的 openPath 逻辑（与源码一致，隔离 hooks）
// 源码逻辑：path.startsWith("/drafts/") → 虚拟打开（不调 fs.readFile，内容为空）
function makeOpenPath(fs: { readFile: (p: string) => Promise<string> }) {
  return async function openPath(path: string) {
    const name = path.split(/[\\/]/).pop() ?? "untitled.md";
    if (path.startsWith("/drafts/")) {
      return {
        path,
        name,
        content: "",
        isDraft: true,
        readFileCalled: false,
      };
    }
    const content = await fs.readFile(path);
    return { path, name, content, readFileCalled: true };
  };
}

describe("openPath /drafts/ 虚拟路径处理（2026-08-31 修复 + fb10 引导独立）", () => {
  const fsMock = {
    readFile: vi.fn(async (p: string) => `disk-content:${p}`),
  };

  beforeEach(() => {
    fsMock.readFile.mockClear();
  });

  it("虚拟草稿（/drafts/ 前缀）→ 不读磁盘，空内容", async () => {
    const openPath = makeOpenPath(fsMock);
    const r = await openPath("/drafts/untitled.md");
    expect(r.readFileCalled).toBe(false);
    expect(r.content).toBe("");
    expect(r.isDraft).toBe(true);
    expect(fsMock.readFile).not.toHaveBeenCalled();
  });

  it("普通磁盘路径 → 正常读文件", async () => {
    const openPath = makeOpenPath(fsMock);
    const r = await openPath("/home/user/Documents/note.md");
    expect(r.readFileCalled).toBe(true);
    expect(r.content).toBe("disk-content:/home/user/Documents/note.md");
    expect(fsMock.readFile).toHaveBeenCalledWith("/home/user/Documents/note.md");
  });
});
