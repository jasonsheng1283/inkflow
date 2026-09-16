// Inkflow Tauri 后端 — 本地文件读写（带路径白名单）
// 安全策略：仅允许访问「用户显式授权根」下的路径；启动时注入 $HOME；
// 打开文件/文件夹时由前端 register_allowed_path 登记。

use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    /// 文件修改时间（毫秒时间戳）；目录/读取失败时为 0（前端留空显示 —）
    pub mtime: u64,
}

/// 已授权根目录（canonicalize 后、去 Windows 长路径前缀）
pub struct PathPolicy {
    roots: Mutex<Vec<PathBuf>>,
}

impl PathPolicy {
    fn new() -> Self {
        Self {
            roots: Mutex::new(Vec::new()),
        }
    }

    /// 默认注入：Documents + 用户首次配置指定的目录（$HOME 降级为可选项，不再自动注入）
    fn with_defaults() -> Self {
        let policy = Self::new();
        if let Some(docs) = documents_dir() {
            let _ = policy.add_root(&docs);
        }
        policy
    }

    /// 已授权根列表（供设置页可视化展示）
    fn list_roots(&self) -> Vec<String> {
        let roots = self.roots.lock().map_err(|_| "路径策略锁定失败".to_string());
        match roots {
            Ok(r) => r.iter().map(|p| p.to_string_lossy().to_string()).collect(),
            Err(_) => Vec::new(),
        }
    }

    /// 移除授权根（立即生效：后续 ensure_allowed 不再放行）
    fn remove_root(&self, path: &Path) -> Result<bool, String> {
        let target = normalize_existing_path(path)?;
        let mut roots = self.roots.lock().map_err(|_| "路径策略锁定失败".to_string())?;
        let before = roots.len();
        roots.retain(|r| !r.starts_with(&target));
        Ok(roots.len() != before)
    }

    fn add_root(&self, path: &Path) -> Result<PathBuf, String> {
        let root = normalize_existing_path(path)?;
        let mut roots = self.roots.lock().map_err(|_| "路径策略锁定失败".to_string())?;
        // 已被更宽根覆盖 → 直接返回
        if roots.iter().any(|r| root.starts_with(r)) {
            return Ok(root);
        }
        // 新根更宽 → 去掉被覆盖的子根
        roots.retain(|r| !r.starts_with(&root));
        roots.push(root.clone());
        Ok(root)
    }

    fn ensure_allowed(&self, path: &Path) -> Result<PathBuf, String> {
        let canon = normalize_path_for_access(path)?;
        let roots = self.roots.lock().map_err(|_| "路径策略锁定失败".to_string())?;
        if roots.is_empty() {
            return Err("尚未授权任何目录，请先通过对话框打开文件或文件夹".into());
        }
        if roots.iter().any(|r| canon.starts_with(r)) {
            Ok(canon)
        } else {
            Err(format!(
                "路径未授权：{}（请通过「打开文件/文件夹」授权所在目录）",
                canon.display()
            ))
        }
    }
}

fn resolve_home() -> Result<PathBuf, String> {
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map_err(|_| "无法获取主目录".to_string())?;
    Ok(PathBuf::from(home))
}

/// 获取用户文档目录（macOS ~/Documents；Windows 用已知文件夹 API 或 HOME\Documents）
fn documents_dir() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        if let Ok(dir) = std::env::var("HOME") {
            let docs = PathBuf::from(&dir).join("Documents");
            if docs.exists() {
                return Some(docs);
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::{SHGetKnownFolderPath, FOLDERID_Documents};
        use windows_sys::Win32::System::Com::{CoTaskMemFree, PWSTR};
        unsafe {
            let mut path: PWSTR = std::ptr::null_mut();
            if SHGetKnownFolderPath(&FOLDERID_Documents, 0, std::ptr::null(), &mut path) == 0 {
                let s = std::ffi::OsString::from_wide(
                    std::slice::from_raw_parts(path.as_ptr(), {
                        let mut len = 0;
                        while *path.as_ptr().add(len) != 0 {
                            len += 1;
                        }
                        len
                    }),
                );
                CoTaskMemFree(path as _);
                return Some(PathBuf::from(s));
            }
        }
    }
    // 兜底：HOME 本身
    std::env::var("HOME").ok().map(PathBuf::from)
}

