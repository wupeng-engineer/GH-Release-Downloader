use std::net::{Ipv4Addr, SocketAddr};
use std::time::Duration;

use reqwest::header::HeaderMap;
use url::Url;

/// Shared HTTP client. Redirects are handled manually so every hop can be validated.
#[derive(Clone)]
pub struct HttpClient(pub reqwest::Client);

impl HttpClient {
    pub fn new() -> Self {
        let mut builder = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(30));
        if !system_proxy_enabled() {
            builder = builder.no_proxy();
        }
        let client = builder
            .build()
            .expect("failed to build HTTP client");
        Self(client)
    }
}

fn system_proxy_enabled() -> bool {
    std::env::var("GHRD_USE_SYSTEM_PROXY")
        .map(|value| matches!(value.to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
        .unwrap_or(false)
}

#[derive(Debug, Clone)]
pub struct FetchError {
    pub message: String,
    pub status_code: Option<u16>,
}

impl FetchError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            status_code: None,
        }
    }
}

fn is_private_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    a == 0
        || a == 10
        || a == 127
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 0 && c == 2)
        || (a == 192 && b == 88 && c == 99)
        || (a == 192 && b == 168)
        || (a == 198 && (b == 18 || b == 19))
        || (a == 198 && b == 51 && c == 100)
        || (a == 203 && b == 0 && c == 113)
        || (a == 100 && (64..=127).contains(&b))
        || a >= 224
}

fn is_private_ipv6(ip: std::net::Ipv6Addr) -> bool {
    if ip.is_unspecified() || ip.is_loopback() {
        return true;
    }
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_private_ipv4(v4);
    }
    let segments = ip.segments();
    let first = segments[0];
    if segments[..6].iter().all(|segment| *segment == 0) {
        // IPv4-compatible (deprecated) ::a.b.c.d.
        let v4 = Ipv4Addr::new(
            (segments[6] >> 8) as u8,
            segments[6] as u8,
            (segments[7] >> 8) as u8,
            segments[7] as u8,
        );
        return is_private_ipv4(v4);
    }
    (first & 0xfe00) == 0xfc00
        || (first & 0xffc0) == 0xfe80
        || (first & 0xff00) == 0xff00
        || (first == 0x2001 && segments[1] == 0x0db8)
        || (first == 0x2001 && segments[1] == 0x0000)
        || first == 0x2002
        || (first == 0x0064
            && segments[1] == 0xff9b
            && segments[2..6].iter().all(|segment| *segment == 0))
}

pub fn is_private_hostname(hostname: &str) -> bool {
    let host = hostname
        .trim()
        .trim_matches(|c| c == '[' || c == ']')
        .trim_end_matches('.')
        .to_lowercase();
    if host.is_empty() {
        return true;
    }
    if host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
    {
        return true;
    }
    if let Ok(ip) = host.parse::<Ipv4Addr>() {
        return is_private_ipv4(ip);
    }
    if let Ok(ip) = host.parse::<std::net::Ipv6Addr>() {
        return is_private_ipv6(ip);
    }
    false
}

pub fn is_allowed_download_url(raw: &str) -> bool {
    match Url::parse(raw) {
        Ok(url) => {
            url.scheme() == "https"
                && url.username().is_empty()
                && url.password().is_none()
                && url
                    .host_str()
                    .map(|host| !is_private_hostname(host))
                    .unwrap_or(false)
        }
        Err(_) => false,
    }
}

pub fn is_allowed_external_url(raw: &str) -> bool {
    if raw.is_empty() || raw.len() > 4096 {
        return false;
    }
    match Url::parse(raw) {
        Ok(url) => {
            (url.scheme() == "https" || url.scheme() == "http")
                && url.username().is_empty()
                && url.password().is_none()
        }
        Err(_) => false,
    }
}

pub fn is_allowed_update_asset_url(raw: &str) -> bool {
    if !is_allowed_download_url(raw) {
        return false;
    }
    match Url::parse(raw) {
        Ok(url) => match url.host_str() {
            Some(host) => {
                let host = host.to_lowercase();
                host == "github.com"
                    || host == "api.github.com"
                    || host.ends_with(".githubusercontent.com")
            }
            None => false,
        },
        Err(_) => false,
    }
}

fn is_private_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(ip) => is_private_ipv4(ip),
        std::net::IpAddr::V6(ip) => is_private_ipv6(ip),
    }
}

