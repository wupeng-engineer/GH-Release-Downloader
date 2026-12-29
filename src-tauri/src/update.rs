use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::AsyncWriteExt;

use crate::fsutil;
use crate::net::{self, HttpClient};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDownloadOptions {
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub file_name: String,
    #[serde(default)]
    pub urls: Vec<String>,
    #[serde(default)]
    pub expected_digest: Option<String>,
}

pub struct UpdateState {
    pending: Mutex<Option<PathBuf>>,
}

impl UpdateState {
    pub fn new() -> Self {
        Self {
            pending: Mutex::new(None),
        }
    }

    fn set_pending(&self, path: Option<PathBuf>) {
        if let Ok(mut pending) = self.pending.lock() {
            *pending = path;
        }
    }

    fn pending(&self) -> Option<PathBuf> {
        self.pending.lock().ok().and_then(|pending| pending.clone())
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateEvent {
    #[serde(rename = "type")]
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    mode: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    percent: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    transferred: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    total: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

impl UpdateEvent {
    fn simple(kind: &'static str, mode: Option<&'static str>) -> Self {
        Self {
            kind,
            mode,
            percent: None,
            transferred: None,
            total: None,
            file_path: None,
            message: None,
        }
    }
}

fn emit(app: &AppHandle, event: UpdateEvent) {
    let _ = app.emit("update:event", event);
}

fn sanitize_update_file_name(raw: &str, url: &str) -> Result<String, String> {
    let mut name = raw.trim().to_string();
    if name.is_empty() {
        if let Ok(parsed) = url::Url::parse(url) {
            if let Some(segment) = parsed
                .path_segments()
                .and_then(|mut segments| segments.next_back())
            {
                name = segment.to_string();
            }
        }
    }
    let normalized = name.replace('\\', "/");
    let base = normalized.rsplit('/').next().unwrap_or("").to_string();
    if base.is_empty() || base.len() > 200 || base == "." || base == ".." {
        return Err("更新文件名无效".into());
    }
    let allowed_chars = base
        .strip_prefix("GHRD-")
        .map(|rest| {
            !rest.is_empty()
                && rest
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '+' | '-'))
        })
        .unwrap_or(false);
    let lower = base.to_lowercase();
    let allowed_ext = [".exe", ".msi", ".zip", ".dmg", ".appimage", ".deb", ".apk"]
        .iter()
        .any(|ext| lower.ends_with(ext));
    if !allowed_chars || !allowed_ext {
        return Err("更新文件名无效".into());
    }
    Ok(base)
}

fn is_allowed_app_update_url(raw: &str) -> bool {
    if !net::is_allowed_update_asset_url(raw) {
        return false;
    }
    match url::Url::parse(raw) {
        Ok(url) => {
            url.host_str() == Some("github.com")
                && url
                    .path()
                    .to_ascii_lowercase()
                    .starts_with("/wupeng-engineer/gh-release-downloader/releases/download/")
        }
        Err(_) => false,
    }
}

fn normalize_update_digest(raw: Option<&str>) -> Result<Option<String>, String> {
    let Some(value) = raw.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    let lower = value.to_lowercase();
    let hex = lower.strip_prefix("sha256:").unwrap_or(&lower);
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Ok(Some(hex.to_string()))
    } else {
        Err("更新包校验摘要无效".into())
    }
}

/// Build the ordered download candidates. Mirror URLs are only accepted when
/// they wrap the original GitHub asset URL and a SHA-256 digest is available.
fn update_download_candidates(
    url: &str,
    urls: &[String],
    expected_digest: &Option<String>,
) -> Result<Vec<String>, String> {
    if !is_allowed_app_update_url(url) {
        return Err("不支持的更新下载地址".into());
    }
    let mut candidates: Vec<String> = Vec::new();
    for candidate in urls {
        let candidate = candidate.trim();
        if candidate.is_empty() {
            continue;
        }
        if candidate == url {
            if !candidates.iter().any(|item| item == url) {
                candidates.push(url.to_string());
            }
            continue;
        }
        if expected_digest.is_none()
            || !candidate.ends_with(url)
            || !net::is_allowed_download_url(candidate)
        {
            continue;
        }
        if !candidates.iter().any(|item| item == candidate) {
            candidates.push(candidate.to_string());
        }
    }
    if !candidates.iter().any(|item| item == url) {
        candidates.push(url.to_string());
    }
    Ok(candidates)
}

