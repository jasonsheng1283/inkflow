# Inkflow

> AI 時代の Typora —— ローカルファーストの Markdown エディタ、AI ネイティブ。

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

Inkflow はローカルファーストのクロスプラットフォーム Markdown エディタです。Web 版と Windows デスクトップ版は同じ編集コアを共有し、すべてのコンテンツは自分のファイルシステムに保存されます。クラウドへのロックインも、独自フォーマットへの閉じ込めもありません。AI はサイドバーに外付けされるのではなく、編集フローに内蔵されています。

## スクリーンショット

![メイン画面（ソースモード）](screenshots/editor-main.jpg)

| スプリットビュー | プレビュー |
|---|---|
| ![スプリット：レンダリング+ソース](screenshots/editor-split.jpg) | ![プレビュー：WYSIWYG](screenshots/editor-preview.jpg) |

## 特徴

- **三状態ビュー** — Markdown ソース、Mermaid 図など、すべてのブロック要素が `ソース | スプリット | プレビュー` の 3 状態をサポート。必要に応じて切り替えられ、互いに干渉しません。
- **AI マジックペン** — 執筆中にいつでも呼び出せる AI アシスタント。続きを書く・書き換え・説明・推敲を、カーソル位置で直接実行し、執筆の流れを遮りません。
- **1 つのコア、2 つのプラットフォーム** — Web 版と Windows デスクトップ版（Tauri）が同じ編集コアを共有。1 つのドキュメントを 2 つの環境で利用できます。
- **ローカルファースト** — あなたの Markdown はディスク上の普通のファイルです。クラウド保管庫によるロックインも、エクスポート不能な形式もありません。

## クイックスタート

[Node.js](https://nodejs.org/) ≥ 22 が必要です。

```bash
npm install

# Web 版をブラウザで起動
npm run dev

# Windows デスクトップ版を起動（開発モード、Rust/Tauri ツールチェーンが必要）
npm run tauri dev
```

## ビルド

```bash
# Web 版のみビルド
npm run build

# Windows デスクトップ用インストーラ（NSIS/MSI）
npm run tauri build
```

デスクトップ版のビルドには [Tauri の前提条件](https://tauri.app/start/prerequisites/)（Rust ツールチェーン + Windows プラットフォーム依存）が必要です。

## AI 機能（BYOK）

Inkflow の AI 機能は **BYOK（Bring Your Own Key）** 方式です。自分で API キーを設定し、コンテンツは自分が指定したエンドポイントにのみ送信されます。

AI プロバイダ接続層は別途配布されており、このソースツリーには含まれません。本リポジトリは安定したアダプタインターフェースを提供しており、このインターフェースを実装するプロバイダアダプタは動的に読み込むことができます。

![AI チャットサイドバー](screenshots/ai-chat.jpg)

### 自分で AI プロバイダを接続する

AI 接続層は `src/lib/ai.ts` にあります：

- **プロトコル** — OpenAI 互換のストリーミング `chat/completions`。このプロトコルをサポートするサービス（OpenAI、DeepSeek、ローカルの vLLM/Ollama など）はそのまま接続できます。
- **設定** — 設定パネルで `baseUrl`、`apiKey`、`model` の 3 項目を入力するだけです（Web 版はブラウザの sessionStorage、デスクトップ版はシステムのキーチェーンに保管され、平文でディスクに書き込まれることはありません）。
- **新しいプロバイダを追加する** — `streamChat` と同等の実装を行うか、OpenAI 互換エンドポイントをそのまま利用してください。対象サービスがこのプロトコルに対応していない場合は、新しいアダプタインターフェースの提案として issue を立ててください（[CONTRIBUTING](CONTRIBUTING.md) の境界の説明を参照）。

## ライセンス

コードは [AGPL-3.0](LICENSE) でライセンスされています。

注意：AI プロバイダ接続層と公開アダプタは独立したコンポーネントであり、異なる条件で配布されます。商用利用（クローズドソースでの配布、商用サービスへの組み込みなど）については、<jasonsheng1283@gmail.com> まで商用ライセンスについてお問い合わせください。
