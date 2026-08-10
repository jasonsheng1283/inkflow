# ✒️ Inkflow

> **The Typora of the AI era** — a local-first, AI-native Markdown editor for Web & Windows.

[![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-orange)](LICENSE)
[![Release](https://img.shields.io/github/v/release/jasonsheng1283/inkflow?label=release)](https://github.com/jasonsheng1283/inkflow/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/jasonsheng1283/inkflow/ci.yml?branch=main&label=CI)](https://github.com/jasonsheng1283/inkflow/actions)
[![tests](https://img.shields.io/badge/tests-36%20passing-brightgreen)]()
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)]()
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8D8?logo=tauri&logoColor=white)]()
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)]()

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

**Write Markdown the way you write in Word. Let AI be your pen — not a chatbot in a sidebar.**

Inkflow is a cross-platform Markdown editor with one core running on **Web and Windows**. Your documents are plain `.md` files on your own disk — no cloud lock-in, no proprietary format, no account required. AI lives *inside* the editing flow: select text, press `Ctrl+K`, and get an inline rewrite you can diff and undo.

![Inkflow main interface](screenshots/editor-preview.jpg)

---

## ✨ Why Inkflow?

| | |
|---|---|
| 🖋️ **Three-state views** | Every block (Markdown source, Mermaid diagram, table, math…) supports `source \| split \| preview` — switch per block, never get lost. |
| 🪄 **AI Magic Pen** | *AI is a pen, not a conversation.* Select → `Ctrl+K` → polish / rewrite / expand / translate → inline proposal → diff → undo. |
| 🔒 **Local-first, BYOK** | Files live on your disk as plain Markdown. AI keys stay yours — content is only sent to the endpoint you specify. |
| 🖥️ 🌐 **One core, two platforms** | The same editing core runs in the browser and as a native Windows app (Tauri). |
| 📦 **Rich syntax, native** | Footnotes, task lists, tables, strikethrough, KaTeX math, and Mermaid diagrams — all built in, no plugins. |

## 🆚 Inkflow vs. the field

Built from a gap analysis of the current landscape — nobody owns *AI-native Markdown editing* yet:

| | **Inkflow** | Typora | Mark Text | Obsidian | Notion |
|---|---|---|---|---|---|
| WYSIWYG editing | ✅ | ✅ | ✅ | ⚠️ | ⚠️ |
| **AI-native editing** (inline, not chatbot) | ✅ | ❌ | ❌ | plugin only | add-on |
| Local-first plain `.md` files | ✅ | ✅ | ✅ | ✅ | ❌ |
| Web version, same core | ✅ | ❌ | ❌ | ❌ | ✅ |
| Open source | ✅ AGPL-3.0 | ❌ | ✅ | ❌ | ❌ |
| No account / no cloud lock-in | ✅ | ✅ | ✅ | ✅ | ❌ |

## 📸 Screenshots

| Split view (render + source) | Preview view (WYSIWYG) |
|---|---|
| ![Split view](screenshots/editor-split.jpg) | ![Preview view](screenshots/editor-preview.jpg) |

![AI chat sidebar](screenshots/ai-chat.jpg)

## 🚀 Quick start

Requires [Node.js](https://nodejs.org/) ≥ 22.

```bash
npm install        # install dependencies
npm run dev        # run the Web version in your browser
npm run tauri dev  # run the Windows desktop app (dev mode, needs Rust/Tauri toolchain)
```

## 🛠️ Build & package

```bash
npm run build        # Web build only
npm run tauri build  # Windows installer (NSIS/MSI)
```

Desktop builds require the [Tauri prerequisites](https://tauri.app/start/prerequisites/) (Rust toolchain + Windows platform dependencies).

## 🤖 AI features (BYOK)

**Bring Your Own Key.** Configure `baseUrl`, `apiKey`, and `model` in the settings panel — your content is only ever sent to the endpoint you choose. The AI provider connection layer ships separately from this repo; this tree provides a stable adapter interface so any provider can plug in.

The AI connection layer lives in `src/lib/ai.ts`:

- **Protocol** — OpenAI-compatible streaming `chat/completions`. Works with OpenAI, DeepSeek, local vLLM/Ollama, and anything else that speaks it.
- **Extending** — Implement an equivalent of `streamChat` or reuse the compatible endpoint; for non-compatible services, open an issue to propose a new adapter interface (see the boundary notes in [CONTRIBUTING](CONTRIBUTING.md)).

## 🗺️ Roadmap & status

The core editor (R1) is shipped and open source. Next: **AI trust mechanics** (suggestion-first edits, diff visualization, one-click revert) and **publish pipeline monetization** (validating whether users pay for convenience). See [ROADMAP](ROADMAP.md).

## 🤝 Contributing & security

Contributions to the editor core are welcome — see [CONTRIBUTING](CONTRIBUTING.md) for what this repo accepts (and what it deliberately does not: AI provider implementations, the publishing pipeline, payment logic). Found a vulnerability? Report privately via [SECURITY](SECURITY.md) — never in a public issue.

## 📜 License

[AGPL-3.0](LICENSE). The AI provider connection layer and publishing adapters are separate components distributed under different terms. For commercial use (closed-source distribution, embedding in commercial products), contact <jasonsheng1283@gmail.com>.
