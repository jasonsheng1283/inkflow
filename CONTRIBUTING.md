# Contributing

> Welcome! We're glad you're interested in contributing to the Inkflow core editor. Please read this page before opening an issue or pull request.

[English](CONTRIBUTING.md) · [简体中文](CONTRIBUTING.zh-CN.md) · [日本語](CONTRIBUTING.ja.md)

## What this repository contains

- The Markdown editing experience: rendering pipeline, three-state block views, Mermaid integration, editing interactions
- Local-first document / workspace management
- Extension interfaces for AI and publishing (provider interfaces / adapter interfaces)

## What this repository does NOT contain

The following modules are **not in this repository**, and contributions targeting their implementations will not be accepted:

- AI provider connection layer (AI provider adapter implementations)
- The publishing pipeline (OAuth, publish handlers, target platform adapters)
- Any payment / subscription logic

These modules are distributed as separate components. If you want to improve their capabilities, the right way is to improve the **interface definitions** in this repository, or submit an RFC for a new interface. Suggestions for interface improvements are very welcome — code contributions to closed-source implementations cannot be processed.

## Opening an issue

- Search existing issues first (including closed ones) to avoid duplicates.
- **Bug reports**: include environment info (OS, browser or desktop version), reproduction steps, expected vs. actual behavior, and relevant logs/screenshots.
- **Feature requests**: describe the actual problem you're trying to solve ("when I'm in a long document… I have to…"), rather than jumping straight to a solution. Solutions should emerge from discussion.
- Not sure whether to file one? Open a discussion — it's better than sitting on it. But first make sure it's not a known issue.

## Submitting a pull request

1. Fork the repository and create a branch: `fix/xxx` or `feat/xxx`.
2. Keep commits granular (one thing per commit); commit messages should describe the "why" more than the "what".
3. Add tests where reasonable; if your change touches rendering or NodeView behavior, note the scenarios you verified manually.
4. Link the related issue in the PR description (`Closes #12`).
5. Confirm the direction in a discussion before making large changes — talking early avoids wasted PRs. For controversial changes, prefer starting an issue discussion over writing code.

## Code of conduct

All participants are expected to follow the [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). In short: be professional, be respectful, attack problems not people.

## Adding a language

The UI is internationalized with a lightweight built-in i18n layer (`src/i18n/`). To add a language:

1. Copy `src/i18n/en.ts` to `src/i18n/<code>.ts` (e.g. `fr.ts`) and translate the values.
2. Register it in `src/i18n/dict.ts` — add the code to the `Lang` type and to `LANGS`, then import and map your dictionary in `src/i18n/index.tsx`.
3. Run `npx tsc --noEmit` and `npx vitest run` to confirm every key is covered (missing keys fall back to English at runtime, so tests won't break silently).

That's it — one dictionary file, zero other changes.

## Development environment

See the [README quick start](README.md#quick-start) section.
