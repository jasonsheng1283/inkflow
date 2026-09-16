import { describe, it, expect } from "vitest";
import { parentDirOf, baseNameOf, tailPath, disambiguateDirLabels } from "./manifest";

describe("manifest 路径解析（f45 分组依据）", () => {
  it("多层父目录归组", () => {
    expect(parentDirOf("/home/user/Documents/note.md")).toBe("/home/user/Documents");
    expect(parentDirOf("/home/user/Hermes/projects/ai-personal-kb/README.md")).toBe(
      "/home/user/Hermes/projects/ai-personal-kb"
    );
    expect(parentDirOf("/a/b/c/file.md")).toBe("/a/b/c");
  });

  it("根级/单层虚拟路径平铺根（drafts 新建/欢迎文件）", () => {
    expect(parentDirOf("/drafts/untitled.md")).toBe("");
    expect(parentDirOf("/drafts/welcome.md")).toBe("");
    expect(parentDirOf("/note.md")).toBe("");
    expect(parentDirOf("note.md")).toBe("");
  });

  it("Windows 风格路径（应走分隔符归一）", () => {
    // 若未来支持反斜杠，需归一化；当前按 / 解析，反斜杠视为文件名一部分
    expect(parentDirOf("C:\\Users\\jason\\note.md")).toBe("");
  });

  it("baseNameOf 取文件名", () => {
    expect(baseNameOf("/home/user/Documents/note.md")).toBe("note.md");
    expect(baseNameOf("/drafts/untitled.md")).toBe("untitled.md");
    expect(baseNameOf("note.md")).toBe("note.md");
  });

  it("tailPath 截取末尾 N 级", () => {
    expect(tailPath("/home/user/Downloads/notes", 2)).toBe("Downloads/notes");
    expect(tailPath("/home/user/Downloads/notes", 1)).toBe("notes");
    expect(tailPath("/home/user/Downloads/notes", 5)).toBe("/home/user/Downloads/notes");
  });

  it("disambiguateDirLabels：末 2 级无撞名直接用短名", () => {
    const dirs = ["/a/one", "/b/two", "/home/user/Hermes/projects/x"];
    const m = disambiguateDirLabels(dirs);
    // tailPath 保留首斜杠：parts 恰好 2 级 → 原样返回
    expect(m.get("/a/one")).toBe("/a/one");
    expect(m.get("/b/two")).toBe("/b/two");
    expect(m.get("/home/user/Hermes/projects/x")).toBe("projects/x");
  });

  it("disambiguateDirLabels：末 2 级撞名逐级加深到可区分", () => {
    const dirs = ["/Users/a/docs/notes", "/Users/b/docs/notes"];
    const m = disambiguateDirLabels(dirs);
    expect(m.get("/Users/a/docs/notes")).toBe("a/docs/notes");
    expect(m.get("/Users/b/docs/notes")).toBe("b/docs/notes");
  });

  it("disambiguateDirLabels：极深同名仍能消歧", () => {
    // 末 2 级同为 z/notes 才会撞名加深
    const dirs = ["/x/y/z/notes", "/p/q/z/notes"];
    const m = disambiguateDirLabels(dirs);
    expect(m.get("/x/y/z/notes")).toBe("y/z/notes");
    expect(m.get("/p/q/z/notes")).toBe("q/z/notes");
  });

  it("disambiguateDirLabels：不同末级不撞名不加深", () => {
    const m = disambiguateDirLabels(["/x/y/z/notes", "/p/q/notes"]);
    expect(m.get("/x/y/z/notes")).toBe("z/notes");
    expect(m.get("/p/q/notes")).toBe("q/notes");
  });
});
