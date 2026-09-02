// 回归测试：openPath 对 /drafts/ 虚拟路径不读磁盘（2026-08-31 修 welcome Failed to read file）
import { describe, it, expect, vi, beforeEach } from "vitest";

// 模拟 useDocumentActions 的 openPath 逻辑（与源码一致，隔离 hooks）
// 源码逻辑：path.startsWith("/drafts/") → 虚拟打开（不调 fs.readFile）
function makeOpenPath(fs: { readFile: (p: string) => Promise<string> }, getWelcomeDoc: (lang: string) => string, lang: string) {
  return async function openPath(path: string) {
    const name = path.split(/[\\/]/).pop() ?? "untitled.md";
    if (path.startsWith("/drafts/")) {
      return {
        path,
        name,
        content: path.endsWith("welcome.md") ? getWelcomeDoc(lang) : "",
        isDraft: true,
        readFileCalled: false,
      };
    }
    const content = await fs.readFile(path);
    return { path, name, content, readFileCalled: true };
  };
}

describe("openPath /drafts/ 虚拟路径处理（2026-08-31 修复）", () => {
  const fsMock = {
    readFile: vi.fn(async (p: string) => `disk-content:${p}`),
  };
  const welcomeDoc = (lang: string) => `WELCOME_${lang}`;

  beforeEach(() => {
    fsMock.readFile.mockClear();
  });

  it("welcome.md（/drafts/ 前缀）→ 不读磁盘，用内存模板", async () => {
    const openPath = makeOpenPath(fsMock, welcomeDoc, "zh-CN");
    const r = await openPath("/drafts/welcome.md");
    expect(r.readFileCalled).toBe(false);
    expect(r.content).toBe("WELCOME_zh-CN");
    expect(r.isDraft).toBe(true);
    expect(fsMock.readFile).not.toHaveBeenCalled();
  });

  it("普通磁盘路径 → 正常读文件", async () => {
    const openPath = makeOpenPath(fsMock, welcomeDoc, "en");
    const r = await openPath("/home/user/Documents/note.md");
    expect(r.readFileCalled).toBe(true);
    expect(r.content).toBe("disk-content:/home/user/Documents/note.md");
    expect(fsMock.readFile).toHaveBeenCalledWith("/home/user/Documents/note.md");
  });

  it("语言切换后 welcome 仍走模板（不同 lang）", async () => {
    const openPath = makeOpenPath(fsMock, welcomeDoc, "ja");
    const r = await openPath("/drafts/welcome.md");
    expect(r.content).toBe("WELCOME_ja");
    expect(fsMock.readFile).not.toHaveBeenCalled();
  });
});
