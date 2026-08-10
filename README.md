# Inkflow

> The Typora of the AI era — a local-first Markdown editor, AI-native.

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

Inkflow is a local-first, cross-platform Markdown editor: the Web version and the Windows desktop version share the same editing core. All your content lives in your own filesystem — no cloud lock-in, no proprietary format. AI is native to the editing flow, not bolted on as a sidebar.

## Screenshots

![Main view (source mode)](screenshots/editor-main.jpg)

| Split view | Preview view |
|---|---|
| ![Split: rendered + source](screenshots/editor-split.jpg) | ![Preview: WYSIWYG](screenshots/editor-preview.jpg) |

## Features

- **Three-state views** — Every block-level element (Markdown source, Mermaid diagrams, etc.) supports `source | split | preview` states, switchable on demand without interference.
- **AI Magic Pen** — AI assistance invoked right where you write: continue, rewrite, explain, polish. Works at the cursor without breaking your flow.
- **One core, two platforms** — Web and Windows desktop (Tauri) share the same editor core; one document, two environments.
- **Local-first** — Your Markdown is just plain files on your disk. No cloud vault lock-in, no non-exportable format.

## Quick start

Requires [Node.js](https://nodejs.org/) ≥ 22.

```bash
npm install

# Run the Web version in your browser
npm run dev

# Run the Windows desktop app (development mode, needs Rust/Tauri toolchain)
npm run tauri dev
```

## Build

```bash
# Web build only
npm run build

# Windows desktop installer (NSIS/MSI)
npm run tauri build
```

Desktop builds require the [Tauri prerequisites](https://tauri.app/start/prerequisites/) (Rust toolchain + Windows platform dependencies).

## AI features (BYOK)

Inkflow's AI features are **BYOK (Bring Your Own Key)**: you configure your own API key, and your content is only ever sent to the endpoint you specify.

The AI provider connection layer is distributed separately and is not part of this source tree. This repository ships a stable adapter interface; any provider adapter implementing it can be loaded dynamically.

![AI chat sidebar](screenshots/ai-chat.jpg)

### Bring your own AI provider

The AI connection layer lives in `src/lib/ai.ts`:

- **Protocol** — OpenAI-compatible streaming `chat/completions`. Any service supporting this protocol (OpenAI, DeepSeek, local vLLM/Ollama, etc.) can be plugged in directly.
- **Configuration** — Fill in `baseUrl`, `apiKey`, and `model` in the settings panel (Web: key stored in browser sessionStorage; Desktop: kept in the system keychain, never written to disk in plain text).
- **Adding a new provider** — Implement an equivalent of `streamChat` or reuse the OpenAI-compatible endpoint directly. If your target service does not speak this protocol, feel free to open an issue to discuss a new adapter interface (see the boundary notes in [CONTRIBUTING](CONTRIBUTING.md)).

## License

The code is licensed under [AGPL-3.0](LICENSE).

Note: the AI provider connection layer and the publishing adapters are separate components distributed under different terms. For commercial use (closed-source distribution, embedding in commercial services, etc.), contact <jasonsheng1283@gmail.com> for a commercial license.