fn strip_verbatim(path: PathBuf) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path
    }
}

fn normalize_existing_path(path: &Path) -> Result<PathBuf, String> {
    if path.as_os_str().is_empty() {
        return Err("路径为空".into());
    }
    let canon = path
        .canonicalize()
        .map_err(|e| format!("路径无效: {e}"))?;
    Ok(strip_verbatim(canon))
}

/// 目标可能尚不存在（新建文件）：规范父目录后再拼接文件名
fn normalize_path_for_access(path: &Path) -> Result<PathBuf, String> {
    if path.as_os_str().is_empty() {
        return Err("路径为空".into());
    }
    let raw = path.to_string_lossy();
    if raw.contains('\0') {
        return Err("路径含非法字符".into());
    }
    if path.exists() {
        return normalize_existing_path(path);
    }
    let file_name = path
        .file_name()
        .ok_or_else(|| "无效文件名".to_string())?
        .to_owned();
    validate_file_name(&file_name.to_string_lossy())?;
    let mut parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    // 向上找到已存在的祖先并 canonicalize
    let mut missing: Vec<PathBuf> = Vec::new();
    while !parent.exists() {
        if let Some(name) = parent.file_name() {
            missing.push(PathBuf::from(name));
        }
        parent = parent
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .map(|p| p.to_path_buf())
            .ok_or_else(|| "无法解析父目录".to_string())?;
    }
    let mut canon = normalize_existing_path(&parent)?;
    for seg in missing.into_iter().rev() {
        validate_file_name(&seg.to_string_lossy())?;
        canon.push(seg);
    }
    canon.push(file_name);
    Ok(canon)
}

fn validate_file_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name == "." || name == ".." {
        return Err("非法文件名".into());
    }
    if name.contains('/') || name.contains('\\') || name.contains('\0') {
        return Err("文件名不能包含路径分隔符".into());
    }
    let p = Path::new(name);
    if p.components().any(|c| matches!(c, Component::ParentDir | Component::RootDir)) {
        return Err("文件名不能包含路径穿越".into());
    }
    Ok(())
}

/// 密钥存储（产品决策 P0：AI 密钥存钥匙串，不走明文）
/// - macOS：Keychain（keyring crate，apple-native）
/// - Windows/其他：降级 secrets.json（app_data_dir，保持旧行为）
fn secrets_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建应用数据目录失败: {e}"))?;
    Ok(dir.join("secrets.json"))
}

fn legacy_ai_secret_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {e}"))?;
    Ok(dir.join("ai-secret.json"))
}

#[derive(Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppSecrets {
    #[serde(default)]
    api_key: String,
    #[serde(default)]
    github_token: String,
}

/// 钥匙串服务名（macOS Keychain 的 service）
const KEYCHAIN_SERVICE: &str = "com.inkflow.app";

fn keychain_entry(account: &str) -> keyring::Entry {
    keyring::Entry::new(KEYCHAIN_SERVICE, account).expect("创建钥匙串条目失败")
}

/// macOS：从 Keychain 读一项（不存在返回 Ok(None)）
fn keychain_get(account: &str) -> Result<Option<String>, String> {
    match keychain_entry(account).get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("读取钥匙串失败({account}): {e}")),
    }
}

fn keychain_set(account: &str, value: &str) -> Result<(), String> {
    keychain_entry(account)
        .set_password(value)
        .map_err(|e| format!("写入钥匙串失败({account}): {e}"))
}

fn keychain_delete(account: &str) {
    let _ = keychain_entry(account).delete_credential();
}

/// 是否走钥匙串（macOS 专用；Windows 暂时保持文件，后续可接 Credential Manager）
fn use_keychain() -> bool {
    cfg!(target_os = "macos")
}

const ACCOUNT_AI: &str = "ai_api_key";
const ACCOUNT_GITHUB: &str = "github_token";