#[tauri::command]
pub async fn update_download(
    app: AppHandle,
    state: State<'_, UpdateState>,
    http: State<'_, HttpClient>,
    options: UpdateDownloadOptions,
) -> Result<(), String> {
    if options.mode == "incremental" {
        return Err("当前桌面版本不支持增量更新，请使用完整安装包".into());
    }
    let url = options.url.trim().to_string();
    let expected_digest = normalize_update_digest(options.expected_digest.as_deref())?
        .ok_or_else(|| "更新包缺少 SHA-256 摘要，无法校验".to_string())?;
    let candidates =
        update_download_candidates(&url, &options.urls, &Some(expected_digest.clone()))?;
    let file_name = sanitize_update_file_name(&options.file_name, &url)?;
    state.set_pending(None);
    let client = http.0.clone();
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut last_error = String::from("更新下载失败");
        for (index, candidate) in candidates.iter().enumerate() {
            match download_full_update(
                &app_handle,
                &client,
                candidate,
                &file_name,
                Some(expected_digest.as_str()),
            )
            .await
            {
                Ok(()) => return,
                Err(message) => {
                    last_error = message;
                    if index + 1 < candidates.len() {
                        emit(
                            &app_handle,
                            UpdateEvent {
                                percent: Some(0.0),
                                transferred: Some(0),
                                total: None,
                                ..UpdateEvent::simple("progress", Some("full"))
                            },
                        );
                    }
                }
            }
        }
        app_handle.state::<UpdateState>().set_pending(None);
        emit(
            &app_handle,
            UpdateEvent {
                message: Some(last_error),
                percent: None,
                transferred: None,
                total: None,
                file_path: None,
                ..UpdateEvent::simple("error", Some("full"))
            },
        );
    });
    Ok(())
}

async fn download_full_update(
    app: &AppHandle,
    client: &reqwest::Client,
    url: &str,
    file_name: &str,
    expected_digest: Option<&str>,
) -> Result<(), String> {
    let dir = fsutil::app_data_dir(app)?.join("updates");
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|error| error.to_string())?;
    let target = dir.join(file_name);
    let part = fsutil::part_path(&target);

    let mut headers = reqwest::header::HeaderMap::new();
    let user_agent = format!("GHRD/{}", app.package_info().version);
    if let Ok(value) = reqwest::header::HeaderValue::from_str(&user_agent) {
        headers.insert(reqwest::header::USER_AGENT, value);
    }
    headers.insert(
        reqwest::header::ACCEPT,
        reqwest::header::HeaderValue::from_static("application/octet-stream"),
    );

    let response = net::fetch_with_validated_redirects(client, url, &headers)
        .await
        .map_err(|error| error.message)?;
    if !response.status().is_success() {
        return Err(format!(
            "更新下载失败（HTTP {}）",
            response.status().as_u16()
        ));
    }
    let total = response.content_length().filter(|len| *len > 0);
    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&part)
        .await
        .map_err(|error| error.to_string())?;
    let mut received: u64 = 0;
    let mut last_emit = Instant::now();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|error| error.to_string())?;
        file.write_all(&bytes)
            .await
            .map_err(|error| error.to_string())?;
        received += bytes.len() as u64;
        let now = Instant::now();
        if now.duration_since(last_emit) >= Duration::from_millis(200) {
            last_emit = now;
            emit(
                app,
                UpdateEvent {
                    percent: total.map(|len| (received as f64 / len as f64 * 100.0).min(100.0)),
                    transferred: Some(received),
                    total,
                    ..UpdateEvent::simple("progress", Some("full"))
                },
            );
        }
    }
    file.flush().await.map_err(|error| error.to_string())?;
    drop(file);
    drop(stream);

    let _ = tokio::fs::remove_file(&target).await;
    tokio::fs::rename(&part, &target)
        .await
        .map_err(|error| error.to_string())?;
    if let Some(expected) = expected_digest {
        match fsutil::sha256_file(&target).await {
            Ok(actual) if actual.eq_ignore_ascii_case(expected) => {}
            Ok(_) => {
                let _ = tokio::fs::remove_file(&target).await;
                return Err("更新包 SHA-256 校验失败".into());
            }
            Err(error) => {
                let _ = tokio::fs::remove_file(&target).await;
                return Err(error);
            }
        }
    }
    app.state::<UpdateState>().set_pending(Some(target.clone()));
    emit(
        app,
        UpdateEvent {
            percent: Some(100.0),
            transferred: Some(received),
            total,
            file_path: Some(target.to_string_lossy().to_string()),
            ..UpdateEvent::simple("downloaded", Some("full"))
        },
    );
    Ok(())
}

