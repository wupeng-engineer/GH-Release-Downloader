use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use tauri::AppHandle;

use crate::fsutil;

const LOG_FILE_MAX_BYTES: u64 = 512 * 1024;
const LOG_FILE_MAX_LINES: usize = 1000;

fn log_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(fsutil::app_data_dir(app)?.join("logs").join("runtime.log"))
}

fn trim_log_file(file: &Path) {
    let Ok(metadata) = fs::metadata(file) else {
        return;
    };
    if metadata.len() <= LOG_FILE_MAX_BYTES {
        return;
    }
    let Ok(text) = fs::read_to_string(file) else {
        return;
    };
    let lines: Vec<&str> = text.lines().filter(|line| !line.is_empty()).collect();
    let mut kept: Vec<&str> = Vec::new();
    let mut bytes: u64 = 0;
    for line in lines.iter().rev() {
        if kept.len() >= LOG_FILE_MAX_LINES {
            break;
        }
        let size = line.len() as u64 + 1;
        if bytes + size > LOG_FILE_MAX_BYTES && !kept.is_empty() {
            break;
        }
        kept.push(line);
        bytes += size;
    }
    kept.reverse();
    let content = format!("{}\n", kept.join("\n"));
    let _ = fs::write(file, content);
}

pub fn append_line(app: &AppHandle, line: &str) {
    let clean: String = line
        .chars()
        .map(|c| if c == '\n' || c == '\r' { ' ' } else { c })
        .collect();
    let clean = clean.trim();
    if clean.is_empty() {
        return;
    }
    let Ok(file) = log_file(app) else {
        return;
    };
    if let Some(parent) = file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&file)
        .and_then(|mut handle| writeln!(handle, "{clean}"));
    trim_log_file(&file);
}

fn read_logs(app: &AppHandle) -> String {
    let Ok(file) = log_file(app) else {
        return String::new();
    };
    let Ok(bytes) = fs::read(file) else {
        return String::new();
    };
    if bytes.len() as u64 <= LOG_FILE_MAX_BYTES {
        return String::from_utf8_lossy(&bytes).to_string();
    }
    let tail = &bytes[bytes.len() - LOG_FILE_MAX_BYTES as usize..];
    match tail.iter().position(|byte| *byte == b'\n') {
        Some(index) if index + 1 < tail.len() => {
            String::from_utf8_lossy(&tail[index + 1..]).to_string()
        }
        Some(_) => String::new(),
        None => String::from_utf8_lossy(tail).to_string(),
    }
}

fn clear_logs(app: &AppHandle) {
    if let Ok(file) = log_file(app) {
        let _ = fs::remove_file(file);
    }
}

#[tauri::command]
pub async fn log_append(app: AppHandle, line: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || append_line(&app, &line)).await;
}

#[tauri::command]
pub async fn log_read(app: AppHandle) -> String {
    tauri::async_runtime::spawn_blocking(move || read_logs(&app))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn log_clear(app: AppHandle) {
    let _ = tauri::async_runtime::spawn_blocking(move || clear_logs(&app)).await;
}
