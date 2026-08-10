import { describe, expect, it } from "vitest";
import { escapeHtml, isSafeHref, isSafeImageSrc } from "./md-sanitize";

describe("md-sanitize", () => {
  it("escapes HTML special chars", () => {
    expect(escapeHtml('<a href="x">\'&')).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
  });

  it("allows safe hrefs and rejects javascript:", () => {
    expect(isSafeHref("https://a.com")).toBe(true);
    expect(isSafeHref("mailto:a@b.c")).toBe(true);
    expect(isSafeHref("#sec")).toBe(true);
    expect(isSafeHref("./rel.md")).toBe(true);
    expect(isSafeHref("javascript:alert(1)")).toBe(false);
  });

  it("allows safe image sources", () => {
    expect(isSafeImageSrc("https://cdn/x.png")).toBe(true);
    expect(isSafeImageSrc("data:image/png;base64,aa")).toBe(true);
    expect(isSafeImageSrc("data:text/html;base64,aa")).toBe(false);
    expect(isSafeImageSrc("javascript:1")).toBe(false);
  });
});
