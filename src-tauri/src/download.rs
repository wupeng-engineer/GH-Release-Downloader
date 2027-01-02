use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::AsyncWriteExt;
use tokio::sync::watch;

use crate::fsutil;
use crate::net::{self, HttpClient};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadOptions {
    pub task_id: String,
    pub url: String,
    pub file_name: String,
    #[serde(default)]
    pub directory: String,
    #[serde(default)]
    pub relative_path: String,
    #[serde(default)]
    pub resume: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct PartMeta {
    #[serde(default)]
    etag: Option<String>,
    #[serde(default)]
    last_modified: Option<String>,
    #[serde(default)]
    total: Option<u64>,
}

async fn read_part_meta(path: &Path) -> Option<PartMeta> {
    let text = tokio::fs::read_to_string(path).await.ok()?;
    serde_json::from_str(&text).ok()
}

async fn write_part_meta(path: &Path, meta: &PartMeta) -> Result<(), String> {
    let text = serde_json::to_string(meta).map_err(|error| error.to_string())?;
    tokio::fs::write(path, text)
        .await
        .map_err(|error| error.to_string())
}

fn if_range_validator(meta: Option<&PartMeta>) -> Option<&str> {
    meta.and_then(|meta| {
        meta.etag
            .as_deref()
            .filter(|value| !value.trim_start().starts_with("W/"))
            .or(meta.last_modified.as_deref())
    })
}

fn resume_changed(
    meta: &PartMeta,
    total: Option<u64>,
    etag: Option<&str>,
    last_modified: Option<&str>,
) -> bool {
    let total_changed = matches!((meta.total, total), (Some(old), Some(new)) if old != new);
    let etag_changed = matches!((meta.etag.as_deref(), etag), (Some(old), Some(new)) if old != new);
    let modified_changed = matches!(
        (meta.last_modified.as_deref(), last_modified),
        (Some(old), Some(new)) if old != new
    );
    total_changed || etag_changed || modified_changed
}

pub struct DownloadRegistry {
    tasks: Mutex<HashMap<String, (u64, watch::Sender<u8>)>>,
    next_generation: AtomicU64,
}

impl DownloadRegistry {
    pub fn new() -> Self {
        Self {
            tasks: Mutex::new(HashMap::new()),
            next_generation: AtomicU64::new(1),
        }
    }

    fn insert(&self, task_id: &str, sender: watch::Sender<u8>) -> Result<u64, String> {
        let mut tasks = self
            .tasks
            .lock()
            .map_err(|_| "下载任务状态不可用".to_string())?;
        if tasks.contains_key(task_id) {
            return Err("该下载任务仍在进行中，请稍候".into());
        }
        let generation = self.next_generation.fetch_add(1, Ordering::Relaxed);
        tasks.insert(task_id.to_string(), (generation, sender));
        Ok(generation)
    }

    fn remove_if(&self, task_id: &str, generation: u64) {
        if let Ok(mut tasks) = self.tasks.lock() {
            let current = tasks.get(task_id).map(|(current, _)| *current);
            if current == Some(generation) {
                tasks.remove(task_id);
            }
        }
    }

    fn signal(&self, task_id: &str, state: u8) -> bool {
        if let Ok(tasks) = self.tasks.lock() {
            if let Some((_, sender)) = tasks.get(task_id) {
                // Cancellation must not be downgraded to pause by a late request.
                if state == 1 && *sender.borrow() == 2 {
                    return true;
                }
                return sender.send(state).is_ok();
            }
        }
        false
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadEvent {
    task_id: String,
    #[serde(rename = "type")]
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    received: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    total: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    speed_bps: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    digest: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    status_code: Option<u16>,
}

impl DownloadEvent {
    fn progress(task_id: &str, received: u64, total: Option<u64>, speed_bps: f64) -> Self {
        Self {
            task_id: task_id.to_string(),
            kind: "progress",
            received: Some(received),
            total,
            speed_bps: Some(speed_bps),
            file_path: None,
            digest: None,
            message: None,
            status_code: None,
        }
    }

    fn done(
        task_id: &str,
        file_path: &str,
        digest: &str,
        received: u64,
        total: Option<u64>,
    ) -> Self {
        Self {
            task_id: task_id.to_string(),
            kind: "done",
            received: Some(received),
            total,
            speed_bps: None,
            file_path: Some(file_path.to_string()),
            digest: Some(digest.to_string()),
            message: None,
            status_code: None,
        }
    }

    fn paused(task_id: &str, received: Option<u64>, total: Option<u64>) -> Self {
        Self {
            task_id: task_id.to_string(),
            kind: "paused",
            received,
            total,
            speed_bps: None,
            file_path: None,
            digest: None,
            message: None,
            status_code: None,
        }
    }

    fn cancelled(task_id: &str) -> Self {
        Self {
            task_id: task_id.to_string(),
            kind: "cancelled",
            received: None,
            total: None,
            speed_bps: None,
            file_path: None,
            digest: None,
            message: None,
            status_code: None,
        }
    }

    fn error(task_id: &str, message: &str, status_code: Option<u16>) -> Self {
        Self {
            task_id: task_id.to_string(),
            kind: "error",
            received: None,
            total: None,
            speed_bps: None,
            file_path: None,
            digest: None,
            message: Some(message.to_string()),
            status_code,
        }
    }
}

fn emit(app: &AppHandle, event: DownloadEvent) {
    let _ = app.emit("download:event", event);
}

/// Remove this run from the registry before emitting its terminal event, so a
/// new run with the same task id can start immediately without stale cleanup.
fn finish(app: &AppHandle, task_id: &str, generation: u64, event: DownloadEvent) {
    app.state::<DownloadRegistry>()
        .remove_if(task_id, generation);
    emit(app, event);
}

async fn wait_stop(rx: &mut watch::Receiver<u8>) -> u8 {
    loop {
        let state = *rx.borrow_and_update();
        if state != 0 {
            return state;
        }
        match rx.changed().await {
            Ok(()) => continue,
            // Never wait forever for a closed control channel; treat it as cancelled.
            Err(_) => return 2,
        }
    }
}

fn parse_content_range(value: &str) -> Option<(u64, u64, Option<u64>)> {
    let rest = value.trim().strip_prefix("bytes ")?;
    let (range, total) = rest.split_once('/')?;
    let (start, end) = range.split_once('-')?;
    let start = start.trim().parse::<u64>().ok()?;
    let end = end.trim().parse::<u64>().ok()?;
    if end < start {
        return None;
    }
    let total = match total.trim() {
        "*" => None,
        raw => Some(raw.parse::<u64>().ok()?),
    };
    Some((start, end, total))
}

async fn handle_stop(
    app: &AppHandle,
    task_id: &str,
    generation: u64,
    stop: u8,
    part_path: &Path,
    received: Option<u64>,
    total: Option<u64>,
) {
    if stop == 2 {
        let _ = tokio::fs::remove_file(part_path).await;
        let _ = tokio::fs::remove_file(fsutil::part_meta_path(part_path)).await;
        finish(app, task_id, generation, DownloadEvent::cancelled(task_id));
    } else {
        finish(
            app,
            task_id,
            generation,
            DownloadEvent::paused(task_id, received, total),
        );
    }
}

#[tauri::command]
pub async fn download_start(
    app: AppHandle,
    registry: State<'_, DownloadRegistry>,
    http: State<'_, HttpClient>,
    options: DownloadOptions,
) -> Result<(), String> {
    if options.task_id.is_empty() || options.url.is_empty() {
        return Err("缺少下载参数".into());
    }
    let task_id = options.task_id.clone();
    let (sender, receiver) = watch::channel(0u8);
    let generation = registry.insert(&task_id, sender)?;
    let client = http.0.clone();
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        run_download(app_handle, client, receiver, options, generation).await;
    });
    Ok(())
}

#[tauri::command]
pub fn download_pause(registry: State<'_, DownloadRegistry>, task_id: String) -> bool {
    registry.signal(&task_id, 1)
}

#[tauri::command]
pub fn download_cancel(registry: State<'_, DownloadRegistry>, task_id: String) -> bool {
    registry.signal(&task_id, 2)
}

async fn run_download(
    app: AppHandle,
    client: reqwest::Client,
    mut rx: watch::Receiver<u8>,
    options: DownloadOptions,
    generation: u64,
) {
    let task_id = options.task_id.clone();
    if !net::is_allowed_download_url(&options.url) {
        finish(
            &app,
            &task_id,
            generation,
            DownloadEvent::error(
                &task_id,
                "仅支持 https 下载地址，且不能指向本机或内网",
                None,
            ),
        );
        return;
    }

    let base = match fsutil::safe_base_directory(&app, &options.directory) {
        Ok(dir) => dir,
        Err(message) => {
            finish(
                &app,
                &task_id,
                generation,
                DownloadEvent::error(&task_id, &message, None),
            );
            return;
        }
    };
    let file_path = match fsutil::safe_target(&base, &options.relative_path, &options.file_name) {
        Ok(path) => path,
        Err(message) => {
            finish(
                &app,
                &task_id,
                generation,
                DownloadEvent::error(&task_id, &message, None),
            );
            return;
        }
    };
    let part_path = fsutil::part_path(&file_path);
    let meta_path = fsutil::part_meta_path(&part_path);
    if let Some(parent) = file_path.parent() {
        if let Err(error) = tokio::fs::create_dir_all(parent).await {
            finish(
                &app,
                &task_id,
                generation,
                DownloadEvent::error(&task_id, &error.to_string(), None),
            );
            return;
        }
        if let Err(message) = fsutil::ensure_canonical_within(&base, parent) {
            finish(
                &app,
                &task_id,
                generation,
                DownloadEvent::error(&task_id, &message, None),
            );
            return;
        }
    }

    let existing_bytes = tokio::fs::metadata(&part_path)
        .await
        .map(|meta| meta.len())
        .unwrap_or(0);
    if !options.resume && existing_bytes > 0 {
        let _ = tokio::fs::remove_file(&part_path).await;
        let _ = tokio::fs::remove_file(&meta_path).await;
    }
    let mut start_at = if options.resume { existing_bytes } else { 0 };
    let resume_meta = if start_at > 0 {
        read_part_meta(&meta_path).await
    } else {
        None
    };

    let mut headers = reqwest::header::HeaderMap::new();
    let user_agent = format!("GHRD/{}", app.package_info().version);
    if let Ok(value) = reqwest::header::HeaderValue::from_str(&user_agent) {
        headers.insert(reqwest::header::USER_AGENT, value);
    }
    headers.insert(
        reqwest::header::ACCEPT,
        reqwest::header::HeaderValue::from_static("*/*"),
    );
    headers.insert(
        reqwest::header::ACCEPT_ENCODING,
        reqwest::header::HeaderValue::from_static("identity"),
    );
    if start_at > 0 {
        if let Some(validator) = if_range_validator(resume_meta.as_ref()) {
            if let Ok(value) = reqwest::header::HeaderValue::from_str(validator) {
                headers.insert(reqwest::header::IF_RANGE, value);
            }
        }
        if let Ok(value) = reqwest::header::HeaderValue::from_str(&format!("bytes={start_at}-")) {
            headers.insert(reqwest::header::RANGE, value);
        }
    }

    let response = tokio::select! {
        result = net::fetch_with_validated_redirects(&client, &options.url, &headers) => result,
        stop = wait_stop(&mut rx) => {
            handle_stop(&app, &task_id, generation, stop, &part_path, None, None).await;
            return;
        }
    };

    let response = match response {
        Ok(response) => response,
        Err(error) => {
            let state = *rx.borrow();
            if state != 0 {
                handle_stop(&app, &task_id, generation, state, &part_path, None, None).await;
                return;
            }
            finish(
                &app,
                &task_id,
                generation,
                DownloadEvent::error(&task_id, &error.message, error.status_code),
            );
            return;
        }
    };

    let status = response.status().as_u16();
    if status == 416 && start_at > 0 {
        let _ = tokio::fs::remove_file(&part_path).await;
        let _ = tokio::fs::remove_file(&meta_path).await;
        finish(
            &app,
            &task_id,
            generation,
            DownloadEvent::error(&task_id, "续传位置已失效，已清理临时文件", Some(status)),
        );
        return;
    }
    if !response.status().is_success() {
        finish(
            &app,
            &task_id,
            generation,
            DownloadEvent::error(&task_id, &format!("HTTP {status}"), Some(status)),
        );
        return;
    }
    if start_at == 0 && status == 206 {
        finish(
            &app,
            &task_id,
            generation,
            DownloadEvent::error(&task_id, "服务器返回了未请求的部分内容", Some(status)),
        );
        return;
    }

    let response_etag = response
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let response_last_modified = response
        .headers()
        .get(reqwest::header::LAST_MODIFIED)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let mut range_total = None;
    let append = start_at > 0 && status == 206;
    if start_at > 0 && status == 206 {
        let range = response
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|value| value.to_str().ok())
            .and_then(parse_content_range);
        match range {
            Some((range_start, range_end, total))
                if range_start == start_at
                    && total.map_or(true, |value| range_end.checked_add(1) == Some(value)) =>
            {
                range_total = total;
            }
            _ => {
                let _ = tokio::fs::remove_file(&part_path).await;
                let _ = tokio::fs::remove_file(&meta_path).await;
                finish(
                    &app,
                    &task_id,
                    generation,
                    DownloadEvent::error(&task_id, "服务器续传范围无效，已清理临时文件", None),
                );
                return;
            }
        }
        if let Some(meta) = resume_meta.as_ref() {
            if resume_changed(
                meta,
                range_total,
                response_etag.as_deref(),
                response_last_modified.as_deref(),
            ) {
                let _ = tokio::fs::remove_file(&part_path).await;
                let _ = tokio::fs::remove_file(&meta_path).await;
                finish(
                    &app,
                    &task_id,
                    generation,
                    DownloadEvent::error(&task_id, "服务器续传内容已变化，已清理临时文件", None),
                );
                return;
            }
        }
    }
    if start_at > 0 && status != 206 {
        start_at = 0;
        let _ = tokio::fs::remove_file(&meta_path).await;
    }
    let content_length = response.content_length().unwrap_or(0);
    let total = range_total.or_else(|| {
        if content_length > 0 {
            Some(if append {
                start_at + content_length
            } else {
                content_length
            })
        } else {
            None
        }
    });

    let mut meta = if append {
        resume_meta.unwrap_or_default()
    } else {
        PartMeta::default()
    };
    if response_etag.is_some() {
        meta.etag = response_etag;
    }
    if response_last_modified.is_some() {
        meta.last_modified = response_last_modified;
    }
    meta.total = total;
    if let Err(error) = write_part_meta(&meta_path, &meta).await {
        let _ = tokio::fs::remove_file(&part_path).await;
        finish(
            &app,
            &task_id,
            generation,
            DownloadEvent::error(&task_id, &format!("无法保存续传信息：{error}"), None),
        );
        return;
    }

    let mut file = match if append {
        tokio::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part_path)
            .await
    } else {
        tokio::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&part_path)
            .await
    } {
        Ok(file) => file,
        Err(error) => {
            finish(
                &app,
                &task_id,
                generation,
                DownloadEvent::error(&task_id, &error.to_string(), None),
            );
            return;
        }
    };

    let started_at = Instant::now();
    let mut received = start_at;
    let mut last_emit = Instant::now();
    let mut stop_state: Option<u8> = None;
    let mut stream_error: Option<String> = None;
    let mut stream_finished = false;
    let mut stream = response.bytes_stream();

    loop {
        tokio::select! {
            chunk = tokio::time::timeout(Duration::from_secs(60), stream.next()) => {
                match chunk {
                    Err(_) => {
                        stream_error = Some("下载连接空闲超时".to_string());
                        break;
                    }
                    Ok(Some(Ok(bytes))) => {
                        if let Err(error) = file.write_all(&bytes).await {
                            stream_error = Some(error.to_string());
                            break;
                        }
                        received += bytes.len() as u64;
                        let now = Instant::now();
                        if now.duration_since(last_emit) >= Duration::from_millis(220) {
                            last_emit = now;
                            let elapsed = now.duration_since(started_at).as_secs_f64().max(0.001);
                            let speed = received.saturating_sub(start_at) as f64 / elapsed;
                            emit(&app, DownloadEvent::progress(&task_id, received, total, speed));
                        }
                    }
                    Ok(Some(Err(error))) => {
                        stream_error = Some(error.to_string());
                        break;
                    }
                    Ok(None) => {
                        stream_finished = true;
                        break;
                    }
                }
            }
            stop = wait_stop(&mut rx) => {
                stop_state = Some(stop);
                break;
            }
        }
    }

    drop(stream);
    let flush_error = file.flush().await.err().map(|error| error.to_string());
    drop(file);

    let state = *rx.borrow();
    let final_stop = stop_state.or(if state != 0 { Some(state) } else { None });
    if let Some(stop) = final_stop {
        handle_stop(
            &app,
            &task_id,
            generation,
            stop,
            &part_path,
            Some(received),
            total,
        )
        .await;
        return;
    }
    if let Some(error) = stream_error.or(flush_error) {
        finish(
            &app,
            &task_id,
            generation,
            DownloadEvent::error(&task_id, &error, None),
        );
        return;
    }
    if !stream_finished {
        finish(
            &app,
            &task_id,
            generation,
            DownloadEvent::error(&task_id, "下载失败", None),
        );
        return;
    }
    if let Some(expected) = total {
        if received != expected {
            finish(
                &app,
                &task_id,
                generation,
                DownloadEvent::error(
                    &task_id,
                    &format!("下载数据长度与服务器声明不一致（预期 {expected}，实际 {received}）"),
                    None,
                ),
            );
            return;
        }
    }

    let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
    let speed = received.saturating_sub(start_at) as f64 / elapsed;
    emit(
        &app,
        DownloadEvent::progress(&task_id, received, total, speed),
    );

    if let Err(error) = tokio::fs::rename(&part_path, &file_path).await {
        finish(
            &app,
            &task_id,
            generation,
            DownloadEvent::error(&task_id, &error.to_string(), None),
        );
        return;
    }
    let _ = tokio::fs::remove_file(&meta_path).await;
    let digest = match fsutil::sha256_file(&file_path).await {
        Ok(digest) => digest,
        Err(error) => {
            finish(
                &app,
                &task_id,
                generation,
                DownloadEvent::error(&task_id, &error, None),
            );
            return;
        }
    };
    if *rx.borrow() == 2 {
        let _ = tokio::fs::remove_file(&file_path).await;
        finish(
            &app,
            &task_id,
            generation,
            DownloadEvent::cancelled(&task_id),
        );
        return;
    }
    finish(
        &app,
        &task_id,
        generation,
        DownloadEvent::done(
            &task_id,
            &file_path.to_string_lossy(),
            &digest,
            received,
            total,
        ),
    );
}