/// 非 macOS：从 secrets.json / 旧 ai-secret.json 读（不碰钥匙串）
fn read_secrets_file(app: &AppHandle) -> Result<AppSecrets, String> {
    let path = secrets_path(app)?;
    if path.exists() {
        let raw = fs::read_to_string(&path).map_err(|e| format!("读取密钥失败: {e}"))?;
        return serde_json::from_str(&raw).map_err(|e| format!("密钥文件损坏: {e}"));
    }
    // 迁移旧版 ai-secret.json
    let legacy = legacy_ai_secret_path(app)?;
    if legacy.exists() {
        let raw = fs::read_to_string(&legacy).map_err(|e| format!("读取密钥失败: {e}"))?;
        let v: serde_json::Value =
            serde_json::from_str(&raw).map_err(|e| format!("密钥文件损坏: {e}"))?;
        let secrets = AppSecrets {
            api_key: v
                .get("apiKey")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string(),
            github_token: String::new(),
        };
        write_secrets_file(app, &secrets)?;
        let _ = fs::remove_file(legacy);
        return Ok(secrets);
    }
    Ok(AppSecrets::default())
}

fn write_secrets_file(app: &AppHandle, secrets: &AppSecrets) -> Result<(), String> {
    let path = secrets_path(app)?;
    let body = serde_json::to_string(secrets).map_err(|e| format!("序列化密钥失败: {e}"))?;
    fs::write(&path, body).map_err(|e| format!("写入密钥失败: {e}"))
}

/// 按需迁移：只把 secrets.json 里的指定字段写入钥匙串，不捎带另一项。
fn migrate_keychain_field(app: &AppHandle, account: &str) -> Result<String, String> {
    let path = secrets_path(app)?;
    if !path.exists() {
        return Ok(String::new());
    }
    let Ok(raw) = fs::read_to_string(&path) else {
        return Ok(String::new());
    };
    let Ok(mut legacy) = serde_json::from_str::<AppSecrets>(&raw) else {
        return Ok(String::new());
    };
    let value = if account == ACCOUNT_AI {
        std::mem::take(&mut legacy.api_key)
    } else {
        std::mem::take(&mut legacy.github_token)
    };
    if value.is_empty() {
        return Ok(String::new());
    }
    let _ = keychain_set(account, &value);
    if legacy.api_key.is_empty() && legacy.github_token.is_empty() {
        let _ = fs::remove_file(&path);
    } else if let Ok(body) = serde_json::to_string(&legacy) {
        let _ = fs::write(&path, body);
    }
    Ok(value)
}

/// 写/删钥匙串一项后，清掉明文文件里对应字段（不读另一项钥匙串）
fn scrub_secrets_file_field(app: &AppHandle, account: &str) {
    let Ok(path) = secrets_path(app) else {
        return;
    };
    if !path.exists() {
        return;
    }
    let Ok(raw) = fs::read_to_string(&path) else {
        return;
    };
    let Ok(mut s) = serde_json::from_str::<AppSecrets>(&raw) else {
        return;
    };
    if account == ACCOUNT_AI {
        s.api_key.clear();
    } else {
        s.github_token.clear();
    }
    if s.api_key.is_empty() && s.github_token.is_empty() {
        let _ = fs::remove_file(path);
    } else if let Ok(body) = serde_json::to_string(&s) {
        let _ = fs::write(path, body);
    }
}

/// 按项读：只读 account 对应那一项，绝不捎带另一项。
fn load_secret_item(app: &AppHandle, account: &str) -> Result<String, String> {
    if use_keychain() {
        if let Some(v) = keychain_get(account)? {
            if !v.is_empty() {
                return Ok(v);
            }
        }
        // 仅当用户主动读这一项时才迁移
        return migrate_keychain_field(app, account);
    }
    let s = read_secrets_file(app)?;
    Ok(if account == ACCOUNT_AI {
        s.api_key
    } else {
        s.github_token
    })
}

/// 按项写：空串直接删该项，不读另一项。
fn save_secret_item(app: &AppHandle, account: &str, value: String) -> Result<(), String> {
    if use_keychain() {
        if value.is_empty() {
            keychain_delete(account);
        } else {
            keychain_set(account, &value)?;
        }
        scrub_secrets_file_field(app, account);
        return Ok(());
    }
    let mut s = read_secrets_file(app)?;
    if account == ACCOUNT_AI {
        s.api_key = value;
    } else {
        s.github_token = value;
    }
    write_secrets_file(app, &s)
}

#[tauri::command]
fn load_ai_secret(app: AppHandle) -> Result<String, String> {
    load_secret_item(&app, ACCOUNT_AI)
}

