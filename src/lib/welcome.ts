// Inkflow 欢迎文档 — 三语模板（en 默认 / zh-CN / ja）
// 说明：文档是用户资产，初始化后不随 UI 语言切换；新语言的新文档用新模板。
import type { Lang } from "../i18n/dict";

export const WELCOME_MD_EN = `# Welcome to Inkflow

**The Typora of the AI era** — a minimal, local-first, AI-native Markdown editor. No account needed; your words live in plain \`.md\` files on your own disk.

## 1. Write Markdown like Word

WYSIWYG: type **bold**, *italic*, \`inline code\`, [links](https://example.com) — Markdown converts to style automatically. Tables, task lists, footnotes, math formulas, and Mermaid diagrams are all native.

In **Preview**: hover over bold text or links to reveal the \`**\` / \`[]()\` markers; drag \`⋮⋮\` on the left edge of a block or list item to reorder. \`Ctrl+\\\\\` previews the current block's source.

> **Try it**: select the sentence below, press \`Ctrl+B\` for bold, then \`Ctrl+I\` for italic —

Artificial intelligence is changing the way content is created, making writing more efficient — yet few people know how to use it well.

## 2. AI is a pen, not a conversation

- **Select text + \`Ctrl+K\`** — AI Magic Pen: polish / rewrite / expand / translate, edits your text in place
- **\`Ctrl+Shift+K\`** — AI Chat: bound to the current document; attach other documents as context; write replies back to the full document
- All AI calls go straight to your own API Key — **documents are never uploaded to any third-party server**

> **Try it**: select the passage above, press \`Ctrl+K\`, and choose "Polish".

## 3. Shortcuts that match your muscle memory (\`Ctrl+/\` for the full list)

| Shortcut | Function |
|---|---|
| \`Ctrl+K\` | AI Magic Pen (generate / rewrite / polish) |
| \`Ctrl+Shift+K\` | AI Chat |
| \`Ctrl+Shift+B\` | Toggle sidebar |
| \`Ctrl+Shift+O\` | Toggle outline |
| \`Ctrl+S\` | Save |
`;

export const WELCOME_MD_ZH = `# 欢迎使用 Inkflow

**AI 时代的 Typora** —— 极简、本地优先、AI 内生的 Markdown 编辑器。无需账号，你的文字就是磁盘上的 .md 文件。

## 1. 像写 Word 一样写 Markdown

所见即所得：输入 **加粗**、*斜体*、\`行内代码\`、[链接](https://example.com)，Markdown 语法会自动变成样式。表格、任务列表、脚注、数学公式、Mermaid 图表全部原生支持。

切到**预览**后：把光标点进加粗/链接里，会临时露出 \`**\` / \`[]()\` 标记；块或列表项左侧 hover 出 \`⋮⋮\` 可拖拽排序。\`Ctrl+\\\\\` 可预览当前块源码。

> **试一试**：选中下面这句话，按 \`Ctrl+B\` 加粗，再按 \`Ctrl+I\` 斜体——

人工智能正在改变内容创作的方式，它让写作变得更加高效，但是很多人不知道如何正确地使用它。

## 2. AI 是笔，不是对话

- **选中文字 + \`Ctrl+K\`**：AI 魔法笔 —— 润色 / 改写 / 扩写 / 翻译，直接改文字
- **\`Ctrl+Shift+K\`**：AI 对话 —— 绑定当前文档；可「跨文档」附加其他文章作上下文；回复可「写回全文」
- 一切 AI 直连你自己的 API Key，**文档不上传任何第三方服务器**

> **试一试**：选中上面那段话，按 \`Ctrl+K\`，选择「润色」。

## 3. 快捷键符合你的肌肉记忆（Ctrl+/ 随时查看全部）

| 快捷键 | 功能 |
|---|---|
| \`Ctrl+K\` | AI 魔法笔（生成/改写/润色） |
| \`Ctrl+Shift+K\` | AI 对话 |
| \`Ctrl+Shift+B\` | 切换侧边栏 |
| \`Ctrl+Shift+O\` | 切换大纲 |
| \`Ctrl+S\` | 保存 |
`;

export const WELCOME_MD_JA = `# Inkflow へようこそ

**AI 時代の Typora** —— ミニマル、ローカルファースト、AI ネイティブの Markdown エディタ。アカウント不要。あなたの文章はディスク上の .md ファイルです。

## 1. Word のように Markdown を書く

WYSIWYG：**太字**、*斜体*、\`インラインコード\`、[リンク](https://example.com) を入力すると、Markdown が自動的にスタイルへ変換されます。表、タスクリスト、脚注、数式、Mermaid 図はすべて標準対応です。

**プレビュー**では：太字やリンクにカーソルを合わせると \`**\` / \`[]()\` マーカーが一時表示されます。ブロックやリスト項目の左端にホバーして \`⋮⋮\` をドラッグすると並べ替えできます。\`Ctrl+\\\\\` で現在のブロックのソースをプレビューできます。

> **試してみる**：下の文章を選択して \`Ctrl+B\` で太字、\`Ctrl+I\` で斜体にしてみましょう——

人工知能はコンテンツ制作のあり方を変えつつあり、執筆をより効率的にしています。しかし、それを正しく活用する方法を知っている人はまだ多くありません。

## 2. AI はペンであり、会話ではない

- **テキスト選択 + \`Ctrl+K\`** — AI マジックペン：推敲 / 書き換え / 拡張 / 翻訳、その場でテキストを編集
- **\`Ctrl+Shift+K\`** — AI チャット：現在のドキュメントにバインド。他のドキュメントをコンテキストとして追加可能。返信を全文に書き戻せます
- AI 呼び出しはすべてあなた自身の API Key に直接接続 — **ドキュメントが第三者サーバーにアップロードされることはありません**

> **試してみる**：上の文章を選択して \`Ctrl+K\` を押し、「推敲」を選んでみましょう。

## 3. 筋肉記憶に馴染むショートカット（全一覧は \`Ctrl+/\`）

| ショートカット | 機能 |
|---|---|
| \`Ctrl+K\` | AI マジックペン（生成 / 書き換え / 推敲） |
| \`Ctrl+Shift+K\` | AI チャット |
| \`Ctrl+Shift+B\` | サイドバー切替 |
| \`Ctrl+Shift+O\` | アウトライン切替 |
| \`Ctrl+S\` | 保存 |
`;

const welcomeByLang: Record<Lang, string> = {
  en: WELCOME_MD_EN,
  "zh-CN": WELCOME_MD_ZH,
  ja: WELCOME_MD_JA,
};

/** 按语言取欢迎文档模板（默认英文） */
export function getWelcomeDoc(lang: Lang): string {
  return welcomeByLang[lang] ?? WELCOME_MD_EN;
}

/** 兼容旧导出（默认英文） */
export const WELCOME_MD = WELCOME_MD_EN;
