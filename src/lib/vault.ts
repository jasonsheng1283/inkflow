// ============================================================
// Inkflow Vault 工作区支持（0.10 Obsidian 兼容 · 任务卡三条落点之一）
// 职责：
//  1. 跳点清单（skip list）——索引扫描时跳过 .obsidian/.trash/.git 等非文稿内容
//  2. 全树 md 收集（walkCollectMd）——供 vault 打开即工作区使用
//  3. [[ ]] 目标解析（resolveWikiTarget）——basename 不区分大小写匹配，
//     多命中取最短路径；均出自 产品决策 钉死的边界（docs/planning/0.10-vault-执行侧设计决策.md）
// 磁盘零改动红线：本模块只有读，没有写。
// ============================================================

/** 跳点判定：任何以 . 开头的隐藏目录/文件、node_modules、macOS 资源叉 */
export function isSkipped(name: string): boolean {
  if (!name) return true;
  if (name.startsWith(".")) return true; // .obsidian / .trash / .git / .DS_Store / ._* 全覆盖
  if (name === "node_modules") return true;
  if (name.startsWith("._")) return true; // macOS AppleDouble（防御性；实际以 . 开头已被上条覆盖）
  return false;
}

export interface WalkEntry {
  name: string;
  path: string;
  isDir: boolean;
  mtime?: number;
}

export interface WalkCollected {
  path: string;
  name: string;
  mtime?: number;
}

/**
 * 全树递归收集 md/markdown 文件（跳点目录不进入、不读取）。
 * listDir 由调用方注入（fs.listDir 或测试 stub）——本模块不做 IO 之外的事。
 * 单目录 listDir 失败视为空（剪枝继续），不中断整树。
 */
export async function walkCollectMd(
  root: string,
  listDir: (path: string) => Promise<WalkEntry[]>
): Promise<WalkCollected[]> {
  const out: WalkCollected[] = [];
  const walk = async (p: string) => {
    let entries: WalkEntry[];
    try {
      entries = await listDir(p);
    } catch {
      return; // 单目录失败剪枝（如无权限目录），不中断
    }
    for (const e of entries) {
      if (isSkipped(e.name)) continue;
      if (e.isDir) {
        await walk(e.path);
      } else if (/\.(md|markdown)$/i.test(e.name)) {
        out.push({ path: e.path, name: e.name, mtime: e.mtime });
      }
    }
  };
  await walk(root);
  return out;
}

/** [[Target]] / [[Target|Alias]] 解析出目标名（Alias 只影响显示不影响跳转） */
export function wikiTargetOf(raw: string): string {
  const bar = raw.indexOf("|");
  return (bar >= 0 ? raw.slice(0, bar) : raw).trim();
}

/** [[X]] 显示文本：有 alias 显示 alias，否则显示 target */
export function wikiLabelOf(raw: string): string {
  const bar = raw.indexOf("|");
  if (bar >= 0) return raw.slice(bar + 1).trim() || raw.trim();
  return raw.trim();
}

/**
 * 解析 [[X]] 目标 → 已索引文档路径。
 * 规则（产品决策 边界写死）：
 *  - basename 不区分大小写匹配（含中文逐字符比对）
 *  - 允许带或不带 .md/.markdown 后缀（Obsidian 两种都认）
 *  - 多命中取路径最短；并列取字典序第一
 *  - 未命中返回 null（调用方提示，绝不创建文件）
 */
export function resolveWikiTarget(target: string, docs: { path: string; name: string }[]): string | null {
  const t = target.trim();
  if (!t) return null;
  const bare = t.replace(/\.(md|markdown)$/i, "").toLowerCase();
  const candidates = docs.filter((d) => {
    const base = d.name.replace(/\.(md|markdown)$/i, "").toLowerCase();
    return base === bare;
  });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path));
  return candidates[0].path;
}

/** 从 md 原文提取所有 wikilink 原始 raw（含 alias 部分），供测试与索引统计 */
export function extractWikiLinks(md: string): string[] {
  const re = /\[\[([^\[\]\n]+)\]\]/g;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(md))) out.push(m[1]);
  return out;
}

/**
 * 去尾部换行（保存守门用）：remark 序列化恒在文末补 \n。
 * 序列化结果与打开时原文「仅尾换行差」视为未编辑 → 写原文，字节级保真（任务卡 5.1）。
 */
export function stripTrailingNl(s: string): string {
  return s.replace(/\n+$/, "");
}
