use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

use crate::fsutil;
use crate::net;

const MAX_BLOB_BYTES: usize = 200 * 1024 * 1024;
const SAFE_BLOB_EXTENSIONS: [&str; 5] = ["txt", "log", "json", "md", "csv"];

fn is_safe_blob_extension(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            let lower = extension.to_ascii_lowercase();
            SAFE_BLOB_EXTENSIONS.contains(&lower.as_str())
        })
        .unwrap_or(false)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveBlobPayload {
    pub file_name: String,
    #[serde(default)]
    pub relative_path: String,
    #[serde(default)]
    pub directory: String,
    pub data: String,
}

#[derive(Debug, Serialize)]
pub struct SaveBlobResult {
    pub saved: bool,
    pub path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteDownloadFilesPayload {
    #[serde(default)]
    pub directory: String,
    #[serde(default)]
    pub relative_path: String,
    pub file_name: String,
    #[serde(default = "default_delete_final")]
    pub delete_final: bool,
}

fn default_delete_final() -> bool {
    true
}

#[tauri::command]
pub async fn dialog_pick_directory(
    app: AppHandle,
    current: String,
) -> Result<Option<String>, String> {
    let initial = fsutil::safe_base_directory(&app, &current)
        .unwrap_or_else(|_| fsutil::default_download_root(&app).unwrap_or_default());
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let mut dialog = app.dialog().file().set_title("选择下载目录");
    if !initial.as_os_str().is_empty() && initial.exists() {
        dialog = dialog.set_directory(initial.clone());
    }
    dialog.pick_folder(move |selection| {
        let _ = sender.send(selection);
    });
    let selection = receiver.await.map_err(|error| error.to_string())?;
    match selection {
        Some(file_path) => {
            let path = file_path.into_path().map_err(|error| error.to_string())?;
            let approved = fsutil::approve_directory(&app, &path.to_string_lossy())?;
            Ok(Some(approved))
        }
        None => Ok(None),
    }
}

#[tauri::command]
pub async fn shell_open_external(app: AppHandle, url: String) -> Result<(), String> {
    if !net::is_allowed_external_url(&url) {
        return Err("仅支持打开 http/https 链接".into());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn shell_open_qq_group(app: AppHandle, group: String) -> Result<(), String> {
    let group = group.trim();
    if !(5..=15).contains(&group.len()) || !group.chars().all(|ch| ch.is_ascii_digit()) {
        return Err("QQ 群号无效".into());
    }
    let url = format!(
        "mqqapi://card/show_pslcard?src_type=internal&version=1&uin={group}&card_type=group&source=qrcode"
    );
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn shell_open_file(app: AppHandle, target: String) -> Result<(), String> {
    if target.is_empty() {
        return Err("文件路径为空".into());
    }
    if !fsutil::is_approved_local_file(&app, &target) {
        return Err("不允许打开下载目录之外的文件".into());
    }
    app.opener()
        .open_path(target, None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn shell_delete_file(app: AppHandle, target: String) -> Result<(), String> {
    if target.trim().is_empty() {
        return Err("文件路径为空".into());
    }
    if !fsutil::is_approved_local_file(&app, &target) {
        return Err("不允许删除下载目录之外的文件".into());
    }
    let path = std::path::Path::new(&target);
    if !path.exists() {
        return Ok(());
    }
    if !path.is_file() {
        return Err("仅支持删除文件".into());
    }
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub async fn download_delete_files(
    app: AppHandle,
    payload: DeleteDownloadFilesPayload,
) -> Result<(), String> {
    let base = fsutil::safe_base_directory(&app, &payload.directory)?;
    let target = fsutil::safe_target(&base, &payload.relative_path, &payload.file_name)?;
    if let Some(parent) = target.parent() {
        if parent.exists() {
            fsutil::ensure_canonical_within(&base, parent)?;
        }
    }
    let part = fsutil::part_path(&target);
    let meta = fsutil::part_meta_path(&part);
    let paths = if payload.delete_final {
        vec![target, part, meta]
    } else {
        vec![part, meta]
    };
    for path in paths {
        match std::fs::remove_file(&path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn shell_show_in_folder(app: AppHandle, target: String) -> Result<(), String> {
    if target.is_empty() {
        return Err("文件路径为空".into());
    }
    if !fsutil::is_approved_local_file(&app, &target) {
        return Err("不允许显示下载目录之外的文件".into());
    }
    app.opener()
        .reveal_item_in_dir(target)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn app_notify(app: AppHandle, title: String, body: String) {
    let title = if title.is_empty() {
        "GH Release Downloader".to_string()
    } else {
        title
    };
    let _ = app.notification().builder().title(title).body(body).show();
}

#[tauri::command]
pub async fn file_save_blob(
    app: AppHandle,
    payload: SaveBlobPayload,
) -> Result<SaveBlobResult, String> {
    let base = fsutil::safe_base_directory(&app, &payload.directory)?;
    let target = fsutil::safe_target(&base, &payload.relative_path, &payload.file_name)?;
    if !is_safe_blob_extension(&target) {
        return Err("该命令仅支持保存文本、日志或 JSON 文件".into());
    }
    if payload.data.len() > MAX_BLOB_BYTES / 3 * 4 + 1024 {
        return Err("非法的文件数据".into());
    }
    let data = base64::engine::general_purpose::STANDARD
        .decode(payload.data.as_bytes())
        .map_err(|_| "非法的文件数据".to_string())?;
    if data.len() > MAX_BLOB_BYTES {
        return Err("非法的文件数据".into());
    }
    if let Some(parent) = target.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|error| error.to_string())?;
        fsutil::ensure_canonical_within(&base, parent)?;
    }
    tokio::fs::write(&target, data)
        .await
        .map_err(|error| error.to_string())?;
    Ok(SaveBlobResult {
        saved: true,
        path: target.to_string_lossy().to_string(),
    })
}
