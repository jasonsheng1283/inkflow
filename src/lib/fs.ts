// ============================================================
// Inkflow 文件系统抽象层
// 桌面端（Tauri）：通过 Rust command 读/写本地文件
// Web 端：File System Access API + localStorage 草稿（降级）
// ============================================================

import { tt } from "../i18n";
export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  /** 文件修改时间毫秒时间戳；目录/不可得时为 0（导入时前端显示「—」） */
  mtime?: number;
}

export interface OpenDocument {
  path: string; // 桌面端绝对路径；Web 端为唯一 id（如 /drafts/<ts>）
  name: string;
  content: string;
  isDraft?: boolean;
}

export interface FsBackend {
  isDesktop: boolean;
  /** 打开文件选择器，返回选中文档 */
  openFileDialog(): Promise<OpenDocument | null>;
  /** 打开文件夹选择器，返回根路径（桌面端）或 null */
  openDirDialog(): Promise<string | null>;
  /** 列出目录内容 */
  listDir(path: string): Promise<FileEntry[]>;
  /** 读取文本文件 */
  readFile(path: string): Promise<string>;
  /** 写入文本文件（桌面端真写盘；Web 端存草稿） */
  writeFile(path: string, content: string): Promise<boolean>;
  /** 新建文件，返回路径 */
  createFile(path: string, name: string, content: string): Promise<string>;
  /** 导出（下载）文本文件；返回是否实际写出（取消另存为则为 false）。
   * format 决定扩展名/filter（0.9.2 反馈4：md/html） */
  exportFile(name: string, content: string, format?: "md" | "html"): Promise<boolean>;
  /** 重命名文件（返回新 path；不支持返回 null） */
  renameFile?(oldPath: string, newName: string): Promise<string | null>;
  /** 删除文件（返回是否成功） */
  deleteFile?(path: string): Promise<boolean>;
  /** 用户主目录（桌面端；兜底新建用） */
  homeDir?(): Promise<string | null>;
}

const hasTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/* ---------------- 桌面端：Tauri ---------------- */

async function tauriInvoke(cmd: string, args: Record<string, unknown> = {}) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
}

async function registerAllowedPath(path: string) {
  try {
    await tauriInvoke("register_allowed_path", { path });
  } catch {
    /* 授权失败不阻断后续，由具体读写返回明确错误 */
  }
}

/** 桌面端：显式登记路径授权（启动时回放 manifest） */
export async function ensurePathAccess(path: string): Promise<void> {
  if (!hasTauri()) return;
  if (!path || path.startsWith("/")) return;
  await registerAllowedPath(path);
}

/**
 * 桌面端：拖拽路径的授权检查（产品需求2 要求）
 * 已授权 → 返回 true；未授权 → 弹「打开文件夹」对话框让用户手动授权该目录，取消则 false。
 */
export async function ensurePathAccessWithDialog(path: string): Promise<boolean> {
  if (!hasTauri()) return true;
  if (!path || path.startsWith("/")) return true;
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    await invoke("request_path_access", { path });
    return true; // 已授权
  } catch {
    // 未授权 → 弹对话框选目录（授权目录本身，而非文件）
    const { open } = await import("@tauri-apps/plugin-dialog");
    const dir = await open({ directory: true, multiple: false, title: "授权访问该文件的目录" });
    if (!dir || Array.isArray(dir)) return false;
    await registerAllowedPath(dir);
    // 登记后再查一次（确保覆盖）
    try {
      await invoke("request_path_access", { path });
      return true;
    } catch {
      return false;
    }
  }
}

class TauriFs implements FsBackend {
  isDesktop = true;

  async openFileDialog(): Promise<OpenDocument | null> {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const picked = await open({
      multiple: false,
      filters: [{ name: "Markdown", extensions: ["md", "markdown", "txt"] }],
      title: tt("sidebar.openFile"),
    });
    if (!picked || Array.isArray(picked)) return null;
    const path = picked as string;
    await registerAllowedPath(path);
    const name = path.split(/[\\/]/).pop() ?? "untitled.md";
    try {
      const content = (await tauriInvoke("read_text_file", { path })) as string;
      return { path, name, content };
    } catch (e) {
      throw new Error(tt("fs.openFailedMsg", { e: String(e) }));
    }
  }

  async openDirDialog(): Promise<string | null> {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const picked = await open({ directory: true, multiple: false, title: "打开文件夹" });
    if (!picked || Array.isArray(picked)) return null;
    const path = picked as string;
    await registerAllowedPath(path);
    return path;
  }

  async listDir(path: string): Promise<FileEntry[]> {
    try {
      await registerAllowedPath(path);
      return (await tauriInvoke("list_dir", { path })) as FileEntry[];
    } catch {
      return [];
    }
  }

  async readFile(path: string): Promise<string> {
    await registerAllowedPath(path);
    return (await tauriInvoke("read_text_file", { path })) as string;
  }

  async writeFile(path: string, content: string): Promise<boolean> {
    try {
      await registerAllowedPath(path);
      await tauriInvoke("write_text_file", { path, content });
      return true;
    } catch {
      return false;
    }
  }

  async createFile(path: string, name: string, content: string): Promise<string> {
    const full = path.replace(/[\\/]$/, "") + "/" + name.replace(/[\\/]/g, "");
    await registerAllowedPath(path);
    await tauriInvoke("write_text_file", { path: full, content });
    return full;
  }

