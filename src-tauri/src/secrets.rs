use keyring::Entry;
use serde::{Deserialize, Serialize};

const KEYRING_SERVICE: &str = "io.ghrd.app";
const KEYRING_USER: &str = "credentials";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StoredCredentials {
    #[serde(default)]
    pub github_token: String,
    #[serde(default)]
    pub gitee_token: String,
    #[serde(default)]
    pub webdav_password: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialsResponse {
    pub available: bool,
    pub github_token: String,
    pub gitee_token: String,
    pub webdav_password: String,
}

fn normalize(value: StoredCredentials) -> StoredCredentials {
    let cut = |text: String| text.chars().take(8192).collect::<String>();
    StoredCredentials {
        github_token: cut(value.github_token),
        gitee_token: cut(value.gitee_token),
        webdav_password: cut(value.webdav_password),
    }
}

fn entry() -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|error| error.to_string())
}

pub fn read_credentials() -> CredentialsResponse {
    let empty = |available: bool| CredentialsResponse {
        available,
        github_token: String::new(),
        gitee_token: String::new(),
        webdav_password: String::new(),
    };
    let Ok(entry) = entry() else {
        return empty(false);
    };
    match entry.get_password() {
        Ok(text) => match serde_json::from_str::<StoredCredentials>(&text) {
            Ok(credentials) => {
                let credentials = normalize(credentials);
                CredentialsResponse {
                    available: true,
                    github_token: credentials.github_token,
                    gitee_token: credentials.gitee_token,
                    webdav_password: credentials.webdav_password,
                }
            }
            Err(_) => empty(false),
        },
        Err(keyring::Error::NoEntry) => empty(true),
        Err(_) => empty(false),
    }
}

pub fn write_credentials(value: StoredCredentials) -> bool {
    let credentials = normalize(value);
    let Ok(entry) = entry() else {
        return false;
    };
    let Ok(json) = serde_json::to_string(&credentials) else {
        return false;
    };
    entry.set_password(&json).is_ok()
}

#[tauri::command]
pub async fn secrets_get() -> CredentialsResponse {
    read_credentials()
}

#[tauri::command]
pub async fn secrets_set(credentials: StoredCredentials) -> bool {
    write_credentials(credentials)
}
