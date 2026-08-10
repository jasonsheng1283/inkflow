// ============================================================
// Inkflow AI 会话存储 — 按文档隔离（产品决策 2026-08-08）
// 大原则：AI 对话绑定当前文档。每篇文档有自己的会话历史，
// 切文档切会话；上下文 = 全文 + 引用块 + 历史轮次
// localStorage key: inkflow.ai.sessions.v1
//   Record<docPath, AiSession[]>
// ============================================================

import { tt } from "../i18n";
export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  status: "done" | "streaming" | "error";
  contextLabel?: string; // 该轮消息使用的上下文标签（引用/全文）
}

export interface AiSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

const KEY = "inkflow.ai.sessions.v1";

function readAll(): Record<string, AiSession[]> {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(store: Record<string, AiSession[]>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* 存储满/禁用时静默失败（不影响编辑） */
  }
}

/** 某文档的全部会话（按最近更新排序） */
export function loadDocSessions(docPath: string): AiSession[] {
  const all = readAll();
  const list = all[docPath] ?? [];
  return [...list].sort((x, y) => y.updatedAt - x.updatedAt);
}

/** 保存某文档的会话列表 */
export function persistDocSessions(docPath: string, sessions: AiSession[]): void {
  const all = readAll();
  all[docPath] = sessions;
  writeAll(all);
}

/** 删除某文档的全部会话（文档删除时调用，产品决策：会话生命周期随文档） */
export function clearDocSessions(docPath: string): void {
  const all = readAll();
  if (all[docPath]) {
    delete all[docPath];
    writeAll(all);
  }
}

/**
 * 回收孤儿会话：文档集里已不存在的 path 对应会话一并删除。
 * @returns 删除的文档 path 数量
 */
export function pruneOrphanSessions(alivePaths: Iterable<string>): number {
  const alive = new Set(alivePaths);
  const all = readAll();
  let removed = 0;
  for (const key of Object.keys(all)) {
    if (alive.has(key)) continue;
    delete all[key];
    removed++;
  }
  if (removed > 0) writeAll(all);
  return removed;
}

/** 重命名/移动文档时迁移会话（旧 key → 新 key，产品决策：路径变了会话不能断） */
export function migrateDocSessions(oldPath: string, newPath: string): void {
  if (oldPath === newPath) return;
  const all = readAll();
  if (all[oldPath]) {
    all[newPath] = all[oldPath];
    delete all[oldPath];
    writeAll(all);
  }
}

/** 新建会话（未持久化，需 persistDocSessions） */
export function newAiSession(): AiSession {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: tt("ai.newSession"),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: [],
  };
}
