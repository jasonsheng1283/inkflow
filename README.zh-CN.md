# ✒️ Inkflow

> **AI 时代的 Typora** —— 本地优先、AI 内生的 Markdown 编辑器，支持 Web 与 Windows 双端。

[![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-orange)](LICENSE)
[![Release](https://img.shields.io/github/v/release/jasonsheng1283/inkflow?label=release)](https://github.com/jasonsheng1283/inkflow/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/jasonsheng1283/inkflow/ci.yml?branch=main&label=CI)](https://github.com/jasonsheng1283/inkflow/actions)
[![tests](https://img.shields.io/badge/tests-36%20passing-brightgreen)]()
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)]()
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8D8?logo=tauri&logoColor=white)]()
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)]()

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

**像写 Word 一样写 Markdown。让 AI 成为你的笔——而不是侧边栏里的聊天框。**

Inkflow 是一款跨平台 Markdown 编辑器，同一套编辑内核同时运行在 **Web 和 Windows** 上。你的文档就是磁盘上的普通 `.md` 文件——没有云锁定、没有专有格式、不需要账号。AI 内生于编辑流程：选中文字，按 `Ctrl+K`，获得可 diff、可撤销的内联改写。

![Inkflow 主界面](screenshots/editor-preview.jpg)

---

## ✨ 为什么选 Inkflow？

| | |
|---|---|
| 🖋️ **三态视图** | 每个块级元素（Markdown 源码、Mermaid 图表、表格、公式……）都支持 `源码 \| 分屏 \| 预览` —— 按块切换，永不迷失。 |
| 🪄 **AI 魔法笔** | *AI 是笔，不是对话。* 选中 → `Ctrl+K` → 润色 / 改写 / 扩写 / 翻译 → 内联提案 → diff → 撤销。 |
| 🔒 **本地优先 + BYOK** | 文件以纯 Markdown 存在你的磁盘上。AI 密钥归你所有——内容只发送给你指定的端点。 |
| 🖥️ 🌐 **一套内核，双端运行** | 同一套编辑内核，浏览器里能跑，原生 Windows 应用（Tauri）也能跑。 |
| 📦 **语法原生支持** | 脚注、任务列表、表格、删除线、KaTeX 公式、Mermaid 图表——全部内置，无需插件。 |

## 🆚 Inkflow vs 竞品

基于对当前市场格局的缝隙分析——**「AI 原生的 Markdown 编辑器」目前无人占据**：

| | **Inkflow** | Typora | Mark Text | Obsidian | Notion |
|---|---|---|---|---|---|
| 所见即所得编辑 | ✅ | ✅ | ✅ | ⚠️ | ⚠️ |
| **AI 内生编辑**（内联，非聊天框） | ✅ | ❌ | ❌ | 仅插件 | 外挂式 |
| 本地优先纯 `.md` 文件 | ✅ | ✅ | ✅ | ✅ | ❌ |
| Web 版，同一套内核 | ✅ | ❌ | ❌ | ❌ | ✅ |
| 开源 | ✅ AGPL-3.0 | ❌ | ✅ | ❌ | ❌ |
| 无账号 / 无云锁定 | ✅ | ✅ | ✅ | ✅ | ❌ |

## 📸 界面预览

| 分屏视图（渲染+源码） | 预览视图（所见即所得） |
|---|---|
| ![分屏视图](screenshots/editor-split.jpg) | ![预览视图](screenshots/editor-preview.jpg) |

![AI 对话侧边栏](screenshots/ai-chat.jpg)

## 🚀 快速开始

需要 [Node.js](https://nodejs.org/) ≥ 22。

```bash
npm install        # 安装依赖
npm run dev        # 浏览器里运行 Web 版
npm run tauri dev  # 运行 Windows 桌面版（开发模式，需要 Rust/Tauri 工具链）
```

## 🛠️ 构建与打包

```bash
npm run build        # 仅 Web 产物
npm run tauri build  # Windows 安装包（NSIS/MSI）
```

桌面端构建需要 [Tauri 前置依赖](https://tauri.app/start/prerequisites/)（Rust 工具链 + Windows 平台相关依赖）。

## 🤖 AI 功能（BYOK）

**Bring Your Own Key（自带密钥）。** 在设置面板填写 `baseUrl`、`apiKey`、`model` 三项——你的内容只发送给你选择的端点。AI 提供商连接层独立于本仓库分发；本仓库提供稳定的适配器接口，任何 provider 都可以接入。

AI 连接层在 `src/lib/ai.ts`：

- **协议** — OpenAI 兼容的流式 `chat/completions`。OpenAI、DeepSeek、本地 vLLM/Ollama 以及任何兼容该协议的服务都可用。
- **扩展** — 实现 `streamChat` 的等价能力或直接复用兼容端点；对不兼容的服务，欢迎提 issue 讨论新的适配器接口（边界说明见 [CONTRIBUTING](CONTRIBUTING.md)）。

## 🗺️ 路线图与状态

核心编辑器（R1）已发布并开源。下一步：**AI 信任机制**（建议型修改、diff 可视化、一键还原）与**发布闭环付费验证**（验证用户是否愿为「省事」付费）。见 [ROADMAP](ROADMAP.md)。

## 🤝 贡献与安全

欢迎对编辑器核心贡献代码——见 [CONTRIBUTING](CONTRIBUTING.md) 了解本仓库接受什么（以及刻意不接受什么：AI 提供商实现、发布闭环、付费逻辑）。发现漏洞？通过 [SECURITY](SECURITY.md) 私密报告——绝不要发公开 issue。

## 📜 许可证

[AGPL-3.0](LICENSE)。AI 提供商连接层与发布适配器是独立组件，以不同条款分发。商业使用（闭源分发、嵌入商业产品）请联系 <jasonsheng1283@gmail.com>。