#[tauri::command]
pub async fn update_install(app: AppHandle, state: State<'_, UpdateState>) -> Result<(), String> {
    let file_path = state
        .pending()
        .ok_or_else(|| "没有可安装的更新包，请重新下载".to_string())?;
    let updates_dir = fsutil::app_data_dir(&app)?.join("updates");
    if !fsutil::is_within(&updates_dir, &file_path) || !Path::new(&file_path).is_file() {
        return Err("没有可安装的更新包，请重新下载".into());
    }
    let path_string = file_path.to_string_lossy().to_string();
    emit(
        &app,
        UpdateEvent {
            file_path: Some(path_string.clone()),
            ..UpdateEvent::simple("installing", Some("full"))
        },
    );
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(path_string, None::<&str>)
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::{
        is_allowed_app_update_url, normalize_update_digest, sanitize_update_file_name,
        update_download_candidates,
    };

    #[test]
    fn update_file_name_requires_ghrd_prefix_and_installer_extension() {
        assert_eq!(
            sanitize_update_file_name(
                "GHRD-2.7.3-windows-x64-setup.exe",
                "https://github.com/owner/repo/releases/download/v2.7.3/GHRD-2.7.3-windows-x64-setup.exe"
            )
            .unwrap(),
            "GHRD-2.7.3-windows-x64-setup.exe"
        );
        assert_eq!(
            sanitize_update_file_name(
                "",
                "https://github.com/owner/repo/releases/download/v2.7.3/GHRD-2.7.3-android-release.apk"
            )
            .unwrap(),
            "GHRD-2.7.3-android-release.apk"
        );
        assert!(sanitize_update_file_name("evil.exe", "https://github.com/x").is_err());
        assert!(sanitize_update_file_name("GHRD-2.7.3.exe", "https://github.com/x").is_ok());
        assert!(sanitize_update_file_name("GHRD-2.7.3.txt", "https://github.com/x").is_err());
        assert!(sanitize_update_file_name("GHRD-../evil.exe", "https://github.com/x").is_err());
        assert!(sanitize_update_file_name(
            &format!("GHRD-{}.exe", "a".repeat(300)),
            "https://github.com/x"
        )
        .is_err());
    }

    #[test]
    fn update_digest_must_be_sha256() {
        assert_eq!(normalize_update_digest(None).unwrap(), None);
        let hex = "a".repeat(64);
        assert_eq!(
            normalize_update_digest(Some(&format!("SHA256:{}", hex.to_uppercase()))).unwrap(),
            Some(hex)
        );
        assert!(normalize_update_digest(Some("md5:abc")).is_err());
        assert!(normalize_update_digest(Some(&"z".repeat(64))).is_err());
    }

    #[test]
    fn update_candidates_allow_mirrors_only_with_digest() {
        let url = "https://github.com/wupeng-engineer/GH-Release-Downloader/releases/download/v3.0.0/GHRD-3.0.0-windows-x64-setup.exe";
        let mirror = format!("https://gh-proxy.org/{url}");
        let digest = Some("a".repeat(64));
        let list = vec![mirror.clone(), url.to_string()];
        assert!(is_allowed_app_update_url(url));
        assert!(!is_allowed_app_update_url(
            "https://github.com/owner/repo/releases/download/v3.0.0/GHRD-3.0.0-windows-x64-setup.exe"
        ));
        assert_eq!(
            update_download_candidates(url, &list, &digest).unwrap(),
            vec![mirror.clone(), url.to_string()]
        );
        assert_eq!(
            update_download_candidates(url, &list, &None).unwrap(),
            vec![url.to_string()]
        );
        let invalid = vec!["https://evil.example/x.exe".to_string()];
        assert_eq!(
            update_download_candidates(url, &invalid, &digest).unwrap(),
            vec![url.to_string()]
        );
        assert!(update_download_candidates("https://example.com/x.exe", &[], &digest).is_err());
    }
}
