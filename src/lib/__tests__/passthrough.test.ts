import { describe, expect, it } from "vitest";
import { passthroughRebuild } from "../passthrough";

// 产品决策 终审确认项场景：用户编辑 A 段，B 段没碰 → B 段字节保真
const ORIGINAL = [
  "# 我的笔记",
  "",
  "_emphasis_ 这段没碰过。",
  "",
  "行尾双空格硬换行  ",
  "下一行内容。",
  "",
  "- 列表 A [[Wiki]]",
  "- 列表 B",
  "",
  "## 尾段",
  "",
  "结语 [[中文笔记|笔记]]。",
  "",
].join("\n");

// 序列化产物模拟：A 段（"## 尾段"改成了"## 尾段！改了"）+ remark normalize（_ → *、双空格 → 反斜杠）
const SERIALIZED = [
  "# 我的笔记",
  "",
  "*emphasis* 这段没碰过。", // normalize 污染（用户没碰这块）
  "",
  "行尾双空格硬换行\\", // normalize 污染（双空格被换成反斜杠）
  "下一行内容。",
  "",
  "- 列表 A [[Wiki]]",
  "- 列表 B",
  "",
  "## 尾段！改了", // 用户真编辑的块
  "",
  "结语 [[中文笔记|笔记]]。",
].join("\n"); // 尾换行被 remark 吃掉一层的形态

describe("块级透传（产品决策 终审 A 档修复）", () => {
  it("未编辑块保真：_emphasis_ 不变、行尾双空格不变", () => {
    const out = passthroughRebuild(ORIGINAL, SERIALIZED);
    expect(out).toContain("_emphasis_ 这段没碰过。"); // B 段字节保真
    expect(out).toContain("行尾双空格硬换行  \n下一行内容。"); // 双空格保真
    expect(out).toContain("## 尾段！改了"); // 用户编辑生效
    expect(out).toContain("结语 [[中文笔记|笔记]]。"); // 未碰的 wikilink 块也保真
    expect(out).not.toContain("*emphasis*"); // 污染被挡回
    expect(out).not.toContain("硬换行\\"); // 反斜杠污染被挡回
  });

  it("整篇未编辑 → 恒等回到原文（守门第一层的强化版）", () => {
    const out = passthroughRebuild(ORIGINAL, SERIALIZED.replace("## 尾段！改了", "## 尾段"));
    // 全部块指纹对上 → 全部走原文切片 → 除空白归一外逐字节=原文
    expect(out).toBe(ORIGINAL);
  });

  it("新增块追加、被删除块移除", () => {
    const withNew = SERIALIZED.replace("## 尾段！改了", "## 尾段！改了\n\n新增的一段内容。");
    const out = passthroughRebuild(ORIGINAL, withNew);
    expect(out).toContain("新增的一段内容。"); // 新增块进入
    expect(out).toContain("_emphasis_ 这段没碰过。"); // 其余块仍保真
  });

  it("删除中间块：其余块保真", () => {
    const deleted = [
      "# 我的笔记",
      "",
      "行尾双空格硬换行\\",
      "下一行内容。",
      "",
      "- 列表 A [[Wiki]]",
      "- 列表 B",
      "",
      "## 尾段",
      "",
      "结语 [[中文笔记|笔记]]。",
    ].join("\n"); // _emphasis_ 段被用户删除
    const out = passthroughRebuild(ORIGINAL, deleted);
    expect(out).not.toContain("_emphasis_"); // 删除生效
    expect(out).toContain("行尾双空格硬换行  "); // 其余块保真
    expect(out).toContain("结语 [[中文笔记|笔记]]。");
  });

  it("空原文 → 直接序列化结果", () => {
    expect(passthroughRebuild("", "new content\n")).toBe("new content\n");
  });

  it("全部重排（无对齐）→ 全用序列化", () => {
    expect(passthroughRebuild("旧文", "完全不同的新文")).toBe("完全不同的新文");
  });
});
