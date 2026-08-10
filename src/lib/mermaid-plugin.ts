// ============================================================
// Inkflow Mermaid 插件 — code_block 自定义 NodeView
// language=mermaid：块内三态 源码 | 分屏 | 预览（对齐顶栏视图切换）
// 其他语言：轻量 pre>code NodeView（避免 $view 返回 undefined）
// ============================================================

import type { MilkdownPlugin } from "@milkdown/ctx";
import { $view } from "@milkdown/kit/utils";
import { codeBlockSchema } from "@milkdown/preset-commonmark";
import type { NodeViewConstructor, NodeView } from "@milkdown/prose/view";
import type { Node as ProseNode } from "@milkdown/prose/model";
import { TextSelection } from "@milkdown/prose/state";

import { tt } from "../i18n";
export type MermaidBlockMode = "source" | "split" | "preview";

function getMermaidTheme(): "dark" | "default" {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "default";
}

export function isMermaidLanguage(lang: unknown): boolean {
  const s = String(lang ?? "")
    .trim()
    .toLowerCase();
  return s === "mermaid" || s === "mmd";
}

const activePreviews = new Set<{
  container: HTMLElement;
  errBox: HTMLElement;
  status: HTMLElement;
  code: () => string;
  rerender: () => void;
  wantsChart: () => boolean;
}>();

let themeObserverStarted = false;
function startThemeObserver() {
  if (themeObserverStarted) return;
  themeObserverStarted = true;
  const observer = new MutationObserver(() => {
    void getMermaid().then((mermaid) => {
      mermaid.initialize({
        startOnLoad: false,
        theme: getMermaidTheme(),
        securityLevel: "loose",
        htmlLabels: false,
        fontFamily: "inherit",
      });
      for (const item of activePreviews) {
        if (item.container.isConnected && item.wantsChart() && item.code().trim()) {
          item.rerender();
        }
      }
    });
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
}

/**
 * 将 mermaid SVG 安全插入 DOM。
 * 保留 foreignObject（若有）；htmlLabels:false 时多为 SVG text。
 * 仅剔 script / on* / javascript: URI。
 */
export function safeSetSvg(container: HTMLElement, svg: string) {
  container.replaceChildren();
  const holder = document.createElement("div");
  holder.innerHTML = svg.trim();
  const el = holder.querySelector("svg");
  if (!el) throw new Error(tt("mermaid.invalidSvg"));

  el.querySelectorAll("script").forEach((n) => n.remove());
  const scrub = (node: Element) => {
    for (const attr of [...node.attributes]) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (
        name.startsWith("on") ||
        val.startsWith("javascript:") ||
        ((name === "href" || name === "xlink:href") && val.startsWith("javascript:"))
      ) {
        node.removeAttribute(attr.name);
      }
    }
    for (const child of [...node.children]) scrub(child);
  };
  scrub(el);
  container.appendChild(el);
}

let mermaidReady: Promise<typeof import("mermaid").default> | null = null;
let mermaidInitialized = false;

async function getMermaid() {
  if (!mermaidReady) {
    mermaidReady = import("mermaid")
      .then((m) => m.default)
      .catch((e) => {
        mermaidReady = null;
        throw e;
      });
  }
  const mermaid = await mermaidReady;
  if (!mermaidInitialized) {
    mermaid.initialize({
      startOnLoad: false,
      theme: getMermaidTheme(),
      securityLevel: "loose",
      htmlLabels: false,
      fontFamily: "inherit",
    });
    mermaidInitialized = true;
  }
  return mermaid;
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(`${label} 超时（${ms}ms）`)), ms);
    p.then(
      (v) => {
        window.clearTimeout(t);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(t);
        reject(e);
      }
    );
  });
}

