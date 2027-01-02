# GH Release Downloader

[![CI](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/ci.yml/badge.svg)](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/ci.yml)
[![Build & Release](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/release.yml/badge.svg)](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/release.yml)

[简体中文](README.md) | English

A unified GitHub / Gitee Release browser and downloader. The same interface runs on Windows and Linux (Tauri), Android (Capacitor), and the Web, with multi-route downloads, resume, SHA-256 verification, and repository file previews.

> GPL-3.0-only · Current version v3.4.1 · [Changelog](CHANGELOG.md) · [Download the latest release](https://github.com/wupeng-engineer/GH-Release-Downloader/releases)

## Features

- **Repositories and releases**: search GitHub and Gitee repositories and paste repository links; browse paginated releases, filter by platform, and select multiple assets. Pre-release-only repositories fall back to showing their prereleases. Open the author's public repositories in pages, star or unstar with an account token, and expand long repository descriptions.
- **Discover and caching**: switch between GitHub and Gitee discovery. GitHub rankings and Gitee live summaries remain available while navigating through the app. Gitee public search works without a token.
- **Code and file previews**: branch file trees plus Markdown, tables, code, images, PDF, audio, and video previews. Repository-internal Markdown links open in the app; external links are confirmed and opened in the system browser.
- **Downloads**: queues, concurrent segments, resume, pause / resume / cancel / retry, and SHA-256 verification. Failed retries keep progress; switching mirrors resumes only when verification is trustworthy. Deleting a task removes its temporary files and saved file. Built-in mirrors support latency tests, automatic routing, and manual switching.
- **Mirror subscriptions**: default mirrors are updated from the signed `website/mirrors.json` in this repository. Some nodes are provided by [MirrorHub](https://mihsian77.github.io/MirrorHub/). Custom mirrors and direct GitHub access are preserved.
- **Subscriptions and settings**: favorite and watch repositories, ignore versions, project homepage app icons in the watch list (falling back to the owner avatar), one-click downloads of the latest and historical releases that match the current device platform (Android, Windows, Linux, or macOS), release notes with manual historical asset selection in the detail view, light/dark themes, responsive desktop/mobile layouts, and local JSON backup import/export.
- **In-app updates**: Windows, Linux, and Android packages require a SHA-256 digest and are verified before installation. Web builds open GitHub Releases.
- **Logs**: in-app log buffer, level filters, and export.

## Platforms

| Platform | Distribution |
| --- | --- |
| Windows 10/11 x64 | Tauri NSIS installer, portable exe, zip |
| Linux x64 | Tauri `.deb` (Ubuntu / Debian) |
| Android 7.0+ | Capacitor APK |
| Web | Vite static build or the official website |

## Download and install

Get the current version from [GitHub Releases](https://github.com/wupeng-engineer/GH-Release-Downloader/releases):

- Windows: `GHRD-<version>-windows-x64-setup.exe`, `-portable.exe`, or `.zip`. The installer is currently unsigned; the portable build and zip require WebView2.
- Linux: `GHRD-<version>-linux-x64.deb` for Ubuntu / Debian x64. Install with your package manager or by opening the file.
- Android: `GHRD-<version>-android-release.apk`. Allow "install unknown apps" when prompted.
- Web: no installation; use the website or build from source (see [Build & Development](BUILDING.en.md)).

## Screenshots

| Desktop | Mobile |
| --- | --- |
| ![Desktop home](docs/screenshots/desktop-home.png) | ![Mobile home](docs/screenshots/mobile-home.png) |
| ![Desktop download queue](docs/screenshots/desktop-downloads.png) | ![Mobile repository detail](docs/screenshots/mobile-detail.png) |

## Security and privacy

- Tauri 2 uses the system WebView without exposing Node.js. IPC is limited to an allowlist of download, file, and update commands; production builds ship a CSP and only allow navigation to the app's own origin. External links open in the system browser.
- Desktop updates fetch asset URL, size, and SHA-256 from this repository's official latest GitHub Release API. URLs passed by the renderer are only selections; the digest is never trusted from the renderer. Mirrors must wrap the original GitHub asset URL, and the digest is checked after download and again before installation.
- Desktop GitHub / Gitee tokens are read from the system credential store on demand; no credential is embedded at startup. Linux uses Secret Service for persistence and falls back to local storage when it is unavailable. Local file operations are restricted to the app download directory or user-approved directories, and real paths are checked before opening files.
- Verification uses the Release digest first. If a digest is missing, the app fetches checksum metadata directly from the repository and does not trust checksum metadata returned by a download mirror.

## Known limitations

- Anonymous GitHub API access is limited to 60 requests/hour and may be rate-limited.
- Public mirror availability changes over time; test, edit, add, or reset mirrors in Settings.
- Mirror-source updates depend on GitHub Pages / raw or reachable mirrors. If an update fails, the current and built-in mirrors remain in use.
- The Windows installer is not code-signed, so SmartScreen may warn about an unknown publisher.
- The portable build and zip require WebView2; the NSIS installer installs it when needed.
- Desktop updates are full installers only, without delta updates.
- On Linux, credentials use Secret Service over D-Bus; without Secret Service the app falls back to local storage and keeps tokens there.
- Gitee repository detail, repository listings, star status, and access verification prefer the `Authorization` header and fall back to the `access_token` query parameter only when an older endpoint rejects the header. Gitee search still uses the query parameter as documented by the API. A proxy or gateway that records URLs can expose the token in search or fallback requests; use Gitee tokens only on trusted networks.
- Gitee public repository search uses the Gitee search index and does not need a token. Tokens are used for starring and private/open API fallback; enable the `projects` scope. Gitee's API supports keyword and user dimensions only, not repository-only or README-content filters, and does not expose readable quota headers. If the public index is unavailable, the app falls back to the open API while keeping the Gitee web search link.
- Public repositories of an author come from the platform listing API. A few large Gitee organizations return 500 from that API; the app shows a web fallback but cannot guarantee a complete in-app list.
- Desktop downloads and updates ignore the system proxy by default so local DNS pinning remains effective. To use a system proxy, set `GHRD_USE_SYSTEM_PROXY=1`; the proxy's own DNS resolution is then outside the local pinning guarantee.

## More documentation

- [Build & Development](BUILDING.en.md) · [构建与开发](BUILDING.md)
- [简体中文 README](README.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Changelog](CHANGELOG.md)
- [Official website](https://wupeng-engineer.github.io/GH-Release-Downloader/)

## License

GPL-3.0-only. See [LICENSE](LICENSE) for the full terms.
Third-party notices for Tabler Icons, MirrorHub mirror metadata, npm dependencies, and the Tauri NSIS template are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The Rust dependency inventory and license texts are in [RUST_THIRD_PARTY_NOTICES.md](RUST_THIRD_PARTY_NOTICES.md).
