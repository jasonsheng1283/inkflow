import { describe, expect, it } from "vitest";
import { Window } from "happy-dom";
import { isMermaidLanguage, safeSetSvg, type MermaidBlockMode } from "./mermaid-plugin";

describe("isMermaidLanguage", () => {
  it("accepts mermaid / mmd case-insensitively", () => {
    expect(isMermaidLanguage("mermaid")).toBe(true);
    expect(isMermaidLanguage("Mermaid")).toBe(true);
    expect(isMermaidLanguage("MMD")).toBe(true);
    expect(isMermaidLanguage("  mermaid  ")).toBe(true);
  });

  it("rejects other languages", () => {
    expect(isMermaidLanguage("js")).toBe(false);
    expect(isMermaidLanguage("")).toBe(false);
    expect(isMermaidLanguage(null)).toBe(false);
  });
});

describe("MermaidBlockMode", () => {
  it("covers source / split / preview", () => {
    const modes: MermaidBlockMode[] = ["source", "split", "preview"];
    expect(modes).toHaveLength(3);
  });
});

describe("safeSetSvg", () => {
  it("keeps foreignObject (flowchart labels) and strips script/on*", () => {
    const window = new Window();
    const { document } = window;
    // vitest node env：临时挂上 DOM，测插入逻辑
    const prevDoc = globalThis.document;
    (globalThis as { document: Document }).document = document as unknown as Document;

    try {
      const container = document.createElement("div") as unknown as HTMLElement;
      const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40">
  <rect width="100" height="30" fill="#333"/>
  <foreignObject width="100" height="30">
    <div xmlns="http://www.w3.org/1999/xhtml">Register/Login</div>
  </foreignObject>
  <script>alert(1)</script>
  <a href="javascript:alert(1)" onclick="evil()">x</a>
</svg>`;
      safeSetSvg(container, svg);
      const out = container.querySelector("svg");
      expect(out).toBeTruthy();
      expect(out!.querySelectorAll("foreignObject, foreignobject").length).toBeGreaterThan(0);
      expect(out!.textContent).toContain("Register/Login");
      expect(out!.querySelector("script")).toBeNull();
      const a = out!.querySelector("a");
      expect(a?.getAttribute("href") ?? "").not.toMatch(/^javascript:/i);
      expect(a?.hasAttribute("onclick") ?? false).toBe(false);
    } finally {
      (globalThis as { document: Document }).document = prevDoc;
    }
  });
});
