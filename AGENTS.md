# AGENTS.md

> 给 AI 编码代理（Cursor / Claude Code / Codex 等）的项目稳定事实层。
> **每次开始任务前，先读 `PROGRESS.md`**（跨工具断点交接，包含当前任务状态与提交年表）。

## 项目定位

本地优先的 Markdown 笔记桌面应用（Web + 桌面双形态）。技术栈：**Tauri 2 + React 19 + Vite 7 + Milkdown v7（ProseMirror）**。核心能力：Markdown 所见即所得编辑、Mermaid 三态（源码/分屏/预览）、块拖拽、标记可见性、AI 跨文档对话与确认后写回。AGPL-3.0 公开仓库；Windows 为当前主开发机，正在适配 macOS。

## 铁律（违反会踩已知的坑，务必遵守）

1. **Milkdown 自定义 NodeView 必须 `ignoreMutation`**——渲染区（预览容器 / SVG 容器 / 工具栏）的 DOM 变化如果不忽略，ProseMirror 会把 DOM 变化写回文档、清空源码。Mermaid 的三个已知坑都是这条的变体：
   - 三态切换时改外层 className / 按钮文案会触发 NodeView 重建，导致源码被清；
   - 往 preview 插入 SVG 不 ignoreMutation 会把 code_block 的源码清掉；
   - 用 DOMParser 插入 SVG 时**禁止删除 `foreignObject`**（flowchart 的文字节点在 FO 里，删了就白屏）。
2. **fs 层有 Windows 路径假设**（反斜杠、盘符等）。凡涉及打开/导入/导出，先收敛 `src/lib/fs.ts` 这一层；**不许在业务代码里散落路径拼接**。
3. **macOS 的渲染引擎是 WKWebView，不是 Chromium（WebView2）**。Milkdown / Mermaid 的任何改动不能拿 Windows 行为推断，必须真机实测（输入法、SVG 渲染边界、DOM 解析行为均有差异）。
4. **发布闭环（PublishPanel 及相关快捷键）已在开源时切除，不要恢复、不要补全**。付费验证 / 商业授权是仓库外的事，不在此仓库实现。

## 架构速览

- 编辑器与 NodeView：`src/components/Editor.tsx`（三态视图与同步滚动）；Mermaid / KaTeX 自定义 NodeView 在 `src/lib/mermaid-plugin.ts`、`src/lib/math-plugin.ts`（NodeView 都需遵守铁律 1）。
- 文件系统抽象：`src/lib/fs.ts`（统一 FsBackend 接口，桌面端走 Tauri 命令，Web 端走 File System Access API）。
- Tauri 侧：`src-tauri/src/lib.rs`（Rust 命令，`get_home_dir` 等）+ `src-tauri/capabilities/default.json`（权限声明）。
- AI 功能入口：`src/lib/ai.ts`（模型配置与流式调用）、`src/lib/ai-http.ts`（桌面/Web 双端请求路由）、`src/lib/ai-writeback.ts`（**确认后写回全文——涉及文档定位，改动前先读它**）、`src/lib/ai-cross-doc.ts`（跨文档上下文）。UI 在 `src/components/AiSidebar.tsx`。
- 本地持久化：localStorage（`inkflow.*.v1` 系列 key）；**每台机器独立，无同步机制**。

## 构建与验证

- 开发：`npm install && npm run tauri dev`（首次构建 Rust 依赖较慢）。
- **改动后必过四项冒烟**（防回归）：① 空态提示 ② 打开/导入合并 ③ 导出另存为 ④ Mermaid 三态（源码/分屏/预览）。
- 类型检查：`npm run build`（tsc && vite build）。