#[tauri::command]
fn save_ai_secret(app: AppHandle, api_key: String) -> Result<(), String> {
    save_secret_item(&app, ACCOUNT_AI, api_key)
}

#[tauri::command]
fn load_github_secret(app: AppHandle) -> Result<String, String> {
    load_secret_item(&app, ACCOUNT_GITHUB)
}

#[tauri::command]
fn save_github_secret(app: AppHandle, token: String) -> Result<(), String> {
    save_secret_item(&app, ACCOUNT_GITHUB, token)
}

/// 登记授权路径（文件则登记其父目录）
#[tauri::command]
fn register_allowed_path(path: String, policy: State<'_, PathPolicy>) -> Result<String, String> {
    let p = PathBuf::from(&path);
    let root = if p.is_file() || (p.extension().is_some() && !p.is_dir()) {
        p.parent()
            .filter(|x| !x.as_os_str().is_empty())
            .map(|x| x.to_path_buf())
            .ok_or_else(|| "无法解析文件所在目录".to_string())?
    } else {
        p
    };
    // 目录可能尚不存在（极少见）：尝试 normalize
    let registered = if root.exists() {
        policy.add_root(&root)?
    } else {
        let parent = root
            .parent()
            .ok_or_else(|| "目录不存在".to_string())?;
        policy.add_root(parent)?
    };
    Ok(registered.to_string_lossy().to_string())
}

#[tauri::command]
fn list_allowed_paths(policy: State<'_, PathPolicy>) -> Vec<String> {
    policy.list_roots()
}

#[tauri::command]
fn remove_allowed_path(path: String, policy: State<'_, PathPolicy>) -> Result<bool, String> {
    policy.remove_root(Path::new(&path))
}

/// 拖拽/任意路径访问前的授权检查：已授权 → 返回 Ok(路径)；未授权 → Err(需要对话框授权)
#[tauri::command]
fn request_path_access(path: String, policy: State<'_, PathPolicy>) -> Result<String, String> {
    let p = PathBuf::from(&path);
    let allowed = policy.ensure_allowed(&p)?;
    Ok(allowed.to_string_lossy().to_string())
}

#[tauri::command]
async fn read_text_file(path: String, policy: State<'_, PathPolicy>) -> Result<String, String> {
    let allowed = policy.ensure_allowed(Path::new(&path))?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = fs::read(&allowed).map_err(|e| format!("读取失败: {e}"))?;
        let content = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
            String::from_utf8_lossy(&bytes[3..]).to_string()
        } else {
            String::from_utf8_lossy(&bytes).to_string()
        };
        Ok(content)
    })
    .await
    .map_err(|e| format!("任务失败: {e}"))?
}

#[tauri::command]
async fn write_text_file(
    path: String,
    content: String,
    policy: State<'_, PathPolicy>,
) -> Result<(), String> {
    let allowed = policy.ensure_allowed(Path::new(&path))?;
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(parent) = allowed.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
            }
        }
        fs::write(&allowed, content).map_err(|e| format!("写入失败: {e}"))
    })
    .await
    .map_err(|e| format!("任务失败: {e}"))?
}

