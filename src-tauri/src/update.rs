use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::AsyncWriteExt;

use crate::fsutil;
use crate::net::{self, HttpClient};

const OFFICIAL_RELEASE_API_URL: &str =
    "https://api.github.com/repos/wupeng-engineer/GH-Release-Downloader/releases/latest";
const MAX_UPDATE_BYTES: u64 = 4 * 1024 * 1024 * 1024;
const MAX_UPDATE_METADATA_BYTES: usize = 2 * 1024 * 1024;
const UPDATE_METADATA_TIMEOUT: Duration = Duration::from_secs(20);
const UPDATE_IDLE_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDownloadOptions {
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub urls: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct OfficialRelease {
    #[serde(default)]
    assets: Vec<OfficialAsset>,
}

#[derive(Debug, Deserialize)]
struct OfficialAsset {
    #[serde(default)]
    name: String,
    #[serde(default)]
    browser_download_url: String,
    #[serde(default)]
    size: u64,
    #[serde(default)]
    digest: Option<String>,
}

#[derive(Debug, Clone)]
struct TrustedUpdate {
    name: String,
    url: String,
    digest: String,
    size: u64,
}

#[derive(Debug, Clone)]
struct PendingUpdate {
    path: PathBuf,
    digest: String,
    size: u64,
}

pub struct UpdateState {
    pending: Mutex<Option<PendingUpdate>>,
    in_flight: Mutex<bool>,
}

impl UpdateState {
    pub fn new() -> Self {
        Self {
            pending: Mutex::new(None),
            in_flight: Mutex::new(false),
        }
    }

    fn set_pending(&self, next: Option<PendingUpdate>) {
        if let Ok(mut pending) = self.pending.lock() {
            *pending = next;
        }
    }

    fn pending(&self) -> Option<PendingUpdate> {
        self.pending.lock().ok().and_then(|pending| pending.clone())
    }

    fn try_begin(&self) -> Result<(), String> {
        let mut in_flight = self
            .in_flight
            .lock()
            .map_err(|_| "更新状态不可用".to_string())?;
        if *in_flight {
            return Err("更新包正在下载中，请稍候".into());
        }
        *in_flight = true;
        Ok(())
    }

    fn finish(&self) {
        if let Ok(mut in_flight) = self.in_flight.lock() {
            *in_flight = false;
        }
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

/// Extract the trusted asset metadata from the official latest-release API
/// response. The renderer never supplies the update digest.
fn trusted_update_from_release(raw: &[u8], requested_url: &str) -> Result<TrustedUpdate, String> {
    let release: OfficialRelease =
        serde_json::from_slice(raw).map_err(|_| "更新服务返回了无法解析的版本信息".to_string())?;
    let asset = release
        .assets
        .into_iter()
        .find(|asset| asset.browser_download_url.trim() == requested_url.trim())
        .ok_or_else(|| "更新包不属于官方最新 Release".to_string())?;
    let url = asset.browser_download_url.trim().to_string();
    if !is_allowed_app_update_url(&url) {
        return Err("不支持的更新下载地址".into());
    }
    let name = sanitize_update_file_name(&asset.name, &url)?;
    let digest = normalize_update_digest(asset.digest.as_deref())?
        .ok_or_else(|| "官方 Release 资产缺少 SHA-256 摘要，无法安全更新".to_string())?;
    if asset.size == 0 || asset.size > MAX_UPDATE_BYTES {
        return Err("官方 Release 资产大小无效".into());
    }
    Ok(TrustedUpdate {
        name,
        url,
        digest,
        size: asset.size,
    })
}

async fn fetch_trusted_update(
    client: &reqwest::Client,
    requested_url: &str,
    version: &str,
) -> Result<TrustedUpdate, String> {
    let mut headers = reqwest::header::HeaderMap::new();
    if let Ok(value) = reqwest::header::HeaderValue::from_str(&format!("GHRD/{version}")) {
        headers.insert(reqwest::header::USER_AGENT, value);
    }
    headers.insert(
        reqwest::header::ACCEPT,
        reqwest::header::HeaderValue::from_static("application/vnd.github+json"),
    );
    let credentials = crate::secrets::read_credentials();
    if !credentials.github_token.is_empty() {
        if let Ok(value) =
            reqwest::header::HeaderValue::from_str(&format!("Bearer {}", credentials.github_token))
        {
            headers.insert(reqwest::header::AUTHORIZATION, value);
        }
    }
    let response = net::fetch_with_validated_redirects(client, OFFICIAL_RELEASE_API_URL, &headers)
        .await
        .map_err(|error| error.message)?;
    if !response.status().is_success() {
        return Err(format!(
            "获取官方更新信息失败（HTTP {}）",
            response.status().as_u16()
        ));
    }
    let body = tokio::time::timeout(UPDATE_METADATA_TIMEOUT, response.bytes())
        .await
        .map_err(|_| "获取官方更新信息超时".to_string())?
        .map_err(|error| error.to_string())?;
    if body.len() > MAX_UPDATE_METADATA_BYTES {
        return Err("官方更新信息过大".into());
    }
    trusted_update_from_release(&body, requested_url)
}

/// Build the ordered download candidates. Mirror URLs are only accepted when
/// they wrap the official GitHub asset URL; the digest always comes from the
/// official release metadata.
fn update_download_candidates(url: &str, urls: &[String]) -> Result<Vec<String>, String> {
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
        if !candidate.ends_with(url) || !net::is_allowed_download_url(candidate) {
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
    let trusted =
        fetch_trusted_update(&http.0, &url, &app.package_info().version.to_string()).await?;
    let candidates = update_download_candidates(&trusted.url, &options.urls)?;
    state.try_begin()?;
    state.set_pending(None);
    let client = http.0.clone();
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut last_error = String::from("更新下载失败");
        let mut succeeded = false;
        for (index, candidate) in candidates.iter().enumerate() {
            match download_full_update(
                &app_handle,
                &client,
                candidate,
                &trusted.name,
                &trusted.digest,
                trusted.size,
            )
            .await
            {
                Ok(()) => {
                    succeeded = true;
                    break;
                }
                Err(message) => {
                    last_error = message;
                    if index + 1 < candidates.len() {
                        emit(
                            &app_handle,
                            UpdateEvent {
                                percent: Some(0.0),
                                transferred: Some(0),
                                total: Some(trusted.size),
                                ..UpdateEvent::simple("progress", Some("full"))
                            },
                        );
                    }
                }
            }
        }
        let state = app_handle.state::<UpdateState>();
        state.finish();
        if !succeeded {
            state.set_pending(None);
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
        }
    });
    Ok(())
}

async fn download_full_update(
    app: &AppHandle,
    client: &reqwest::Client,
    url: &str,
    file_name: &str,
    expected_digest: &str,
    expected_size: u64,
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
    headers.insert(
        reqwest::header::ACCEPT_ENCODING,
        reqwest::header::HeaderValue::from_static("identity"),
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
    if let Some(length) = response.content_length() {
        if length != expected_size {
            return Err("更新包大小与官方记录不一致".into());
        }
    }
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
    loop {
        let chunk = tokio::time::timeout(UPDATE_IDLE_TIMEOUT, stream.next())
            .await
            .map_err(|_| "更新下载超时，请检查网络后重试".to_string())?;
        let Some(chunk) = chunk else {
            break;
        };
        let bytes = chunk.map_err(|error| error.to_string())?;
        received = received
            .checked_add(bytes.len() as u64)
            .ok_or_else(|| "更新包大小异常".to_string())?;
        if received > expected_size {
            return Err("更新包大小与官方记录不一致".into());
        }
        file.write_all(&bytes)
            .await
            .map_err(|error| error.to_string())?;
        let now = Instant::now();
        if now.duration_since(last_emit) >= Duration::from_millis(200) {
            last_emit = now;
            emit(
                app,
                UpdateEvent {
                    percent: Some((received as f64 / expected_size as f64 * 100.0).min(100.0)),
                    transferred: Some(received),
                    total: Some(expected_size),
                    ..UpdateEvent::simple("progress", Some("full"))
                },
            );
        }
    }
    file.flush().await.map_err(|error| error.to_string())?;
    drop(file);
    drop(stream);

    if received != expected_size {
        return Err(format!(
            "更新包大小与官方记录不一致（预期 {expected_size}，实际 {received}）"
        ));
    }
    let actual = fsutil::sha256_file(&part).await.map_err(|error| error.to_string())?;
    if !actual.eq_ignore_ascii_case(expected_digest) {
        let _ = tokio::fs::remove_file(&part).await;
        return Err("更新包 SHA-256 校验失败".into());
    }
    tokio::fs::rename(&part, &target)
        .await
        .map_err(|error| error.to_string())?;
    app.state::<UpdateState>().set_pending(Some(PendingUpdate {
        path: target.clone(),
        digest: expected_digest.to_string(),
        size: expected_size,
    }));
    emit(
        app,
        UpdateEvent {
            percent: Some(100.0),
            transferred: Some(received),
            total: Some(expected_size),
            file_path: Some(target.to_string_lossy().to_string()),
            ..UpdateEvent::simple("downloaded", Some("full"))
        },
    );
    Ok(())
}

#[tauri::command]
pub async fn update_install(app: AppHandle, state: State<'_, UpdateState>) -> Result<(), String> {
    let pending = state
        .pending()
        .ok_or_else(|| "没有可安装的更新包，请重新下载".to_string())?;
    let file_path = pending.path;
    let updates_dir = fsutil::app_data_dir(&app)?.join("updates");
    let canonical_updates = tokio::fs::canonicalize(&updates_dir)
        .await
        .map_err(|_| "没有可安装的更新包，请重新下载".to_string())?;
    let canonical_file = tokio::fs::canonicalize(&file_path)
        .await
        .map_err(|_| "没有可安装的更新包，请重新下载".to_string())?;
    if !canonical_file.starts_with(&canonical_updates) || !canonical_file.is_file() {
        return Err("没有可安装的更新包，请重新下载".into());
    }
    let metadata = tokio::fs::metadata(&canonical_file)
        .await
        .map_err(|_| "没有可安装的更新包，请重新下载".to_string())?;
    if metadata.len() != pending.size {
        state.set_pending(None);
        return Err("更新包大小与下载时不一致，请重新下载".into());
    }
    let actual = fsutil::sha256_file(&canonical_file)
        .await
        .map_err(|error| error.to_string())?;
    if !actual.eq_ignore_ascii_case(&pending.digest) {
        state.set_pending(None);
        let _ = tokio::fs::remove_file(&canonical_file).await;
        return Err("更新包 SHA-256 校验失败，请重新下载".into());
    }
    let path_string = canonical_file.to_string_lossy().to_string();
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
        trusted_update_from_release, update_download_candidates,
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
    fn update_candidates_allow_only_url_wrappers() {
        let url = "https://github.com/wupeng-engineer/GH-Release-Downloader/releases/download/v3.0.0/GHRD-3.0.0-windows-x64-setup.exe";
        let mirror = format!("https://gh-proxy.org/{url}");
        let list = vec![mirror.clone(), url.to_string()];
        assert!(is_allowed_app_update_url(url));
        assert!(!is_allowed_app_update_url(
            "https://github.com/owner/repo/releases/download/v3.0.0/GHRD-3.0.0-windows-x64-setup.exe"
        ));
        assert_eq!(
            update_download_candidates(url, &list).unwrap(),
            vec![mirror.clone(), url.to_string()]
        );
        let invalid = vec!["https://evil.example/x.exe".to_string()];
        assert_eq!(
            update_download_candidates(url, &invalid).unwrap(),
            vec![url.to_string()]
        );
        assert!(update_download_candidates("https://example.com/x.exe", &[]).is_err());
    }

    #[test]
    fn trusted_update_comes_only_from_official_release_metadata() {
        let url = "https://github.com/wupeng-engineer/GH-Release-Downloader/releases/download/v3.3.0/GHRD-3.3.0-windows-x64-setup.exe";
        let digest = "a".repeat(64);
        let body = format!(
            r#"{{"assets":[{{"name":"GHRD-3.3.0-windows-x64-setup.exe","browser_download_url":"{url}","size":1234,"digest":"sha256:{digest}"}}]}}"#
        );
        let trusted = trusted_update_from_release(body.as_bytes(), url).unwrap();
        assert_eq!(trusted.url, url);
        assert_eq!(trusted.digest, digest);
        assert_eq!(trusted.size, 1234);
        assert_eq!(trusted.name, "GHRD-3.3.0-windows-x64-setup.exe");

        let no_digest = format!(
            r#"{{"assets":[{{"name":"GHRD-3.3.0-windows-x64-setup.exe","browser_download_url":"{url}","size":1234}}]}}"#
        );
        assert!(trusted_update_from_release(no_digest.as_bytes(), url).is_err());
        let other_url = url.replace("v3.3.0", "v3.2.0");
        assert!(trusted_update_from_release(body.as_bytes(), &other_url).is_err());
        let bad_digest = format!(
            r#"{{"assets":[{{"name":"GHRD-3.3.0-windows-x64-setup.exe","browser_download_url":"{url}","size":1234,"digest":"md5:abc"}}]}}"#
        );
        assert!(trusted_update_from_release(bad_digest.as_bytes(), url).is_err());
    }
}
