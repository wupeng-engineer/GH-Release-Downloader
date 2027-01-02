# 构建与开发

[简体中文](BUILDING.md) | [English](BUILDING.en.md)

本文件面向开发、构建与发布维护，用户使用说明见 [README.md](README.md)。

## 环境要求

- Node.js 22+、pnpm 11+
- Web / 前端开发：无需额外原生工具链
- Windows 桌面：Rust stable、MSVC 工具链
- Linux 桌面：Rust stable、WebKitGTK 4.1、`libdbus-1-dev`、`pkg-config` 等 Tauri 系统依赖
- Android：JDK 21、Android SDK（Platform 35、Build-Tools 35.0.0）

CI 中使用的 Linux 依赖安装命令可直接在 [.github/workflows/ci.yml](.github/workflows/ci.yml) 查看。

## 常用命令

```bash
pnpm install

pnpm dev            # Web 开发，默认 http://127.0.0.1:5173
pnpm desktop:dev    # Tauri 桌面开发

pnpm typecheck
pnpm test
pnpm build
pnpm verify         # 版本校验、类型检查与单元测试
pnpm verify --rust  # 追加 build、cargo check 与 Rust 测试
pnpm verify --full  # 再追加 clippy
```

GitHub 设备码 OAuth 需要复制 `.env.example` 为 `.env.local`，并设置 `VITE_GITHUB_CLIENT_ID`；未配置时可直接使用个人令牌。

## 前端与 Rust 开发

- 前端入口：[src/main.tsx](src/main.tsx)，页面在 [src/screens](src/screens)，桥接层在 [src/platform/bridge.ts](src/platform/bridge.ts)。
- 桌面后端：[src-tauri/src](src-tauri/src)，Tauri 配置在 [src-tauri/tauri.conf.json](src-tauri/tauri.conf.json)。
- 模块与安全边界说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## Windows 桌面

```bash
pnpm desktop:build
pnpm desktop:package
```

产物位于 `release/desktop/`：NSIS 安装版、便携 exe 和 zip。当前未配置代码签名证书；便携版与 zip 需要系统已安装 WebView2。

NSIS 安装器使用 [src-tauri/windows/installer.nsi](src-tauri/windows/installer.nsi) 模板。升级时直接覆盖旧版本，不运行旧版卸载器，避免删除 WebView2 中的收藏、订阅和本地设置。

## Linux 桌面

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libdbus-1-dev pkg-config build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf
pnpm desktop:build
pnpm desktop:package:linux
```

产物：`release/linux/GHRD-<version>-linux-<arch>.deb`。平台覆盖配置在 [src-tauri/tauri.linux.conf.json](src-tauri/tauri.linux.conf.json)；打包脚本会精确匹配当前版本和架构，并用 `dpkg-deb` 复核版本。

Linux 凭据通过 Secret Service（D-Bus）持久化；系统未提供 Secret Service 时回退到本地存储。安装包声明 `libdbus-1-3` 依赖。

桌面下载与更新默认绕过系统代理，以保证内网地址校验有效。需要系统代理时设置 `GHRD_USE_SYSTEM_PROXY=1`；此时代理端的 DNS 解析不受本地固定校验保护。

## Android

```bash
pnpm android:build
```

产物：`release/android/GHRD-<version>-android-release.apk`。需要 `JAVA_HOME` 指向 JDK 21，并配置 `ANDROID_HOME` / `ANDROID_SDK_ROOT`。

发布签名可通过 `android/keystore.properties`，或 `ANDROID_KEYSTORE_PATH`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` 提供；GitHub Actions 使用 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` 四个 secrets。tag 构建缺少 release keystore 时会失败；本地构建和手动 `workflow_dispatch` 允许回退 debug 签名（仅用于测试）。请勿提交 keystore、密码或私钥。

## 版本发布

版本号以 `package.json` 为准，tag 必须与 `package.json` 版本一致（例如 `v3.3.0`）。`pnpm version:tag` 会检查工作区干净且 `CHANGELOG.md` 包含当前版本。

```bash
# 1. 修改 package.json version，并更新 CHANGELOG.md、README.md、README.en.md
pnpm release:prepare 3.3.0   # 可选版本号；同步版本文件并跑快速验证

# 2. 提交版本改动后
pnpm version:tag
git push origin master v3.3.0
```

`Build & Release` 会构建 Windows、Android 与 Linux 并发布 GitHub Release；`CI` 在 push / PR 上执行类型检查、测试、构建、网站版本检查以及 Rust / Android 检查。也可以在 Actions 手动运行 `Build & Release`，仅生成构建 artifacts。

发布后可运行：

```bash
pnpm release:status v3.3.0 --watch
```

查看 Actions 与 Release 资产状态（输出为紧凑摘要，可设置 `GITHUB_TOKEN` 提高 API 限额）。`release:status` 还会检查 Windows、Android、Linux 资产及 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`SHA256SUMS.txt` 是否完整。

## 维护镜像源

编辑 `website/mirrors.json` 后运行 `pnpm mirrors:sign`，再把 JSON 与 `website/mirrors.json.sig` 一起提交。签名私钥默认位于 `~/.dsh/ghrd-mirror-signing-key.pem`，可用 `GHRD_MIRROR_SIGNING_KEY` 指定其他 PEM 文件；私钥不要提交到仓库。App 只接受签名校验通过的线路源，因此修改 JSON 后忘记重新签名时，更新会被拒绝，验证测试也会失败。

## 技术栈

React + TypeScript + Vite · Tauri 2（Rust）· Capacitor · marked + DOMPurify · Vitest

Rust 依赖增删或升级后，运行 `pnpm notices:rust` 更新 [RUST_THIRD_PARTY_NOTICES.md](RUST_THIRD_PARTY_NOTICES.md)；`pnpm notices:rust:check` 可在 CI 中检查是否过期。

## 许可

本项目基于 [GPL-3.0-only](LICENSE) 许可发布。第三方许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