#[tauri::command]
async fn rename_file(
    old_path: String,
    new_name: String,
    policy: State<'_, PathPolicy>,
) -> Result<String, String> {
    validate_file_name(&new_name)?;
    let old_allowed = policy.ensure_allowed(Path::new(&old_path))?;
    let parent = old_allowed
        .parent()
        .ok_or_else(|| "无法解析父目录".to_string())?;
    let new_path = parent.join(&new_name);
    // 目标也必须仍在授权根内
    let new_allowed = policy.ensure_allowed(&new_path)?;
    tauri::async_runtime::spawn_blocking(move || {
        fs::rename(&old_allowed, &new_allowed).map_err(|e| format!("重命名失败: {e}"))?;
        Ok(new_allowed.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("任务失败: {e}"))?
}

#[tauri::command]
async fn list_dir(path: String, policy: State<'_, PathPolicy>) -> Result<Vec<FileEntry>, String> {
    let allowed = policy.ensure_allowed(Path::new(&path))?;
    tauri::async_runtime::spawn_blocking(move || {
        let entries = fs::read_dir(&allowed).map_err(|e| format!("读取目录失败: {e}"))?;
        let mut out = Vec::new();
        for entry in entries.flatten() {
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let is_dir = p.is_dir();
            // 文件修改时间（毫秒）；目录或 metadata 失败给 0，前端显示「—」
            let mtime = if is_dir {
                0
            } else {
                entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0)
            };
            out.push(FileEntry {
                name,
                path: p.to_string_lossy().to_string(),
                is_dir,
                mtime,
            });
        }
        Ok(out)
    })
    .await
    .map_err(|e| format!("任务失败: {e}"))?
}

#[tauri::command]
async fn delete_file(path: String, policy: State<'_, PathPolicy>) -> Result<(), String> {
    let allowed = policy.ensure_allowed(Path::new(&path))?;
    tauri::async_runtime::spawn_blocking(move || {
        fs::remove_file(&allowed).map_err(|e| format!("删除失败: {e}"))
    })
    .await
    .map_err(|e| format!("任务失败: {e}"))?
}

#[tauri::command]
async fn get_home_dir() -> Result<String, String> {
    Ok(resolve_home()?.to_string_lossy().to_string())
}

/// 快速记录：把一句话写入收件箱（默认 ~/Documents/Inkflow/Inbox/，首次用设置指定）
/// 前端 ready 后拉取暂存的文件关联路径（冷启动双击文件时 RunEvent::Opened 可能早于前端）
#[tauri::command]
fn take_opened_urls(state: State<'_, OpenedUrls>) -> Vec<String> {
    let mut guard = state.0.lock().unwrap();
    let v = std::mem::take(&mut *guard);
    eprintln!("[take_opened_urls] returning {} paths: {:?}", v.len(), v);
    v
}

#[tauri::command]
async fn quick_note(text: String, app: AppHandle) -> Result<String, String> {
    let mut inbox = app
        .path()
        .document_dir()
        .map_err(|e| format!("无法获取文档目录: {e}"))?
        .join("Inkflow")
        .join("Inbox");
    // 设置里可覆盖收件箱路径（暂用 app_data_dir 存配置）
    let cfg_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {e}"))?;
    let cfg_path = cfg_dir.join("quick-note.json");
    if cfg_path.exists() {
        if let Ok(raw) = fs::read_to_string(&cfg_path) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(dir) = v.get("inbox").and_then(|x| x.as_str()) {
                    if !dir.is_empty() {
                        inbox = PathBuf::from(dir);
                    }
                }
            }
        }
    }
    fs::create_dir_all(&inbox).map_err(|e| format!("创建收件箱失败: {e}"))?;
    let ts = chrono_lite_now();
    let file_name = format!("{ts}.md");
    let path = inbox.join(&file_name);
    fs::write(&path, format!("{text}\n")).map_err(|e| format!("写入失败: {e}"))?;
    Ok(path.to_string_lossy().to_string())
}

/// 轻量时间戳（避免引入 chrono 依赖）
fn chrono_lite_now() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    format!("{}", now.as_secs())
}

