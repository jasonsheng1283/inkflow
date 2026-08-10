import { beforeEach, describe, expect, it } from "vitest";
import {
  loadDocSessions,
  newAiSession,
  persistDocSessions,
  pruneOrphanSessions,
} from "./ai-sessions";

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

describe("pruneOrphanSessions", () => {
  it("removes sessions whose doc path is not alive", () => {
    persistDocSessions("/alive.md", [newAiSession()]);
    persistDocSessions("/gone.md", [newAiSession()]);
    expect(pruneOrphanSessions(["/alive.md"])).toBe(1);
    expect(loadDocSessions("/alive.md")).toHaveLength(1);
    expect(loadDocSessions("/gone.md")).toHaveLength(0);
  });

  it("keeps all when every path is alive", () => {
    persistDocSessions("/a.md", [newAiSession()]);
    persistDocSessions("/b.md", [newAiSession()]);
    expect(pruneOrphanSessions(["/a.md", "/b.md"])).toBe(0);
    expect(loadDocSessions("/a.md")).toHaveLength(1);
    expect(loadDocSessions("/b.md")).toHaveLength(1);
  });
});
