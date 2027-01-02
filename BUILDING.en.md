# Build & Development

[简体中文](BUILDING.md) | English

This guide is for development, packaging, and release maintenance. For end-user information, see [README.en.md](README.en.md).

## Requirements

- Node.js 22+ and pnpm 11+
- Web/frontend development: no additional native toolchain
- Windows desktop: Rust stable and the MSVC toolchain
- Linux desktop: Rust stable, WebKitGTK 4.1, `libdbus-1-dev`, `pkg-config`, and the other Tauri system dependencies
- Android: JDK 21 and Android SDK (Platform 35, Build-Tools 35.0.0)

The exact Linux packages installed in CI are listed in [.github/workflows/ci.yml](.github/workflows/ci.yml).

## Common commands

```bash
pnpm install

pnpm dev            # Web dev server, http://127.0.0.1:5173
pnpm desktop:dev    # Tauri desktop development

pnpm typecheck
pnpm test
pnpm build
pnpm verify         # version check, typecheck, and unit tests
pnpm verify --rust  # also build, cargo check, and Rust tests
pnpm verify --full  # also clippy
```

GitHub device-flow OAuth requires copying `.env.example` to `.env.local` and setting `VITE_GITHUB_CLIENT_ID`. Without it, personal access tokens still work.

## Frontend and Rust

- Frontend entry: [src/main.tsx](src/main.tsx); screens live in [src/screens](src/screens); the bridge is [src/platform/bridge.ts](src/platform/bridge.ts).
- Desktop backend: [src-tauri/src](src-tauri/src); Tauri config: [src-tauri/tauri.conf.json](src-tauri/tauri.conf.json).
- Architecture and security boundaries: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Windows desktop

```bash
pnpm desktop:build
pnpm desktop:package
```

Outputs go to `release/desktop/`: NSIS setup, portable exe, and zip. The Windows installer is currently unsigned; the portable build and zip require WebView2 on the system.

The NSIS installer uses [src-tauri/windows/installer.nsi](src-tauri/windows/installer.nsi). Upgrades install over the old version without running the old uninstaller, preserving data stored in the WebView profile.

## Linux desktop

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libdbus-1-dev pkg-config build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf
pnpm desktop:build
pnpm desktop:package:linux
```

Output: `release/linux/GHRD-<version>-linux-<arch>.deb`. The platform override is [src-tauri/tauri.linux.conf.json](src-tauri/tauri.linux.conf.json). The packaging script matches the exact current version and architecture and verifies the version with `dpkg-deb`.

Linux credentials are persisted through Secret Service over D-Bus; when Secret Service is unavailable they fall back to local storage. The package declares a `libdbus-1-3` dependency.

Desktop downloads and updates bypass the system proxy by default so local address validation remains effective. Set `GHRD_USE_SYSTEM_PROXY=1` to use the system proxy; its DNS resolution is then not covered by the local pinning guarantee.

## Android

```bash
pnpm android:build
```

Output: `release/android/GHRD-<version>-android-release.apk`. `JAVA_HOME` must point to JDK 21 and `ANDROID_HOME` / `ANDROID_SDK_ROOT` must be configured.

Release signing can be supplied through `android/keystore.properties`, or through `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`. GitHub Actions uses four secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`. Tag builds fail when release signing is missing; local builds and manual `workflow_dispatch` runs may fall back to debug signing for testing only. Never commit keystores, passwords, or private keys.

## Releasing

The version in `package.json` is the source of truth; the tag must match it, for example `v3.3.0`. `pnpm version:tag` requires a clean working tree and a `CHANGELOG.md` entry for the current version.

```bash
# 1. Update package.json, CHANGELOG.md, README.md, and README.en.md
pnpm release:prepare 3.3.0   # optional version argument

# 2. Commit the release changes, then:
pnpm version:tag
git push origin master v3.3.0
```

`Build & Release` builds Windows, Android, and Linux and publishes the GitHub Release. `CI` runs typecheck, tests, build, website version checks, Rust checks, and Android checks on pushes and pull requests. `Build & Release` can also be started manually to produce artifacts without publishing a release.

After publishing:

```bash
pnpm release:status v3.3.0 --watch
```

This prints a compact Actions and Release asset summary. Set `GITHUB_TOKEN` to raise API limits. It checks Windows, Android, and Linux assets, plus `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `SHA256SUMS.txt`.

## Mirror source maintenance

Edit `website/mirrors.json`, run `pnpm mirrors:sign`, then commit both `website/mirrors.json` and `website/mirrors.json.sig`. The default signing key is `~/.dsh/ghrd-mirror-signing-key.pem`; set `GHRD_MIRROR_SIGNING_KEY` to use another PEM file. Never commit the private key. The app only accepts mirror sources with a valid signature; forgetting to re-sign after editing the JSON makes the update fail and breaks verification tests.

## Tech stack

React + TypeScript + Vite · Tauri 2 (Rust) · Capacitor · marked + DOMPurify · Vitest

After adding, removing, or upgrading Rust dependencies, run `pnpm notices:rust` to update [RUST_THIRD_PARTY_NOTICES.md](RUST_THIRD_PARTY_NOTICES.md); `pnpm notices:rust:check` can verify freshness in CI.

## License

GPL-3.0-only. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