async fn resolve_public_host(url: &Url) -> Result<Option<SocketAddr>, FetchError> {
    let host = url
        .host_str()
        .ok_or_else(|| FetchError::new("下载地址缺少主机名"))?
        .trim_matches(|c| c == '[' || c == ']');
    if let Ok(ip) = host.parse::<std::net::IpAddr>() {
        return if is_private_ip(ip) {
            Err(FetchError::new("下载地址指向本机或内网"))
        } else {
            Ok(None)
        };
    }
    if is_private_hostname(host) {
        return Err(FetchError::new("下载地址指向本机或内网"));
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let lookup = tokio::time::timeout(
        Duration::from_secs(10),
        tokio::net::lookup_host((host, port)),
    )
    .await
    .map_err(|_| FetchError::new("下载地址解析超时"))?
    .map_err(|error| FetchError::new(format!("下载地址解析失败：{error}")))?;
    let mut pinned = None;
    for address in lookup {
        if is_private_ip(address.ip()) {
            return Err(FetchError::new("下载地址解析到内网地址"));
        }
        if pinned.is_none() {
            pinned = Some(address);
        }
    }
    pinned
        .map(Some)
        .ok_or_else(|| FetchError::new("下载地址未解析到可用地址"))
}

/// Fetch a URL while validating every redirect hop against the download URL policy.
pub async fn fetch_with_validated_redirects(
    client: &reqwest::Client,
    url: &str,
    headers: &HeaderMap,
) -> Result<reqwest::Response, FetchError> {
    let mut current = url.to_string();
    for _ in 0..8 {
        let parsed = Url::parse(&current).map_err(|_| FetchError::new("下载地址无效"))?;
        let pinned = resolve_public_host(&parsed).await?;
        let request_client = if let Some(address) = pinned {
            let host = parsed
                .host_str()
                .ok_or_else(|| FetchError::new("下载地址缺少主机名"))?;
            let mut builder = reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(30))
                // Pin the validated address so a second DNS answer cannot
                // rebind the download to a private address.
                .resolve(host, address);
            if !system_proxy_enabled() {
                builder = builder.no_proxy();
            }
            builder
                .build()
                .map_err(|error| FetchError::new(error.to_string()))?
        } else {
            client.clone()
        };
        let response = request_client
            .get(&current)
            .headers(headers.clone())
            .send()
            .await
            .map_err(|error| FetchError::new(error.to_string()))?;
        let status = response.status().as_u16();
        if ![301, 302, 303, 307, 308].contains(&status) {
            return Ok(response);
        }
        let location = response
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        let Some(location) = location else {
            return Err(FetchError::new("下载重定向缺少目标地址"));
        };
        let next = Url::parse(&current)
            .ok()
            .and_then(|base| base.join(&location).ok())
            .map(|next| next.to_string());
        let Some(next) = next else {
            return Err(FetchError::new("下载重定向地址无效"));
        };
        if !is_allowed_download_url(&next) {
            return Err(FetchError::new("下载地址被重定向到不受支持的地址"));
        }
        current = next;
    }
    Err(FetchError::new("下载重定向次数过多"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_urls_must_be_public_https() {
        assert!(is_allowed_download_url(
            "https://github.com/owner/repo/releases/download/v1/app.exe"
        ));
        assert!(!is_allowed_download_url("http://github.com/owner/repo"));
        assert!(!is_allowed_download_url("https://user:pass@github.com/x"));
        assert!(!is_allowed_download_url("https://127.0.0.1/x"));
        assert!(!is_allowed_download_url("https://192.168.1.10/x"));
        assert!(!is_allowed_download_url("https://192.0.2.1/x"));
        assert!(!is_allowed_download_url("https://198.18.0.1/x"));
        assert!(!is_allowed_download_url("https://203.0.113.1/x"));
        assert!(!is_allowed_download_url("https://localhost./x"));
        assert!(!is_allowed_download_url("https://[::1]/x"));
        assert!(!is_allowed_download_url("https://[fd00::1]/x"));
        assert!(!is_allowed_download_url("https://[2001:db8::1]/x"));
        assert!(!is_allowed_download_url("https://[2002::1]/x"));
        assert!(!is_allowed_download_url("https://[64:ff9b::7f00:1]/x"));
        assert!(!is_allowed_download_url("file:///etc/passwd"));
    }

    #[test]
    fn update_urls_must_point_to_github() {
        assert!(is_allowed_update_asset_url(
            "https://github.com/wupeng-engineer/GH-Release-Downloader/releases/download/v2.7.3/GHRD-2.7.3-windows-x64-setup.exe"
        ));
        assert!(is_allowed_update_asset_url(
            "https://objects.githubusercontent.com/github-production-release-asset/x"
        ));
        assert!(!is_allowed_update_asset_url("https://example.com/x.exe"));
        assert!(!is_allowed_update_asset_url("http://github.com/x"));
    }

    #[test]
    fn external_urls_allow_http_and_https_only() {
        assert!(is_allowed_external_url("https://github.com"));
        assert!(is_allowed_external_url("http://example.com/path"));
        assert!(!is_allowed_external_url("javascript:alert(1)"));
        assert!(!is_allowed_external_url("file:///etc/passwd"));
        assert!(!is_allowed_external_url("https://user:pass@example.com"));
        assert!(!is_allowed_external_url(&format!(
            "https://{}/x",
            "a".repeat(5000)
        )));
    }
}
