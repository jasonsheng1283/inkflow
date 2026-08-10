# ✒️ Inkflow

> **AI 時代の Typora** —— ローカルファースト、AI ネイティブの Markdown エディタ（Web & Windows）。

[![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-orange)](LICENSE)
[![Release](https://img.shields.io/github/v/release/jasonsheng1283/inkflow?label=release)](https://github.com/jasonsheng1283/inkflow/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/jasonsheng1283/inkflow/ci.yml?branch=main&label=CI)](https://github.com/jasonsheng1283/inkflow/actions)
[![tests](https://img.shields.io/badge/tests-36%20passing-brightgreen)]()
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)]()
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8D8?logo=tauri&logoColor=white)]()
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)]()

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

**Word のように Markdown を書く。AI をペンに——サイドバーのチャットボットではなく。**

Inkflow はクロスプラットフォームの Markdown エディタで、**Web と Windows** で同じ編集コアを共有します。ドキュメントはディスク上の普通の `.md` ファイル——クラウドへのロックインも、独自フォーマットも、アカウントも不要です。AI は編集フローに内蔵されています：テキストを選択して `Ctrl+K` を押すと、diff 確認・元に戻せるインライン書き換えが得られます。

![Inkflow メイン画面](screenshots/editor-preview.jpg)

---

## ✨ Inkflow を選ぶ理由

| | |
|---|---|
| 🖋️ **三状態ビュー** | すべてのブロック要素（Markdown ソース、Mermaid 図、表、数式……）が `ソース \| スプリット \| プレビュー` をサポート。ブロック単位で切り替え、迷子になりません。 |
| 🪄 **AI マジックペン** | *AI はペンであり、会話ではありません。* 選択 → `Ctrl+K` → 推敲 / 書き換え / 拡張 / 翻訳 → インライン提案 → diff → 元に戻す。 |
| 🔒 **ローカルファースト + BYOK** | ファイルはディスク上のプレーンな Markdown。AI キーはあなたのもの——コンテンツは指定したエンドポイントにのみ送信されます。 |
| 🖥️ 🌐 **1 つのコア、2 つのプラットフォーム** | 同じ編集コアがブラウザでもネイティブ Windows アプリ（Tauri）でも動作します。 |
| 📦 **豊富な構文、ネイティブ対応** | 脚注、タスクリスト、表、取り消し線、KaTeX 数式、Mermaid 図——すべて組み込み、プラグイン不要。 |

## 🆚 Inkflow vs 既存エディタ

現在の市場の隙間分析に基づく——**「AI ネイティブな Markdown エディタ」はまだ誰も占有していません**：

| | **Inkflow** | Typora | Mark Text | Obsidian | Notion |
|---|---|---|---|---|---|
| WYSIWYG 編集 | ✅ | ✅ | ✅ | ⚠️ | ⚠️ |
| **AI ネイティブ編集**（インライン、チャットボットではない） | ✅ | ❌ | ❌ | プラグインのみ | アドオン |
| ローカルファーストの `.md` ファイル | ✅ | ✅ | ✅ | ✅ | ❌ |
| Web 版、同じコア | ✅ | ❌ | ❌ | ❌ | ✅ |
| オープンソース | ✅ AGPL-3.0 | ❌ | ✅ | ❌ | ❌ |
| アカウント不要 / クラウドロックインなし | ✅ | ✅ | ✅ | ✅ | ❌ |

## 📸 スクリーンショット

| スプリットビュー（レンダリング+ソース） | プレビュービュー（WYSIWYG） |
|---|---|
| ![スプリットビュー](screenshots/editor-split.jpg) | ![プレビュービュー](screenshots/editor-preview.jpg) |

![AI チャットサイドバー](screenshots/ai-chat.jpg)

## 🚀 クイックスタート

[Node.js](https://nodejs.org/) ≥ 22 が必要です。

```bash
npm install        # 依存関係をインストール
npm run dev        # Web 版をブラウザで起動
npm run tauri dev  # Windows デスクトップ版を起動（開発モード、Rust/Tauri ツールチェーンが必要）
```

## 🛠️ ビルドとパッケージ

```bash
npm run build        # Web 版のみビルド
npm run tauri build  # Windows インストーラ（NSIS/MSI）
```

デスクトップ版のビルドには [Tauri の前提条件](https://tauri.app/start/prerequisites/)（Rust ツールチェーン + Windows プラットフォーム依存）が必要です。

## 🤖 AI 機能（BYOK）

**Bring Your Own Key。** 設定パネルで `baseUrl`、`apiKey`、`model` を入力するだけ——コンテンツは選択したエンドポイントにのみ送信されます。AI プロバイダ接続層はこのリポジトリとは別に配布され、本リポジトリは安定したアダプタインターフェースを提供します。

AI 接続層は `src/lib/ai.ts` にあります：

- **プロトコル** — OpenAI 互換のストリーミング `chat/completions`。OpenAI、DeepSeek、ローカルの vLLM/Ollama、その他このプロトコルに対応するサービスで動作します。
- **拡張** — `streamChat` と同等の実装を行うか、互換エンドポイントを再利用してください。非対応サービスの場合は、新しいアダプタインターフェースの提案として issue を立ててください（境界の説明は [CONTRIBUTING](CONTRIBUTING.md) を参照）。

## 🗺️ ロードマップとステータス

コアエディタ（R1）はリリース済みでオープンソース化されています。次は **AI 信頼メカニズム**（提案優先の編集、diff の可視化、ワンクリックで元に戻す）と **公開パイプラインの収益化検証**（「手間の省略」への支払い意思を検証）。[ROADMAP](ROADMAP.md) を参照。

## 🤝 コントリビュートとセキュリティ

コアエディタへの貢献を歓迎します——本リポジトリが受け付けるもの（そして意図的に受け付けないもの：AI プロバイダ実装、公開パイプライン、決済ロジック）については [CONTRIBUTING](CONTRIBUTING.md) を参照。脆弱性を発見した場合は [SECURITY](SECURITY.md) に従ってプライベートに報告してください——公開 issue では絶対に報告しないでください。

## 📜 ライセンス

[AGPL-3.0](LICENSE)。AI プロバイダ接続層と公開アダプタは独立したコンポーネントであり、異なる条件で配布されます。商用利用（クローズドソースでの配布、商用製品への組み込み）については <jasonsheng1283@gmail.com> までお問い合わせください。
