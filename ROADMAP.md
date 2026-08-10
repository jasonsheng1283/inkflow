# Roadmap

> Status note: this is a public roadmap showing current direction, not a commitment. Whether and how specific features ship is subject to actual releases.

[English](ROADMAP.md) · [简体中文](ROADMAP.zh-CN.md) · [日本語](ROADMAP.ja.md)

## Current status

The Inkflow core editor (R1) is complete and open source: three-state views, Mermaid support, and both platforms (Web + Windows) are usable.

## Recently shipped

- **Mark visibility** — block-level visual states (marks/highlights) render consistently across source, split, and preview modes.

## Next directions

### AI trust mechanics

Make every AI change auditable, traceable, and reversible:

- Suggestion-first edits: AI proposes changes instead of overwriting directly
- Diff visualization: you always know what AI changed
- One-click revert: step back through AI changes to any earlier point

### Publish pipeline monetization validation

Validate the complete "written → published" loop, and whether users are willing to pay for convenience. The concrete shape will be announced when the feature ships.

### AI Magic Pen deepening

- Context-aware rewriting: rewrite based on the document's existing content and style
- Local file templates: apply your common structures and phrasing habits in one click

## Considering (not committed)

- Plugin ecosystem: a stable block extension API for third-party custom block types
- Mobile support
- Collaboration capabilities
