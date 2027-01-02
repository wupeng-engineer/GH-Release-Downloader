mod commands;
mod download;
mod fsutil;
mod logs;
mod net;
mod oauth;
mod secrets;
mod update;
mod window;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

fn platform_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

fn is_app_url(url: &tauri::Url) -> bool {
    if tauri::is_dev() {
        let host_ok = matches!(url.host_str(), Some("127.0.0.1") | Some("localhost"));
        return url.scheme() == "http" && host_ok && url.port() == Some(5173);
    }
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(net::HttpClient::new())
        .manage(download::DownloadRegistry::new())
        .manage(update::UpdateState::new())
        .invoke_handler(tauri::generate_handler![
            commands::dialog_pick_directory,
            commands::shell_open_external,
            commands::shell_open_qq_group,
            commands::shell_open_file,
            commands::shell_delete_file,
            commands::shell_show_in_folder,
            commands::app_notify,
            commands::file_save_blob,
            commands::download_delete_files,
            download::download_start,
            download::download_pause,
            download::download_cancel,
            logs::log_append,
            logs::log_read,
            logs::log_clear,
            oauth::oauth_github_device_code,
            oauth::oauth_github_access_token,
            secrets::secrets_get,
            secrets::secrets_set,
            update::update_download,
            update::update_install,
            window::window_minimize,
            window::window_toggle_maximize,
            window::window_close,
            window::window_is_maximized,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let version = handle.package_info().version.to_string();
            let boot = serde_json::json!({
                "version": version,
                "updateMode": "full",
                "platform": platform_name(),
            });
            let boot_script = format!("window.__GHRD_BOOT__ = {};", serde_json::to_string(&boot)?);

            let mut builder =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("GH Release Downloader")
                    .inner_size(1280.0, 800.0)
                    .min_inner_size(980.0, 620.0)
                    .background_color(tauri::window::Color(0xF2, 0xEF, 0xE7, 0xFF))
                    .visible(false)
                    .disable_drag_drop_handler()
                    .initialization_script(&boot_script);

            #[cfg(target_os = "macos")]
            {
                builder = builder
                    .title_bar_style(tauri::TitleBarStyle::Overlay)
                    .hidden_title(true);
            }
            #[cfg(not(target_os = "macos"))]
            {
                builder = builder.decorations(false);
            }

            builder = builder.on_page_load(|window, _payload| {
                let _ = window.show();
            });

            let nav_handle = handle.clone();
            builder = builder.on_navigation(move |url: &tauri::Url| {
                if is_app_url(url) {
                    return true;
                }
                if net::is_allowed_external_url(url.as_str()) {
                    use tauri_plugin_opener::OpenerExt;
                    let _ = nav_handle.opener().open_url(url.as_str(), None::<&str>);
                }
                false
            });

            let window_open_handle = handle.clone();
            builder = builder.on_new_window(move |url, _features| {
                if net::is_allowed_external_url(url.as_str()) {
                    use tauri_plugin_opener::OpenerExt;
                    let _ = window_open_handle
                        .opener()
                        .open_url(url.as_str(), None::<&str>);
                }
                tauri::webview::NewWindowResponse::<tauri::Wry>::Deny
            });

            builder.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running GH Release Downloader");
}