/// 构建 macOS 原生菜单栏骨架（产品决策 拍板：程序/文件/编辑/窗口，不加格式/视图/插入）
/// 文案跟随系统语言（中文系统显示中文，其他显示英文）
fn build_menu(app: &tauri::App) -> tauri::Result<Menu<tauri::Wry>> {
    let sys_lang = std::env::var("LANG").unwrap_or_default();
    let zh = sys_lang.starts_with("zh");
    let (s_about, s_settings, s_ai_key, s_quit, s_file, s_new, s_open, s_save, s_edit,
         s_undo, s_redo, s_cut, s_copy, s_paste, s_select_all, s_window, s_min, s_zoom, s_front,
         s_undo_import) = if zh {
        ("关于 Inkflow", "设置…", "AI 密钥…", "退出 Inkflow", "文件", "新建", "打开…", "保存",
         "编辑", "撤销", "重做", "剪切", "复制", "粘贴", "全选", "窗口", "最小化", "缩放", "前置全部窗口",
         "撤销上次导入…")
    } else {
        ("About Inkflow", "Settings…", "AI Key…", "Quit Inkflow", "File", "New", "Open…", "Save",
         "Edit", "Undo", "Redo", "Cut", "Copy", "Paste", "Select All", "Window", "Minimize", "Zoom", "Bring All to Front",
         "Undo Last Import…")
    };
    let about = MenuItem::with_id(app, "about", s_about, true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", s_settings, true, None::<&str>)?;
    let ai_key = MenuItem::with_id(app, "ai_key", s_ai_key, true, None::<&str>)?;
    let quit = PredefinedMenuItem::quit(app, Some(s_quit))?;

    let new_file = MenuItem::with_id(app, "new_file", s_new, true, Some("CmdOrCtrl+N"))?;
    let open_file = MenuItem::with_id(app, "open_file", s_open, true, Some("CmdOrCtrl+O"))?;
    let save_file = MenuItem::with_id(app, "save_file", s_save, true, Some("CmdOrCtrl+S"))?;
    // fb8-3：撤销上次导入 → File 菜单尾部（无快捷键，避免与 Cmd+Shift+Z 重做冲突）
    let undo_import = MenuItem::with_id(app, "undo_import", s_undo_import, true, None::<&str>)?;
    let file_sep = PredefinedMenuItem::separator(app)?;

    let undo = PredefinedMenuItem::undo(app, Some(s_undo))?;
    let redo = PredefinedMenuItem::redo(app, Some(s_redo))?;
    let cut = PredefinedMenuItem::cut(app, Some(s_cut))?;
    let copy = PredefinedMenuItem::copy(app, Some(s_copy))?;
    let paste = PredefinedMenuItem::paste(app, Some(s_paste))?;
    let select_all = PredefinedMenuItem::select_all(app, Some(s_select_all))?;

    let minimize = PredefinedMenuItem::minimize(app, Some(s_min))?;
    let fullscreen = PredefinedMenuItem::fullscreen(app, Some(s_zoom))?;
    let front = PredefinedMenuItem::bring_all_to_front(app, Some(s_front))?;

    let app_menu = Submenu::with_items(
        app,
        "Inkflow",
        true,
        &[&about, &settings, &ai_key, &quit],
    )?;
    let file_menu = Submenu::with_items(
        app,
        s_file,
        true,
        &[&new_file, &open_file, &save_file, &file_sep, &undo_import],
    )?;
    let edit_menu = Submenu::with_items(
        app,
        s_edit,
        true,
        &[&undo, &redo, &cut, &copy, &paste, &select_all],
    )?;
    let window_menu = Submenu::with_items(app, s_window, true, &[&minimize, &fullscreen, &front])?;

    Menu::with_items(app, &[&app_menu, &file_menu, &edit_menu, &window_menu])
}

/// 全局快捷键：⌘⇧K 快速记录浮窗 / ⌥⌘P 主窗口 / ⌥⌘L 留接口不绑定
fn setup_global_shortcuts(app: &tauri::App) -> Result<(), String> {
    let quick_note = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::KeyK);
    let show_main = Shortcut::new(Some(Modifiers::SUPER | Modifiers::ALT), Code::KeyP);
    // ⌥⌘L 留接口：不实际绑定（标「待验证」）

    app.global_shortcut().on_shortcut(quick_note, |app, _event, event| {
        if event.state() == ShortcutState::Pressed {
            let _ = show_quick_note(app);
        }
    }).map_err(|e| format!("注册快捷键失败: {e}"))?;

    app.global_shortcut().on_shortcut(show_main, |app, _event, event| {
        if event.state() == ShortcutState::Pressed {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }
    }).map_err(|e| format!("注册快捷键失败: {e}"))?;

    Ok(())
}

