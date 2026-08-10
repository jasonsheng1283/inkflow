# Inkflow

> AI 时代的 Typora —— 本地优先的 Markdown 编辑器，AI 原生。

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

Inkflow 是一款本地优先的跨平台 Markdown 编辑器：Web 端与 Windows 桌面端共享同一套编辑内核；所有内容保存在你自己的文件系统里，不锁定任何云服务。AI 能力内生于编辑流程，而非外挂在一个侧边栏。

## 界面预览

![主界面（源码模式）](screenshots/editor-main.jpg)

| 分屏视图 | 预览视图 |
|---|---|
| ![分屏：左渲染右源码](screenshots/editor-split.jpg) | ![预览：所见即所得](screenshots/editor-preview.jpg) |

## 特性

- **三态视图**：所有块级元素（Markdown 源码、Mermaid 图表等）都支持 `源码 | 分屏 | 预览` 三种状态，按需切换，互不干扰。
- **AI 魔法笔**：写作过程中随时调起的 AI 辅助 —— 续写、改写、解释、润色，直接在光标处工作，不打断流。
- **双端一套内核**：Web 与 Windows 桌面（Tauri）共享编辑器核心，同一份文档两种环境。
- **本地优先**：你的 Markdown 就是普通文件，存在你的磁盘上。没有云端仓库锁，没有不可导出的格式。

## 快速开始

需要 [Node.js](https://nodejs.org/) ≥ 22。

```bash
npm install

# 浏览器里跑 Web 版
npm run dev

# 跑 Windows 桌面版（开发模式，需要 Rust/Tauri 工具链）
npm run tauri dev
```

## 构建

```bash
# 仅 Web 产物
npm run build

# Windows 桌面安装包（NSIS/MSI）
npm run tauri build
```

桌面端构建需要 [Tauri 前置依赖](https://tauri.app/start/prerequisites/)（Rust 工具链 + Windows 平台相关依赖）。

## AI 功能（BYOK）

Inkflow 的 AI 功能采用 **BYOK（Bring Your Own Key）**：你配置自己的 API Key，你的内容在调用时只发送给你自己指定的服务。

AI 提供商连接层独立于本仓库分发，不包含在此源码树中。本仓库提供稳定的适配器接口，任何实现该接口的 provider 适配器都可以被动态加载。

![AI 对话侧边栏](screenshots/ai-chat.jpg)

### 接入你自己的 AI provider

AI 连接层在 `src/lib/ai.ts`：

- **协议**：OpenAI 兼容的 `chat/completions` 流式接口。任何支持该协议的服务（OpenAI、DeepSeek、本地 vLLM/Ollama 等）都可以直接接入。
- **配置**：在设置面板填写 `baseUrl`、`apiKey`、`model` 三项即可（Web 端 Key 存于浏览器 sessionStorage，桌面端由系统密钥槽保管，不落盘明文）。
- **扩展新 provider**：实现 `streamChat` 的等价能力或直接复用 OpenAI 兼容端点；如果目标服务不兼容该协议，欢迎提 issue 讨论新的适配器接口（见 [CONTRIBUTING](CONTRIBUTING.md) 的边界说明）。

## 许可证

代码以 [AGPL-3.0](LICENSE) 授权。

注意：AI 提供商连接层及发布适配器是独立组件，以不同条款分发。商业使用（闭源分发、嵌入式商用等）请联系 <jasonsheng1283@gmail.com> 获取商业授权。