#[cfg(test)]
mod tests {
    use super::{
        if_range_validator, parse_content_range, read_part_meta, resume_changed, write_part_meta,
        DownloadRegistry, PartMeta,
    };
    use tokio::sync::watch;

    #[test]
    fn task_registry_generation_prevents_stale_cleanup() {
        let registry = DownloadRegistry::new();
        let (sender, receiver) = watch::channel(0u8);
        let generation = registry.insert("task", sender).unwrap();
        assert!(registry.insert("task", watch::channel(0u8).0).is_err());
        assert!(registry.signal("task", 1));
        assert_eq!(*receiver.borrow(), 1);
        // A stale cleanup from an older run must not remove the current entry.
        registry.remove_if("task", generation + 1);
        assert!(registry.signal("task", 2));
        registry.remove_if("task", generation);
        assert!(!registry.signal("task", 2));
        assert!(registry.insert("task", watch::channel(0u8).0).is_ok());
    }

    #[test]
    fn content_range_must_start_at_requested_offset() {
        assert_eq!(
            parse_content_range("bytes 128-255/1024"),
            Some((128, 255, Some(1024)))
        );
        assert_eq!(parse_content_range("bytes 128-255/*"), Some((128, 255, None)));
        assert_eq!(parse_content_range("bytes */1024"), None);
        assert_eq!(parse_content_range("bytes 256-128/1024"), None);
        assert_eq!(parse_content_range("items 0-1/2"), None);
    }

