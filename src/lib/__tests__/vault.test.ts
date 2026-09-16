import { describe, expect, it } from "vitest";
import {
  isSkipped,
  walkCollectMd,
  wikiTargetOf,
  wikiLabelOf,
  resolveWikiTarget,
  extractWikiLinks,
} from "../vault";

describe("isSkipped（跳点清单）", () => {
  it("skips hidden dirs/files", () => {
    expect(isSkipped(".obsidian")).toBe(true);
    expect(isSkipped(".trash")).toBe(true);
    expect(isSkipped(".git")).toBe(true);
    expect(isSkipped(".DS_Store")).toBe(true);
    expect(isSkipped("._notes.md")).toBe(true);
    expect(isSkipped(".hidden-dir")).toBe(true);
  });

  it("skips node_modules but keeps normal content", () => {
    expect(isSkipped("node_modules")).toBe(true);
    expect(isSkipped("日记")).toBe(false);
    expect(isSkipped("README.md")).toBe(false);
    expect(isSkipped("中文 笔记.md")).toBe(false);
    expect(isSkipped("Obsidian Notes")).toBe(false);
  });
});

describe("walkCollectMd（全树 md 收集 + 跳点）", () => {
  // 模拟 vault 树：
  // vault/
  //   index.md
  //   日记/2026-09-13.md
  //   .obsidian/workspace.json      ← 跳
  //   .obsidian/plugins/xxx.md      ← 跳（不进入、不读取）
  //   .trash/old.md                 ← 跳
  //   attachments/img.png           ← 非 md 不收
  //   node_modules/pkg/readme.md    ← 跳
  const tree: Record<string, { name: string; path: string; isDir: boolean; mtime?: number }[]> = {
    vault: [
      { name: "index.md", path: "vault/index.md", isDir: false, mtime: 100 },
      { name: "日记", path: "vault/日记", isDir: true },
      { name: ".obsidian", path: "vault/.obsidian", isDir: true },
      { name: ".trash", path: "vault/.trash", isDir: true },
      { name: "attachments", path: "vault/attachments", isDir: true },
      { name: "node_modules", path: "vault/node_modules", isDir: true },
    ],
    "vault/日记": [{ name: "2026-09-13.md", path: "vault/日记/2026-09-13.md", isDir: false, mtime: 200 }],
  };
  const listDir = async (p: string) => tree[p] ?? [];

  it("collects only md outside skip dirs", async () => {
    const got = await walkCollectMd("vault", listDir);
    expect(got.map((g) => g.path).sort()).toEqual(["vault/index.md", "vault/日记/2026-09-13.md"]);
  });

  it("never reads into skipped dirs (no listDir call)", async () => {
    const calls: string[] = [];
    const spy = async (p: string) => {
      calls.push(p);
      return tree[p] ?? [];
    };
    await walkCollectMd("vault", spy);
    expect(calls.some((c) => c.includes(".obsidian") || c.includes(".trash") || c.includes("node_modules"))).toBe(false);
  });

  it("prunes on listDir failure without aborting the tree", async () => {
    const failing = async (p: string) => {
      if (p === "vault/日记") throw new Error("EPERM");
      return tree[p] ?? [];
    };
    const got = await walkCollectMd("vault", failing);
    expect(got.map((g) => g.path)).toEqual(["vault/index.md"]);
  });
});

describe("wikilink 解析", () => {
  it("target/alias split", () => {
    expect(wikiTargetOf("Target Page")).toBe("Target Page");
    expect(wikiTargetOf("Target|Alias")).toBe("Target");
    expect(wikiTargetOf(" 目标页 | 中文别名 ")).toBe("目标页");
    expect(wikiLabelOf("Target|Alias")).toBe("Alias");
    expect(wikiLabelOf("Target")).toBe("Target");
  });

  it("extractWikiLinks finds all", () => {
    const md = "a [[One]] b [[Two|别名]] c [[Nested/Path]]";
    expect(extractWikiLinks(md)).toEqual(["One", "Two|别名", "Nested/Path"]);
  });
});

describe("resolveWikiTarget（产品决策 边界写死）", () => {
  const docs = [
    { path: "vault/index.md", name: "index.md" },
    { path: "vault/日记/中文笔记.md", name: "中文笔记.md" },
    { path: "vault/notes/Deep/Nested Page.md", name: "Nested Page.md" },
    { path: "vault/n/Page.md", name: "Page.md" },
  ];

  it("exact match", () => {
    expect(resolveWikiTarget("index", docs)).toBe("vault/index.md");
    expect(resolveWikiTarget("index.md", docs)).toBe("vault/index.md");
  });

  it("chinese filename match", () => {
    expect(resolveWikiTarget("中文笔记", docs)).toBe("vault/日记/中文笔记.md");
    expect(resolveWikiTarget("中文笔记.md", docs)).toBe("vault/日记/中文笔记.md");
  });

  it("case-insensitive", () => {
    expect(resolveWikiTarget("INDEX", docs)).toBe("vault/index.md");
    expect(resolveWikiTarget("nested page", docs)).toBe("vault/notes/Deep/Nested Page.md");
  });

  it("shortest path wins on multi-hit", () => {
    expect(resolveWikiTarget("Page", docs)).toBe("vault/n/Page.md");
  });

  it("miss returns null (never create)", () => {
    expect(resolveWikiTarget("不存在的页", docs)).toBeNull();
    expect(resolveWikiTarget("", docs)).toBeNull();
  });
});
