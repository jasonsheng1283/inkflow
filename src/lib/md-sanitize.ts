const ESCAPE_RE = /[&<>"']/g;
const ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(s: string): string {
  return s.replace(ESCAPE_RE, (c) => ESCAPE_MAP[c]);
}

/** https? / mailto / # / relative */
export function isSafeHref(url: string): boolean {
  return /^(https?:|mailto:|#|\/|\.\/|\.\.\/)/i.test(url.trim());
}

/** https? / relative / data:image/ */
export function isSafeImageSrc(url: string): boolean {
  const u = url.trim();
  return /^(https?:|\/|\.\/|\.\.\/)/i.test(u) || /^data:image\//i.test(u);
}
