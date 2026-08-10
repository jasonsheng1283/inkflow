import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: globalThis.fetch,
}));

import { simpleDiff } from "./ai";
import { loadManifest, upsertManifest, removeFromManifest } from "./manifest";

const memory = new Map<string, string>();
beforeEach(() => {
  memory.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memory.set(k, String(v));
      },
      removeItem: (k: string) => {
        memory.delete(k);
      },
      clear: () => memory.clear(),
    },
  });
});

describe("simpleDiff", () => {
  it("marks word-level changes", () => {
    const segs = simpleDiff("hello world", "hello there");
    expect(segs.some((s) => s.type === "removed" && s.text.includes("world"))).toBe(true);
    expect(segs.some((s) => s.type === "added" && s.text.includes("there"))).toBe(true);
  });

  it("degrades on huge inputs without throwing", () => {
    const a = Array.from({ length: 2000 }, (_, i) => `w${i}`).join(" ");
    const b = Array.from({ length: 2000 }, (_, i) => `x${i}`).join(" ");
    const segs = simpleDiff(a, b);
    expect(segs.length).toBe(2);
    expect(segs[0].type).toBe("removed");
    expect(segs[1].type).toBe("added");
  });
});

describe("manifest", () => {
  it("upserts and removes entries", () => {
    upsertManifest({ path: "C:/docs/a.md", name: "a.md" });
    upsertManifest({ path: "C:/docs/b.md", name: "b.md" });
    expect(loadManifest()).toHaveLength(2);
    removeFromManifest("C:/docs/a.md");
    const left = loadManifest();
    expect(left).toHaveLength(1);
    expect(left[0].path).toBe("C:/docs/b.md");
  });
});
