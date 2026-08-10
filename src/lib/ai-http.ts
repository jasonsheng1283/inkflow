// ============================================================
// Inkflow AI HTTP 适配层 — 双端请求出口
// 桌面端（Tauri）：经 tauri-plugin-http 由 Rust 后端发请求，无 CORS 限制
// Web 端：浏览器 fetch（受 CORS 限制，baseUrl 需为允许跨域的端点）
// ============================================================

import { fetch as tauriFetch } from "@tauri-apps/plugin-http";

export const isTauriRuntime =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * 双端统一的 fetch。桌面端走 Tauri 后端（绕过浏览器 CORS），
 * Web 端退化为标准 fetch。
 */
export async function aiFetch(input: string, init?: RequestInit): Promise<Response> {
  return isTauriRuntime ? tauriFetch(input, init as never) : fetch(input, init);
}

/** 是否需要手动附加浏览器 UA（Cloudflare 等网关要求浏览器 UA 否则 403） */
export function shouldAttachUserAgent(): boolean {
  // 浏览器端 UA 是 forbidden header 不能手动设置；Tauri 后端（reqwest）需要补
  return isTauriRuntime;
}
