import { describe, expect, it } from "vitest";
import {
  classifyDropFiles,
  classifyDropPaths,
  fileNameFromPath,
  isMarkdownFileName,
} from "./file-drop";

describe("file-drop", () => {
  it("detects markdown extensions", () => {
    expect(isMarkdownFileName("a.md")).toBe(true);
    expect(isMarkdownFileName("a.markdown")).toBe(true);
    expect(isMarkdownFileName("notes.TXT")).toBe(true);
    expect(isMarkdownFileName("a.png")).toBe(false);
  });

  it("classifies paths", () => {
    const r = classifyDropPaths([
      "C:\\docs\\a.md",
      "/tmp/b.png",
      "D:/x/readme.markdown",
    ]);
    expect(r.markdown).toEqual(["C:\\docs\\a.md", "D:/x/readme.markdown"]);
    expect(r.other).toEqual(["/tmp/b.png"]);
  });

  it("classifies File list by name", () => {
    const r = classifyDropFiles([
      new File([""], "ok.md"),
      new File([""], "no.jpg"),
    ]);
    expect(r.markdown.map((f) => f.name)).toEqual(["ok.md"]);
    expect(r.other.map((f) => f.name)).toEqual(["no.jpg"]);
  });

  it("fileNameFromPath", () => {
    expect(fileNameFromPath("a/b/c.md")).toBe("c.md");
  });
});