/// 显示/创建快速记录浮窗
fn show_quick_note(app: &AppHandle) -> tauri::Result<()> {
    // 语言检测（与菜单栏一致）：zh → 中文，其他 → 英文
    let sys_lang = std::env::var("LANG").unwrap_or_default();
    let zh = sys_lang.starts_with("zh");
    let (title, lang) = if zh { ("快速记录", "zh") } else { ("Quick Note", "en") };

    if let Some(win) = app.get_webview_window("quick-note") {
        let _ = win.set_title(title);
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    tauri::WebviewWindowBuilder::new(
        app,
        "quick-note",
        tauri::WebviewUrl::App(format!("desktop/quick-note.html?lang={lang}").into()),
    )
    .title(title)
    .inner_size(420.0, 160.0)
    .resizable(false)
    .decorations(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .build()?;
    Ok(())
}

/// 文件关联打开：暂存待前端消费的路径（RunEvent::Opened 在窗口创建前可能触发）
#[derive(Default)]
struct OpenedUrls(Mutex<Vec<String>>);

/// 从命令行参数/单实例转发中提取 .md/.markdown 文件路径
fn extract_md_paths(args: &[String]) -> Vec<String> {
    args.iter()
        .filter(|a| {
            let lower = a.to_lowercase();
            lower.ends_with(".md") || lower.ends_with(".markdown")
        })
        .cloned()
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // 单实例：第二个实例带文件参数 → 路径入暂存 + 发空信号唤醒前端拉取（fb10 A 方案：暂存唯一源）
            let urls = extract_md_paths(&args);
            if !urls.is_empty() {
                app.state::<OpenedUrls>().0.lock().unwrap().extend(urls.clone());
                eprintln!("[single-instance] stored {:?}, waking main window", urls);
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
                let _ = app.emit("opened", Vec::<String>::new());
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(OpenedUrls::default())
        .setup(|app| {
            // 菜单栏骨架
            let menu = build_menu(app)?;
            app.set_menu(menu)?;
            // 全局快捷键
            setup_global_shortcuts(app)?;

            // 冷启动：命令行/启动参数携带的 md 路径（双击文件打开应用）
            let argv: Vec<String> = std::env::args().collect();
            eprintln!("[setup] argv: {:?}", argv);
            let urls = extract_md_paths(&argv);
            if !urls.is_empty() {
                eprintln!("[setup] cold-start md paths: {:?}", urls);
                app.state::<OpenedUrls>().0.lock().unwrap().extend(urls);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // 浮窗失去焦点自动隐藏（快速记录习惯）
            if window.label() == "quick-note" {
                if let WindowEvent::Focused(false) = event {
                    let _ = window.hide();
                }
            }
        })
        .manage(PathPolicy::with_defaults())
        .invoke_handler(tauri::generate_handler![
            register_allowed_path,
            list_allowed_paths,
            remove_allowed_path,
            request_path_access,
            read_text_file,
            write_text_file,
            delete_file,
            list_dir,
            rename_file,
            get_home_dir,
            load_ai_secret,
            save_ai_secret,
            load_github_secret,
            save_github_secret,
            take_opened_urls,
            quick_note
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            match event {
                // fb10 A 方案：不再在 Ready 时 drain+emit（webview 前端此时尚未 listen，emit 丢失且暂存被清空 = 冷启动双击丢路径根因）
                // 路径一律留在暂存区，由前端 listen 建立后 invoke take_opened_urls 主动拉取（drain 单消费，无丢无重）
                tauri::RunEvent::Opened { urls } => {
                    // macOS/Win：文件关联打开（双击 md / 右键打开方式）
                    eprintln!("[opened-event] received {} urls: {:?}", urls.len(), urls);
                    let paths: Vec<String> = urls
                        .iter()
                        .filter_map(|u| {
                            // 文件关联通常是 file:// URL
                            if u.scheme() == "file" {
                                u.to_file_path().ok().map(|p| p.to_string_lossy().to_string())
                            } else {
                                Some(u.to_string())
                            }
                        })
                        .collect();
                    if paths.is_empty() {
                        return;
                    }
                    // 路径入暂存（唯一源），发空信号让前端拉取（payload 不承载路径，前端只听拉取动作）
                    app.state::<OpenedUrls>().0.lock().unwrap().extend(paths.clone());
                    eprintln!("[opened-event] stored {:?}, emitting wake signal", paths);
                    let _ = app.emit("opened", Vec::<String>::new());
                }
                tauri::RunEvent::MenuEvent(menu_event) => {
                    // 自定义菜单项桥接：about/settings/ai_key/new_file/open_file/save_file
                    // → emit "menu-event"，前端 listen 统一处理（0.9.2 反馈1：菜单无响应修复）
                    let id = menu_event.id().as_ref();
                    eprintln!("[menu-event] id: {id}");
                    let _ = app.emit("menu-event", id);
                }
                _ => {}
            }
        });
}
