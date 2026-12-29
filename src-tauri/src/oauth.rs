use std::time::Duration;

use serde_json::Value;
use tauri::State;

use crate::net::HttpClient;

async fn post_github_oauth(
    client: &reqwest::Client,
    url: &str,
    params: &[(&str, &str)],
) -> Result<Value, String> {
    let body = {
        let mut serializer = url::form_urlencoded::Serializer::new(String::new());
        for (key, value) in params {
            serializer.append_pair(key, value);
        }
        serializer.finish()
    };
    let response = client
        .post(url)
        .header(reqwest::header::ACCEPT, "application/json")
        .header(
            reqwest::header::CONTENT_TYPE,
            "application/x-www-form-urlencoded",
        )
        .header(reqwest::header::USER_AGENT, "GH-Release-Downloader")
        .timeout(Duration::from_secs(20))
        .body(body)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    let status = response.status();
    let text = response.text().await.map_err(|error| error.to_string())?;
    match serde_json::from_str::<Value>(&text) {
        Ok(data) if data.is_object() => Ok(data),
        Ok(_) => Err("GitHub 授权服务返回了空响应".into()),
        Err(_) => {
            if status.is_success() {
                Err("GitHub 授权服务返回了无法解析的响应".into())
            } else {
                Err(format!(
                    "GitHub 授权服务请求失败（HTTP {}）",
                    status.as_u16()
                ))
            }
        }
    }
}

#[tauri::command]
pub async fn oauth_github_device_code(
    http: State<'_, HttpClient>,
    client_id: String,
    scope: String,
) -> Result<Value, String> {
    let client_id = client_id.trim().to_string();
    if client_id.is_empty() || client_id.len() > 200 {
        return Err("GitHub OAuth Client ID 无效".into());
    }
    let trimmed_scope = scope.trim();
    let scope: String = if trimmed_scope.is_empty() {
        "public_repo".to_string()
    } else {
        trimmed_scope.chars().take(200).collect()
    };
    let scope = if scope.trim().is_empty() {
        "public_repo".to_string()
    } else {
        scope
    };
    post_github_oauth(
        &http.0,
        "https://github.com/login/device/code",
        &[("client_id", &client_id), ("scope", &scope)],
    )
    .await
}

#[tauri::command]
pub async fn oauth_github_access_token(
    http: State<'_, HttpClient>,
    client_id: String,
    device_code: String,
) -> Result<Value, String> {
    let client_id = client_id.trim().to_string();
    let device_code = device_code.trim().to_string();
    if client_id.is_empty() || client_id.len() > 200 {
        return Err("GitHub OAuth Client ID 无效".into());
    }
    if device_code.is_empty() || device_code.len() > 500 {
        return Err("设备码无效".into());
    }
    post_github_oauth(
        &http.0,
        "https://github.com/login/oauth/access_token",
        &[
            ("client_id", &client_id),
            ("device_code", &device_code),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ],
    )
    .await
}