    #[test]
    fn resume_metadata_only_allows_unchanged_sources() {
        let meta = PartMeta {
            etag: Some("\"abc\"".into()),
            last_modified: Some("Wed, 01 Jan 2027 00:00:00 GMT".into()),
            total: Some(1024),
        };
        assert!(!resume_changed(&meta, Some(1024), Some("\"abc\""), None));
        assert!(resume_changed(&meta, Some(2048), Some("\"abc\""), None));
        assert!(resume_changed(&meta, Some(1024), Some("\"def\""), None));
        assert!(resume_changed(
            &meta,
            Some(1024),
            None,
            Some("Thu, 02 Jan 2027 00:00:00 GMT")
        ));
        assert_eq!(if_range_validator(Some(&meta)), Some("\"abc\""));
        let weak = PartMeta {
            etag: Some("W/\"abc\"".into()),
            last_modified: Some("Wed, 01 Jan 2027 00:00:00 GMT".into()),
            total: None,
        };
        assert_eq!(
            if_range_validator(Some(&weak)),
            Some("Wed, 01 Jan 2027 00:00:00 GMT")
        );
        assert_eq!(if_range_validator(None), None);
    }

    #[tokio::test]
    async fn part_meta_round_trips() {
        let path = std::env::temp_dir().join(format!(
            "ghrd-part-meta-{}-{:?}.json",
            std::process::id(),
            std::thread::current().id()
        ));
        let meta = PartMeta {
            etag: Some("\"etag\"".into()),
            last_modified: None,
            total: Some(42),
        };
        write_part_meta(&path, &meta).await.unwrap();
        let read = read_part_meta(&path).await.unwrap();
        assert_eq!(read.etag.as_deref(), Some("\"etag\""));
        assert_eq!(read.total, Some(42));
        let _ = tokio::fs::remove_file(path).await;
    }

    #[test]
    fn cancel_signal_is_not_downgraded_to_pause() {
        let registry = DownloadRegistry::new();
        let (sender, receiver) = watch::channel(0u8);
        registry.insert("task", sender).unwrap();
        assert!(registry.signal("task", 2));
        assert!(registry.signal("task", 1));
        assert_eq!(*receiver.borrow(), 2);
    }
}