async function renderMermaid(
  code: string,
  container: HTMLElement,
  errBox: HTMLElement,
  status: HTMLElement,
  gen: () => number,
  myGen: number
) {
  const trimmed = code.trim();
  if (!trimmed) {
    container.replaceChildren();
    status.textContent = "";
    status.classList.add("hidden");
    errBox.textContent = tt("mermaid.empty");
    errBox.classList.remove("hidden");
    return;
  }
  status.textContent = tt("mermaid.loading");
  status.classList.remove("hidden");
  errBox.classList.add("hidden");
  errBox.textContent = "";
  try {
    const mermaid = await withTimeout(getMermaid(), 15000, tt("mermaid.render"));
    if (gen() !== myGen) return;
    const id = `mmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const { svg } = await withTimeout(mermaid.render(id, trimmed), 15000, tt("mermaid.render"));
    if (gen() !== myGen) return;
    if (!svg?.trim()) throw new Error(tt("mermaid.empty"));
    safeSetSvg(container, svg);
    if (!container.querySelector("svg")) throw new Error(tt("mermaid.svgFailed"));
    status.textContent = "";
    status.classList.add("hidden");
  } catch (e) {
    if (gen() !== myGen) return;
    container.replaceChildren();
    status.classList.add("hidden");
    errBox.textContent = `${tt("mermaid.render")}失败：${e instanceof Error ? e.message : String(e)}`;
    errBox.classList.remove("hidden");
  }
}

function plainCodeNodeView(node: ProseNode): NodeView {
  const pre = document.createElement("pre");
  const code = document.createElement("code");
  const lang = String(node.attrs.language ?? "").trim();
  if (lang) code.className = `language-${lang}`;
  pre.appendChild(code);
  return {
    dom: pre,
    contentDOM: code,
    update: (newNode) => {
      if (newNode.type !== node.type) return false;
      if (isMermaidLanguage(newNode.attrs.language)) return false;
      node = newNode;
      const next = String(newNode.attrs.language ?? "").trim();
      code.className = next ? `language-${next}` : "";
      return true;
    },
  };
}

function modeClass(mode: MermaidBlockMode) {
  return `mode-${mode}`;
}

const mermaidNodeView: NodeViewConstructor = (node, view, getPos) => {
  if (!isMermaidLanguage(node.attrs.language)) {
    return plainCodeNodeView(node);
  }

  let current = node;
  let renderGen = 0;
  let mode: MermaidBlockMode = "preview";

  const dom = document.createElement("div");
  dom.className = `mermaid-node ${modeClass(mode)}`;
  dom.dataset.mode = mode;

  const toolbar = document.createElement("div");
  toolbar.className = "mermaid-toolbar";
  const lang = document.createElement("span");
  lang.className = "mermaid-lang";
  lang.textContent = "mermaid";

  const switcher = document.createElement("div");
  switcher.className = "mermaid-view-switch";
  switcher.setAttribute("role", "group");
  switcher.setAttribute("aria-label", tt("mermaid.switchView"));

  const mkBtn = (m: MermaidBlockMode, label: string, title: string) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mermaid-view-btn";
    btn.dataset.mode = m;
    btn.textContent = label;
    btn.title = title;
    if (m === mode) btn.classList.add("active");
    return btn;
  };
  const btnSource = mkBtn("source", tt("toolbar.source"), tt("mermaid.sourceOnly"));
  const btnSplit = mkBtn("split", tt("toolbar.split"), tt("mermaid.splitCompare"));
  const btnPreview = mkBtn("preview", tt("toolbar.preview"), tt("mermaid.previewOnly"));
  switcher.append(btnSource, btnSplit, btnPreview);
  toolbar.append(lang, switcher);

  const body = document.createElement("div");
  body.className = "mermaid-body";

  const pre = document.createElement("pre");
  pre.className = "mermaid-source";
  const codeEl = document.createElement("code");
  codeEl.className = "language-mermaid";
  pre.appendChild(codeEl);

  const chart = document.createElement("div");
  chart.className = "mermaid-chart";
  const status = document.createElement("div");
  status.className = "mermaid-status";
  status.textContent = "图表渲染中…";
  const preview = document.createElement("div");
  preview.className = "mermaid-preview";
  const errBox = document.createElement("div");
  errBox.className = "mermaid-error hidden";
  chart.append(status, preview, errBox);

  body.append(pre, chart);
  dom.append(toolbar, body);

  const wantsChart = () => mode === "preview" || mode === "split";
  const wantsSource = () => mode === "source" || mode === "split";

  const readCode = () => {
    try {
      const pos = typeof getPos === "function" ? getPos() : null;
      if (typeof pos === "number") {
        const n = view.state.doc.nodeAt(pos);
        if (n?.type.name === "code_block" || n?.type.name === current.type.name) {
          const t = n.textContent ?? "";
          if (t.trim()) return t;
        }
      }
    } catch {
      /* destroy 后 getPos 可能抛 */
    }
    const fromNode = current.textContent ?? "";
    if (fromNode.trim()) return fromNode;
    return codeEl.textContent || "";
  };

  const scheduleRender = () => {
    if (!wantsChart()) return;
    const myGen = ++renderGen;
    void renderMermaid(readCode(), preview, errBox, status, () => renderGen, myGen);
  };

  const focusSource = () => {
    requestAnimationFrame(() => {
      try {
        const pos = typeof getPos === "function" ? getPos() : null;
        if (typeof pos === "number") {
          const sel = TextSelection.create(view.state.doc, pos + 1);
          view.dispatch(view.state.tr.setSelection(sel));
        }
      } catch {
        /* ignore */
      }
      view.focus();
    });
  };

  const setMode = (next: MermaidBlockMode) => {
    if (next === mode) {
      if (wantsSource()) focusSource();
      return;
    }
    mode = next;
    dom.className = `mermaid-node ${modeClass(mode)}`;
    dom.dataset.mode = mode;
    for (const btn of [btnSource, btnSplit, btnPreview]) {
      btn.classList.toggle("active", btn.dataset.mode === mode);
    }
    if (wantsChart()) scheduleRender();
    else {
      renderGen++;
      status.classList.add("hidden");
      errBox.classList.add("hidden");
    }
    if (wantsSource()) focusSource();
  };

  const onSwitcherPointer = (e: Event) => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;
    const btn = t.closest(".mermaid-view-btn") as HTMLElement | null;
    if (!btn || !switcher.contains(btn)) return;
    e.preventDefault();
    e.stopPropagation();
    const m = btn.dataset.mode as MermaidBlockMode | undefined;
    if (m === "source" || m === "split" || m === "preview") setMode(m);
  };
  switcher.addEventListener("mousedown", onSwitcherPointer);

  requestAnimationFrame(() => {
    scheduleRender();
    if (!readCode().trim()) {
      window.setTimeout(() => {
        if (readCode().trim()) scheduleRender();
        else if (wantsChart() && !preview.querySelector("svg")) {
          status.classList.add("hidden");
          errBox.textContent = tt("mermaid.emptyNotSynced");
          errBox.classList.remove("hidden");
        }
      }, 120);
    }
  });

  const previewEntry = {
    container: preview,
    errBox,
    status,
    code: readCode,
    rerender: scheduleRender,
    wantsChart,
  };
  activePreviews.add(previewEntry);
  startThemeObserver();

  return {
    dom,
    contentDOM: codeEl,
    update: (newNode) => {
      if (newNode.type !== current.type) return false;
      if (!isMermaidLanguage(newNode.attrs.language)) return false;
      const prev = current.textContent;
      current = newNode;
      if (wantsChart() && prev !== newNode.textContent) scheduleRender();
      return true;
    },
    ignoreMutation: (record) => {
      if (record.type === "selection") return false;
      const t = record.target;
      if (!(t instanceof Node)) return true;
      const inContent = t === codeEl || codeEl.contains(t);
      if (inContent) {
        // 纯预览态 contentDOM 被藏着，勿把空 DOM 同步回文档
        return mode === "preview";
      }
      return true;
    },
    stopEvent: (event) => {
      const t = event.target;
      if (!(t instanceof Node)) return false;
      if (wantsSource() && (t === codeEl || codeEl.contains(t) || t === pre || pre.contains(t))) {
        return false;
      }
      if (toolbar.contains(t) || chart.contains(t)) return true;
      return false;
    },
    destroy: () => {
      renderGen++;
      activePreviews.delete(previewEntry);
    },
  };
};

export const mermaidPlugin: MilkdownPlugin = $view(
  codeBlockSchema.node,
  () => mermaidNodeView
);
