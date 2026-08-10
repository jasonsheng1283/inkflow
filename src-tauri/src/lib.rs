// Inkflow Tauri 后端 — 本地文件读写（带路径白名单）
// 安全策略：仅允许访问「用户显式授权根」下的路径；启动时注入 $HOME；
// 打开文件/文件夹时由前端 register_allowed_path 登记。

use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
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

    fn with_home() -> Self {
        let policy = Self::new();
        if let Ok(home) = resolve_home() {
            let _ = policy.add_root(&home);
        }
        policy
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

fn read_secrets(app: &AppHandle) -> Result<AppSecrets, String> {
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
        write_secrets(app, &secrets)?;
        let _ = fs::remove_file(legacy);
        return Ok(secrets);
    }
    Ok(AppSecrets::default())
}

fn write_secrets(app: &AppHandle, secrets: &AppSecrets) -> Result<(), String> {
    let path = secrets_path(app)?;
    let body = serde_json::to_string(secrets).map_err(|e| format!("序列化密钥失败: {e}"))?;
    fs::write(&path, body).map_err(|e| format!("写入密钥失败: {e}"))
}

#[tauri::command]
fn load_ai_secret(app: AppHandle) -> Result<String, String> {
    Ok(read_secrets(&app)?.api_key)
}

#[tauri::command]
fn save_ai_secret(app: AppHandle, api_key: String) -> Result<(), String> {
    let mut s = read_secrets(&app)?;
    s.api_key = api_key;
    write_secrets(&app, &s)
}

#[tauri::command]
fn load_github_secret(app: AppHandle) -> Result<String, String> {
    Ok(read_secrets(&app)?.github_token)
}

#[tauri::command]
fn save_github_secret(app: AppHandle, token: String) -> Result<(), String> {
    let mut s = read_secrets(&app)?;
    s.github_token = token;
    write_secrets(&app, &s)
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
            out.push(FileEntry {
                name,
                path: p.to_string_lossy().to_string(),
                is_dir,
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(PathPolicy::with_home())
        .invoke_handler(tauri::generate_handler![
            register_allowed_path,
            read_text_file,
            write_text_file,
            delete_file,
            list_dir,
            rename_file,
            get_home_dir,
            load_ai_secret,
            save_ai_secret,
            load_github_secret,
            save_github_secret
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