  async renameFile(oldPath: string, newName: string): Promise<string | null> {
    try {
      await registerAllowedPath(oldPath);
      return (await tauriInvoke("rename_file", { oldPath, newName })) as string | null;
    } catch {
      return null;
    }
  }

  async exportFile(name: string, content: string, format: "md" | "html" = "md"): Promise<boolean> {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const isHtml = format === "html";
    const ext = isHtml ? "html" : "md";
    const fname = name.endsWith(`.${ext}`) ? name : name.replace(/\.md$/, "") + "." + ext;
    const path = await save({
      defaultPath: fname,
      filters: [{ name: isHtml ? "HTML" : "Markdown", extensions: [ext] }],
      title: tt("fs.exportMarkdown"),
    });
    if (!path) return false;
    await registerAllowedPath(path);
    await tauriInvoke("write_text_file", { path, content });
    return true;
  }

  async homeDir(): Promise<string | null> {
    try {
      const home = (await tauriInvoke("get_home_dir")) as string | null;
      // 不再自动登记 $HOME（产品决策 拍板：默认 Documents + 用户明确选的目录）
      return home;
    } catch {
      return null;
    }
  }

  async deleteFile(path: string): Promise<boolean> {
    try {
      await registerAllowedPath(path);
      await tauriInvoke("delete_file", { path });
      return true;
    } catch {
      return false;
    }
  }
}

/* ---------------- Web 端：File System Access API + 草稿 ---------------- */

const DRAFTS_KEY = "inkflow.drafts.v1";

function loadDrafts(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

class WebFs implements FsBackend {
  isDesktop = false;

  async openFileDialog(): Promise<OpenDocument | null> {
    // 优先 File System Access API（Chrome/Edge）
    const w = window as unknown as {
      showOpenFilePicker?: (opts?: unknown) => Promise<Array<{ name: string; getFile(): Promise<File> }>>;
    };
    if (w.showOpenFilePicker) {
      try {
        const [handle] = await w.showOpenFilePicker({
          multiple: false,
          types: [{ description: "Markdown", accept: { "text/markdown": [".md", ".markdown", ".txt"] } }],
        });
        const file = await handle.getFile();
        const content = await file.text();
        return { path: `/picked/${file.name}`, name: file.name, content };
      } catch (e) {
        if ((e as DOMException)?.name === "AbortError") return null;
        throw e;
      }
    }
    // 降级：<input type=file>
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".md,.markdown,.txt";
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return resolve(null);
        const content = await file.text();
        resolve({ path: `/picked/${file.name}`, name: file.name, content });
      };
      input.click();
    });
  }

  async openDirDialog(): Promise<string | null> {
    // Web 端无持久目录权限，返回 null（提示用户用"打开文件"）
    return null;
  }

  async listDir(_path: string): Promise<FileEntry[]> {
    const drafts = loadDrafts();
    return Object.entries(drafts).map(([name]) => ({
      name,
      path: `/drafts/${name}`,
      isDir: false,
    }));
  }

  async readFile(path: string): Promise<string> {
    const name = path.split("/").pop() ?? "";
    const drafts = loadDrafts();
    return drafts[name] ?? "";
  }

  async writeFile(path: string, content: string): Promise<boolean> {
    const name = path.split("/").pop() ?? "untitled.md";
    const drafts = loadDrafts();
    drafts[name] = content;
    try {
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
      return true;
    } catch {
      return false;
    }
  }

  async createFile(_path: string, name: string, content: string): Promise<string> {
    const drafts = loadDrafts();
    drafts[name] = content;
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    return `/drafts/${name}`;
  }

  async renameFile(oldPath: string, newName: string): Promise<string | null> {
    const oldName = oldPath.split("/").pop() ?? "";
    const drafts = loadDrafts();
    if (oldName in drafts) {
      const content = drafts[oldName];
      delete drafts[oldName];
      drafts[newName] = content;
      try {
        localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
        return `/drafts/${newName}`;
      } catch {
        return null;
      }
    }
    return null;
  }

  async deleteFile(path: string): Promise<boolean> {
    const name = path.split("/").pop() ?? "";
    const drafts = loadDrafts();
    if (name in drafts) {
      delete drafts[name];
      try {
        localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  async exportFile(name: string, content: string, format: "md" | "html" = "md"): Promise<boolean> {
    // 优先「另存为」式 File System Access API
    const isHtml = format === "html";
    const ext = isHtml ? "html" : "md";
    const mime = isHtml ? "text/html" : "text/markdown";
    const fname = name.endsWith(`.${ext}`) ? name : name.replace(/\.md$/, "") + "." + ext;
    const w = window as unknown as {
      showSaveFilePicker?: (opts?: unknown) => Promise<{
        createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
      }>;
    };
    if (w.showSaveFilePicker) {
      try {
        const handle = await w.showSaveFilePicker({
          suggestedName: fname,
          types: [{ description: isHtml ? "HTML" : "Markdown", accept: { [mime]: [`.${ext}`] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(new Blob([content], { type: `${mime};charset=utf-8` }));
        await writable.close();
        return true;
      } catch (e) {
        if ((e as DOMException)?.name === "AbortError") return false;
        throw e;
      }
    }
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fname;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }
}

export function getFs(): FsBackend {
  return hasTauri() ? new TauriFs() : new WebFs();
}
