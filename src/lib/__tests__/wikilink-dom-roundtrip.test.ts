import { describe, expect, it } from "vitest";
import { Editor, rootCtx, defaultValueCtx, parserCtx, serializerCtx } from "@milkdown/kit/core";
import { nord } from "@milkdown/theme-nord";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { listener, listenerCtx } from "@milkdown/plugin-listener";
import type { MilkdownPlugin } from "@milkdown/ctx";
import { wikilinkPlugins, applyBulletFix } from "../wikilink-plugin";
import { stripTrailingNl, resolveWikiTarget, wikiTargetOf, wikiLabelOf, extractWikiLinks } from "../vault";

/** 任务卡 5.1 硬验收用例矩阵（≥3 个 [[ ]] 用例 + 中文 + alias + 嵌套 + 列表/引用结构） */
const FIXTURE_VAULT_FILES: Record<string, string> = {
  "index.md": "# Vault Index\n\nSee [[Target Page]] here. And [[中文笔记]] too.\n",
  "notes/中文笔记.md": "# 中文笔记\n\nLink [[Target|别名]] works.\n\n- item one [[Wiki Link]]\n- item two\n\n> quote [[Quoted]]\n",
  "notes/deep/Nested Page.md": "Text with [[Nested/Path Page]] inside.\n\nSecond paragraph [[Another]].\n",
  "plain.md": "# Plain\n\nNo wiki links at all. **bold** and `code`.\n",
};

async function roundtripViaEditor(md: string): Promise<string> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const ed = Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, host);
      ctx.set(defaultValueCtx, md);
      ctx.get(listenerCtx).markdownUpdated(() => {});
      applyBulletFix(ctx);
    })
    .use(nord as unknown as MilkdownPlugin)
    .use(commonmark)
    .use(gfm)
    .use(listener)
    .use(wikilinkPlugins);
  await ed.create();
  let out = "";
  await ed.action((ctx) => {
    out = ctx.get(serializerCtx)(ctx.get(parserCtx)(md));
  });
  await ed.destroy();
  host.remove();
  return out;
}

describe("任务卡 5.1 硬验收内核：fixture vault 往返字节一致", () => {
  for (const [name, content] of Object.entries(FIXTURE_VAULT_FILES)) {
    it(`roundtrip verbatim: ${name}`, async () => {
      const out = await roundtripViaEditor(content);
      // 编辑器内核往返保真（保存守门在此之上保证「仅尾换行差→写原文」的磁盘字节一致）
      expect(stripTrailingNl(out)).toBe(stripTrailingNl(content));
    });
  }
});

describe("保存守门：stripTrailingNl 归一化", () => {
  it("treats trailing-newline-only diff as unedited", () => {
    const original = "# Title\n\n[[Link]] body text.";
    const serialized = original + "\n"; // remark 恒补尾换行
    expect(stripTrailingNl(serialized)).toBe(stripTrailingNl(original));
  });

  it("real edits do NOT match original", () => {
    const original = "original body";
    const edited = "edited body";
    expect(stripTrailingNl(edited)).not.toBe(stripTrailingNl(original));
  });
});

describe("wikilink 目标解析（产品决策 边界）", () => {
  const docs = [
    { path: "vault/index.md", name: "index.md" },
    { path: "vault/notes/中文笔记.md", name: "中文笔记.md" },
    { path: "vault/n/Page.md", name: "Page.md" },
  ];
  it("hit opens, miss returns null", () => {
    expect(resolveWikiTarget("中文笔记", docs)).toBe("vault/notes/中文笔记.md");
    expect(resolveWikiTarget("Ghost Page", docs)).toBeNull(); // 未命中 → 提示，不创建
  });
  it("alias split keeps target intact", () => {
    expect(wikiTargetOf("Target|别名")).toBe("Target");
    expect(wikiLabelOf("Target|别名")).toBe("别名");
    expect(extractWikiLinks("a [[One]] b [[Two|别名]]")).toEqual(["One", "Two|别名"]);
  });
});
