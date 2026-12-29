use std::collections::HashMap;
use std::path::Path;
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

pub struct DownloadRegistry {
    tasks: Mutex<HashMap<String, watch::Sender<u8>>>,
}

impl DownloadRegistry {
    pub fn new() -> Self {
        Self {
            tasks: Mutex::new(HashMap::new()),
        }
    }

    fn set(&self, task_id: &str, sender: watch::Sender<u8>) {
        if let Ok(mut tasks) = self.tasks.lock() {
            tasks.insert(task_id.to_string(), sender);
        }
    }

    fn remove(&self, task_id: &str) {
        if let Ok(mut tasks) = self.tasks.lock() {
            tasks.remove(task_id);
        }
    }

    fn signal(&self, task_id: &str, state: u8) {
        if let Ok(tasks) = self.tasks.lock() {
            if let Some(sender) = tasks.get(task_id) {
                let _ = sender.send(state);
            }
        }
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

async fn wait_stop(rx: &mut watch::Receiver<u8>) -> u8 {
    loop {
        let state = *rx.borrow_and_update();
        if state != 0 {
            return state;
        }
        match rx.changed().await {
            Ok(()) => continue,
            // A dropped sender must not abort the download; keep waiting forever.
            Err(_) => std::future::pending::<()>().await,
        }
    }
}

async fn handle_stop(
    app: &AppHandle,
    task_id: &str,
    stop: u8,
    part_path: &Path,
    received: Option<u64>,
    total: Option<u64>,
) {
    if stop == 2 {
        let _ = tokio::fs::remove_file(part_path).await;
        emit(app, DownloadEvent::cancelled(task_id));
    } else {
        emit(app, DownloadEvent::paused(task_id, received, total));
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
    registry.set(&task_id, sender);
    let client = http.0.clone();
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        run_download(app_handle.clone(), client, receiver, options).await;
        app_handle.state::<DownloadRegistry>().remove(&task_id);
    });
    Ok(())
}

#[tauri::command]
pub fn download_pause(registry: State<'_, DownloadRegistry>, task_id: String) {
    registry.signal(&task_id, 1);
}

#[tauri::command]
pub fn download_cancel(registry: State<'_, DownloadRegistry>, task_id: String) {
    registry.signal(&task_id, 2);
}

async fn run_download(
    app: AppHandle,
    client: reqwest::Client,
    mut rx: watch::Receiver<u8>,
    options: DownloadOptions,
) {
    let task_id = options.task_id.clone();
    if !net::is_allowed_download_url(&options.url) {
        emit(
            &app,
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
            emit(&app, DownloadEvent::error(&task_id, &message, None));
            return;
        }
    };
    let file_path = match fsutil::safe_target(&base, &options.relative_path, &options.file_name) {
        Ok(path) => path,
        Err(message) => {
            emit(&app, DownloadEvent::error(&task_id, &message, None));
            return;
        }
    };
    let part_path = fsutil::part_path(&file_path);
    if let Some(parent) = file_path.parent() {
        if let Err(error) = tokio::fs::create_dir_all(parent).await {
            emit(
                &app,
                DownloadEvent::error(&task_id, &error.to_string(), None),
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
    }
    let mut start_at = if options.resume { existing_bytes } else { 0 };

    let mut headers = reqwest::header::HeaderMap::new();
    let user_agent = format!("GHRD/{}", app.package_info().version);
    if let Ok(value) = reqwest::header::HeaderValue::from_str(&user_agent) {
        headers.insert(reqwest::header::USER_AGENT, value);
    }
    headers.insert(
        reqwest::header::ACCEPT,
        reqwest::header::HeaderValue::from_static("*/*"),
    );
    if start_at > 0 {
        if let Ok(value) = reqwest::header::HeaderValue::from_str(&format!("bytes={start_at}-")) {
            headers.insert(reqwest::header::RANGE, value);
        }
    }

    let response = tokio::select! {
        result = net::fetch_with_validated_redirects(&client, &options.url, &headers) => result,
        stop = wait_stop(&mut rx) => {
            handle_stop(&app, &task_id, stop, &part_path, None, None).await;
            return;
        }
    };

    let response = match response {
        Ok(response) => response,
        Err(error) => {
            let state = *rx.borrow();
            if state != 0 {
                handle_stop(&app, &task_id, state, &part_path, None, None).await;
                return;
            }
            emit(
                &app,
                DownloadEvent::error(&task_id, &error.message, error.status_code),
            );
            return;
        }
    };

    let status = response.status().as_u16();
    if !response.status().is_success() {
        emit(
            &app,
            DownloadEvent::error(&task_id, &format!("HTTP {status}"), Some(status)),
        );
        return;
    }

    let append = start_at > 0 && status == 206;
    if start_at > 0 && status != 206 {
        start_at = 0;
    }
    let content_length = response.content_length().unwrap_or(0);
    let total = if content_length > 0 {
        Some(if append {
            start_at + content_length
        } else {
            content_length
        })
    } else {
        None
    };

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
            emit(
                &app,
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
            chunk = stream.next() => {
                match chunk {
                    Some(Ok(bytes)) => {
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
                    Some(Err(error)) => {
                        stream_error = Some(error.to_string());
                        break;
                    }
                    None => {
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
    let final_stop = stop_state.or_else(|| if state != 0 { Some(state) } else { None });
    if let Some(stop) = final_stop {
        handle_stop(&app, &task_id, stop, &part_path, Some(received), total).await;
        return;
    }
    if let Some(error) = stream_error.or(flush_error) {
        emit(&app, DownloadEvent::error(&task_id, &error, None));
        return;
    }
    if !stream_finished {
        emit(&app, DownloadEvent::error(&task_id, "下载失败", None));
        return;
    }

    let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
    let speed = received.saturating_sub(start_at) as f64 / elapsed;
    emit(
        &app,
        DownloadEvent::progress(&task_id, received, total, speed),
    );

    let _ = tokio::fs::remove_file(&file_path).await;
    if let Err(error) = tokio::fs::rename(&part_path, &file_path).await {
        emit(
            &app,
            DownloadEvent::error(&task_id, &error.to_string(), None),
        );
        return;
    }
    let digest = match fsutil::sha256_file(&file_path).await {
        Ok(digest) => digest,
        Err(error) => {
            emit(&app, DownloadEvent::error(&task_id, &error, None));
            return;
        }
    };
    emit(
        &app,
        DownloadEvent::done(
            &task_id,
            &file_path.to_string_lossy(),
            &digest,
            received,
            total,
        ),
    );
}
