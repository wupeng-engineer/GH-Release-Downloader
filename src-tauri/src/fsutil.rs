use std::fs;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

const DOWNLOAD_DIR_NAME: &str = "GHReleaseDownloader";

pub fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|error| error.to_string())
}

pub fn downloads_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().download_dir().map_err(|error| error.to_string())
}

pub fn default_download_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(downloads_dir(app)?.join(DOWNLOAD_DIR_NAME))
}

pub fn normalize(path: &Path) -> PathBuf {
    path_clean::clean(path)
}

pub fn is_within(parent: &Path, child: &Path) -> bool {
    let parent = normalize(parent);
    let child = normalize(child);
    child == parent || child.starts_with(&parent)
}

fn approved_dirs_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join("approved-dirs.json"))
}

pub fn load_approved_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let Ok(file) = approved_dirs_file(app) else {
        return Vec::new();
    };
    let Ok(text) = fs::read_to_string(file) else {
        return Vec::new();
    };
    let Ok(raw) = serde_json::from_str::<Vec<String>>(&text) else {
        return Vec::new();
    };
    raw.into_iter()
        .filter(|item| Path::new(item).is_absolute())
        .map(|item| normalize(Path::new(&item)))
        .collect()
}

fn save_approved_dirs(app: &AppHandle, dirs: &[PathBuf]) -> Result<(), String> {
    let file = approved_dirs_file(app)?;
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let raw: Vec<String> = dirs
        .iter()
        .map(|dir| dir.to_string_lossy().to_string())
        .collect();
    fs::write(
        &file,
        serde_json::to_string(&raw).map_err(|e| e.to_string())?,
    )
    .map_err(|error| error.to_string())
}

pub fn approve_directory(app: &AppHandle, directory: &str) -> Result<String, String> {
    let raw = directory.trim();
    if !Path::new(raw).is_absolute() {
        return Err("目录路径无效".into());
    }
    let resolved = normalize(Path::new(raw));
    let mut dirs = load_approved_dirs(app);
    if !dirs.iter().any(|dir| dir == &resolved) {
        dirs.push(resolved.clone());
        // Approval stays valid for this session even if persisting fails.
        let _ = save_approved_dirs(app, &dirs);
    }
    Ok(resolved.to_string_lossy().to_string())
}

fn approved_roots(app: &AppHandle) -> Vec<PathBuf> {
    let mut roots = load_approved_dirs(app);
    if let Ok(dir) = downloads_dir(app) {
        roots.push(normalize(&dir));
    }
    if let Ok(dir) = default_download_root(app) {
        roots.push(normalize(&dir));
    }
    roots
}

pub fn is_approved_directory(app: &AppHandle, directory: &Path) -> bool {
    if !directory.is_absolute() {
        return false;
    }
    let resolved = normalize(directory);
    approved_roots(app)
        .iter()
        .any(|root| is_within(root, &resolved))
}

pub fn is_approved_local_file(app: &AppHandle, target: &str) -> bool {
    if target.trim().is_empty() {
        return false;
    }
    let path = Path::new(target);
    if !path.is_absolute() {
        return false;
    }
    let resolved = normalize(path);
    approved_roots(app)
        .iter()
        .any(|root| is_within(root, &resolved))
}

pub fn safe_base_directory(app: &AppHandle, directory: &str) -> Result<PathBuf, String> {
    let raw = directory.trim();
    if raw.is_empty()
        || raw.starts_with("/storage/")
        || raw.starts_with("/sdcard/")
        || !Path::new(raw).is_absolute()
    {
        return default_download_root(app);
    }
    let resolved = normalize(Path::new(raw));
    if !is_approved_directory(app, &resolved) {
        return Err("下载目录未授权，请在设置中重新选择目录".into());
    }
    Ok(resolved)
}

pub fn safe_target(base: &Path, relative_path: &str, file_name: &str) -> Result<PathBuf, String> {
    let segments: Vec<&str> = relative_path
        .split(['/', '\\'])
        .filter(|segment| !segment.is_empty())
        .collect();
    if segments.iter().any(|segment| {
        *segment == "." || *segment == ".." || segment.contains(':') || segment.contains('\0')
    }) {
        return Err("非法的保存路径".into());
    }
    let raw_name = file_name.trim();
    let name = Path::new(raw_name)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("");
    if name.is_empty()
        || name == "."
        || name == ".."
        || name.contains(':')
        || name.contains('\0')
        || name.contains('/')
        || name.contains('\\')
    {
        return Err("非法的文件名".into());
    }
    let base = normalize(base);
    let mut target = base.clone();
    for segment in segments {
        target.push(segment);
    }
    target.push(name);
    let target = normalize(&target);
    if target == base || !target.starts_with(&base) {
        return Err("非法的保存路径".into());
    }
    Ok(target)
}

pub fn part_path(file_path: &Path) -> PathBuf {
    let mut os = file_path.to_path_buf().into_os_string();
    os.push(".part");
    PathBuf::from(os)
}

pub async fn sha256_file(path: &Path) -> Result<String, String> {
    use tokio::io::AsyncReadExt;

    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 128 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .await
            .map_err(|error| error.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex::encode(hasher.finalize()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_target_joins_and_rejects_traversal() {
        #[cfg(windows)]
        let base = Path::new("C:\\Users\\demo\\Downloads\\GHReleaseDownloader");
        #[cfg(not(windows))]
        let base = Path::new("/home/demo/Downloads/GHReleaseDownloader");

        let target = safe_target(base, "github/owner/repo/v1.0.0", "app.exe").unwrap();
        assert!(target.ends_with("github/owner/repo/v1.0.0/app.exe"));
        assert!(safe_target(base, "github/../evil", "app.exe").is_err());
        assert!(safe_target(base, "github", "..").is_err());
        assert!(safe_target(base, "github", "evil:name.exe").is_err());
        assert!(safe_target(base, "github", "   ").is_err());
    }

    #[test]
    fn is_within_is_component_aware() {
        #[cfg(windows)]
        let (parent, child, sibling) = (
            Path::new("C:\\data\\downloads"),
            Path::new("C:\\data\\downloads\\repo\\file.exe"),
            Path::new("C:\\data\\downloads-other\\file.exe"),
        );
        #[cfg(not(windows))]
        let (parent, child, sibling) = (
            Path::new("/data/downloads"),
            Path::new("/data/downloads/repo/file.exe"),
            Path::new("/data/downloads-other/file.exe"),
        );
        assert!(is_within(parent, child));
        assert!(is_within(parent, parent));
        assert!(!is_within(parent, sibling));
    }

    #[test]
    fn part_path_appends_suffix() {
        #[cfg(windows)]
        let file = Path::new("C:\\data\\app.exe");
        #[cfg(not(windows))]
        let file = Path::new("/data/app.exe");
        assert!(part_path(file).ends_with("app.exe.part"));
    }
}
