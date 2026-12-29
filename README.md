# GH Release Downloader

[![CI](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/ci.yml/badge.svg)](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/ci.yml)
[![Build & Release](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/release.yml/badge.svg)](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/release.yml)

一个使用同一套代码覆盖 **移动端 / 折叠屏 / 桌面端** 的 GitHub / Gitee Release 查询与下载工具。支持 Windows 桌面（Tauri，Rust 后端）与 Android（Capacitor），并保留可直接运行的 Web 开发模式。

> 项目协议：GPL-3.0-only · 当前版本：v3.0.3
>
> 详细变更记录见 [CHANGELOG.md](CHANGELOG.md)。

## 功能特性

### 仓库与 Release 查询
- 支持 GitHub / Gitee 仓库名、用户搜索、关键词搜索，以及直接粘贴仓库链接 / `owner/repo`。
- Release 列表分页读取；仓库只有预发布版本时会自动展示 pre-release 版本，避免误显示为没有 Release。
- 平台筛选（Windows / macOS / Linux / Android 等）与结果排序、分页加载。
- 仓库详情展示 Star、语言、协议、简介、版本列表与资产列表。
- 发现页提供热门项目、Android 工具、KMP & Compose、中文项目等实时榜单，支持“查看更多”。

### 仓库代码与文件浏览
- 仓库详情内置代码标签页：任意分支 / 默认分支的文件树、目录展开、文件筛选与刷新。
- 支持任意文件类型预览：Markdown（含表格与代码块）、CSV / TSV 表格、纯文本 / 代码（语法着色）、图片、PDF、音频、视频，其他二进制文件提供下载 / 在浏览器打开。
- 支持复制内容、下载文件、在仓库页面查看。

### 下载能力
- 资产多选、按平台筛选、下载队列与任务详情。
- 断点续传、并发分段、暂停 / 继续 / 取消、失败重试、重新下载。
- SHA-256 校验：优先读取 Release digest；缺少 digest 时直连仓库获取同版本校验文件（不经过下载镜像）；校验失败会标记并保留文件。
- 取消后的任务支持重新下载、换源、删除；已完成 / 失败任务的清理与定位。
- 内置镜像池（GitHub 代理线路，部分来自 MirrorHub 巡检）并支持测速、自动选路、手动换源；移动端与桌面端均支持镜像源增删改查与恢复默认。
- 下载完成通知、日志与诊断页（环形日志缓冲、按级别筛选、清空确认）。

### 收藏、订阅与设置
- 收藏与订阅均为独立页面；桌面端列表 + 右侧详情，移动端单页详情，查看不跳转其他路由。
- 订阅跟踪仓库最新 Release 与资产元数据，支持检查更新、忽略此版本、移除订阅。
- 设置项覆盖下载目录、默认平台、资产类型、并发任务数、分段数、仅 Wi-Fi 下载、自动校验、Android APK 安装、镜像源、主题（浅色 / 深色 / 跟随系统）、大屏双栏等。
- 令牌与授权：GitHub 个人令牌、设备码 OAuth（需配置 Client ID）、Gitee 私人令牌；令牌仅保存在本机。
- 本地 JSON 备份：在设置 → 备份与同步中导出配置、收藏与订阅（`format: ghrd-backup`，不含 GitHub / Gitee 令牌与 WebDAV 密码），Web、桌面与 Android 均可导出。
- 支持浅色 / 深色主题、动态布局（手机 / 折叠屏双栏 / 桌面三栏）。

### 应用内更新
- 从 GitHub Releases 自动检查新版本，在「设置 → 关于」中手动检查、查看版本并开启/关闭自动检查与自动下载更新包。
- 桌面端（Tauri）：下载完整安装包并启动安装程序（不再提供 NSIS 增量更新）。
- Android：下载 APK 并通过系统安装器安装，缺少“安装未知应用”权限时自动引导授权。
- Web 端：跳转到 GitHub Releases 页面手动下载。
- 更新下载复用镜像线路池：桌面端与 Android 更新包必须提供 SHA-256 digest；按当前线路顺序尝试多个来源，校验通过后才允许安装，摘要缺失或校验不一致不会安装。
- 更新弹窗展示版本信息、安装包大小、更新日志（Markdown）、下载进度与错误重试。

## 支持平台

| 平台 | 形态 | 状态 |
| --- | --- | --- |
| Windows 10/11 x64 | Tauri NSIS 安装版 + 便携版 `.exe` + `.zip` | 支持（GitHub Actions 构建；需 WebView2 运行时） |
| Android 7.0+（minSdk 23） | Capacitor WebView APK | 支持（release 签名，未配置 keystore 时回退 debug） |
| 折叠屏 / 平板 | Web 响应式双栏布局 | 支持 |
| Web | Vite 开发 / 静态构建 | 支持（开发与调试） |
| macOS / Linux 桌面 | Tauri | 可按需启用（需自行配置对应 bundle 目标） |

## 应用截图

以下截图来自真实运行的应用构建，由无头 Edge 打开本地构建产物后连接 GitHub API 并执行真实镜像测速生成，页面数据为实际接口返回。

### 桌面端

| 首页搜索与仓库详情 | 发现榜单 |
| --- | --- |
| ![桌面端首页：搜索列表与仓库版本资产](docs/screenshots/desktop-home.png) | ![桌面端发现页：榜单与所选仓库详情](docs/screenshots/desktop-discover.png) |
| **下载任务与 SHA-256 校验** | **仓库代码与 README 浏览** |
| ![桌面端下载队列、任务详情与校验信息](docs/screenshots/desktop-downloads.png) | ![桌面端仓库代码树与 README 渲染](docs/screenshots/desktop-code.png) |
| **线路池与真实测速** | **关于与版本更新** |
| ![桌面端下载与镜像设置中的线路池和真实测速结果](docs/screenshots/desktop-mirrors.png) | ![桌面端关于页与版本更新设置](docs/screenshots/desktop-about.png) |

### 移动端

| 首页搜索 | 仓库详情与资产选择 |
| --- | --- |
| ![移动端首页搜索结果](docs/screenshots/mobile-home.png) | ![移动端仓库详情与 Release 资产选择](docs/screenshots/mobile-detail.png) |
| **仓库代码与文件预览** | **线路池与真实测速** |
| ![移动端仓库代码树与文件预览](docs/screenshots/mobile-code.png) | ![移动端线路池与真实测速结果](docs/screenshots/mobile-mirrors.png) |

## 界面设计

高保真设计稿保存在 [`docs/design/ghrd`](docs/design/ghrd)，可直接用浏览器打开 `docs/design/ghrd/home.html`、`desktop-home.html`、`fold.html`、`detail.html`、`downloads.html`、`settings.html` 等查看。

## 技术栈

- React 19 + TypeScript 5.8 + Vite 6
- Tauri 2（Rust 后端，系统 WebView2）+ NSIS（Windows 桌面打包）
- Capacitor 7（Android 容器，`@capacitor/filesystem`、`@capacitor/share`）
- marked + DOMPurify（Markdown 渲染与净化）
- Vitest 5（单元测试）

## 快速开始

环境要求：
- Node.js 22+
- pnpm 11+
- Windows 桌面构建额外需要：Rust stable（含 MSVC 工具链）
- Linux 下开发 / 检查 Rust 后端额外需要：WebKitGTK 4.1、GTK 3 等 Tauri 系统依赖（见 CI 工作流）
- Android 构建额外需要：JDK 21、Android SDK（Platform 35、Build-Tools 35.0.0）

```bash
pnpm install

# Web 开发（默认 http://127.0.0.1:5173）
pnpm dev

# 桌面开发（Vite + Tauri）
pnpm desktop:dev

# 检查 / 构建
pnpm typecheck
pnpm test
pnpm build

# 仅检查 Rust 后端（需先 pnpm build 生成 dist）
pnpm desktop:check
```

### 环境变量

复制 `.env.example` 为 `.env.local`：

```bash
VITE_GITHUB_CLIENT_ID=你的GitHubOAuthAppClientID
```

用于设置页的 GitHub 设备码 OAuth 授权；未配置时仍可直接粘贴个人令牌。Gitee 仅支持手动令牌。

## 构建与打包

### Windows 桌面端

```bash
pnpm desktop:build
pnpm desktop:package
```

`pnpm desktop:build` 由 Tauri CLI 完成：先执行 `pnpm build` 生成 Web 资源，再用 Rust 编译桌面程序并生成 NSIS 安装包；`pnpm desktop:package` 把产物整理到 `release/desktop/`：
- `GHRD-<version>-windows-x64-setup.exe`（NSIS 安装版，安装时会按需引导下载 WebView2）
- `GHRD-<version>-windows-x64-portable.exe`（免安装，需系统已有 WebView2）
- `GHRD-<version>-windows-x64.zip`（压缩包，需系统已有 WebView2）

> 当前未配置代码签名证书，Windows SmartScreen 可能提示未知发布者。
>
> 从 Electron 版本升级到 Tauri 版本后，WebView 本地存储（设置、收藏、订阅、日志）与系统密钥库不互通，需要重新配置；旧版下载目录中的文件不受影响。

### Android

```bash
pnpm android:sync    # 仅同步 Web 资源到 Android 工程
pnpm android:build   # 构建 dist + cap sync + Gradle 打包并复制 APK 到 release/android
```

产物：`release/android/GHRD-<version>-android-release.apk`。

Android 构建要求 `JAVA_HOME` 指向 JDK 21，并设置好 `ANDROID_HOME` / `ANDROID_SDK_ROOT`。也可直接：

```bash
cd android
./gradlew assembleRelease
```

### Android 发布签名

在 `android/keystore.properties`（已被 `.gitignore` 忽略）配置：

```properties
storeFile=/absolute/path/to/release.jks
storePassword=******
keyAlias=release
keyPassword=******
```

或使用环境变量 `ANDROID_KEYSTORE_PATH`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。GitHub Actions 会从仓库 Secrets 读取 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`；未配置时本地构建、手动构建和标签构建都会回退为 debug 签名并输出告警，仅用于测试。正式发布前请配置上述 release keystore secrets。

### 版本发布

版本号以 `package.json` 的 `version` 为唯一来源，发布 tag 必须为 `v<version>`。

1. 更新 `package.json` 的 `version`（格式 `MAJOR.MINOR.PATCH`；维护版本号时请递增 `MINOR` / `PATCH`，不要使用预发布后缀）。
2. 同步应用内版本号与 Android 版本信息：
   ```bash
   pnpm version:sync
   ```
   - `src/lib/version.ts` 的 `APP_VERSION` 与 `APP_VERSION_CODE` 会自动更新；
   - `src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` 的版本号会同步更新；
   - Android `versionName` 直接读取 `package.json`，`versionCode` 由 `android/app/build.gradle` 自动计算为 `MAJOR * 10000 + MINOR * 100 + PATCH`（例如 `2.7.0` → `20700`）；
   - `pnpm build` / `pnpm desktop:build` / `pnpm android:build` 也会在构建前自动执行同步。
3. 提交版本改动后创建并推送 tag：
   ```bash
   pnpm version:tag
   git push origin v2.7.0
   ```
   `pnpm version:tag` 会校验工作区是否干净，并只创建与 `package.json` 一致的 `v<version>` tag。
4. GitHub Actions 的 **Build & Release** 工作流会校验 `version.ts` 与 tag 是否匹配（tag 不是 `v<package.json version>` 时会失败），然后构建 Windows 与 Android 安装包，自动上传构建产物并创建 / 更新对应的 GitHub Release。

也可以在 Actions 页面手动运行 **Build & Release**（`workflow_dispatch`）只构建并下载 artifacts，不创建 Release。

## GitHub Actions

仓库内置两个工作流：

| 工作流 | 触发条件 | 内容 |
| --- | --- | --- |
| [CI](.github/workflows/ci.yml) | push 到 `master` / `main`、PR | 安装依赖、类型检查、单元测试、生产构建；Linux 上的 Rust 检查 / 单元测试与 Windows 上的 Rust 检查 |
| [Build & Release](.github/workflows/release.yml) | push 标签 `v*`、手动触发 | 并行构建 Windows 桌面端与 Android APK；标签构建自动创建 GitHub Release |
| 产物 | Actions artifacts | `GHRD-windows-x64`（setup exe + portable exe + zip）、`GHRD-android`（release apk） |

### 手动触发下载构建产物

1. 打开仓库 **Actions** → **Build & Release** → **Run workflow**。
2. 等待 `windows` 与 `android` 两个 job 完成。
3. 在本次运行页面底部 **Artifacts** 下载安装包。

## 项目结构

```text
.
├─ src/                    # 应用源码
│  ├─ api/                 # GitHub / Gitee / HTTP API
│  ├─ downloads/           # 下载引擎（Web fetch + Tauri 原生）
│  ├─ lib/                 # 解析、镜像、校验、Markdown、文件预览、存储、OAuth
│  ├─ platform/            # Web / Tauri / Capacitor 平台桥
│  ├─ screens/             # 手机 / 折叠屏 / 桌面页面
│  ├─ state/               # 全局 store 与设置
│  ├─ styles/              # 设计令牌与响应式样式
│  └─ ui/                  # 通用组件（代码浏览器、镜像编辑、导航等）
├─ src-tauri/              # Tauri (Rust) 桌面后端、配置与图标
├─ android/                # Capacitor Android 工程
├─ build/                  # 桌面 / 应用图标
├─ public/                 # 静态资源（图标 sprite、favicon）
├─ scripts/                # 图标生成、Android 构建、桌面产物整理脚本
├─ docs/                   # 文档与设计稿
├─ .github/workflows/      # GitHub Actions 工作流
├─ capacitor.config.ts
├─ vite.config.ts
└─ package.json
```

更详细的模块说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 已知限制

- GitHub 未配置令牌时使用匿名 API（60 次/小时），可能触发 `API 速率已用尽`，请在设置中配置 Token。
- 公共镜像线路可用性会随时间变化，可在设置页测速、增删改源或恢复默认。
- Android 发布包在未配置 release keystore 时会回退为 debug 签名；正式分发前请配置上述签名信息。
- 桌面端当前未签名，Windows SmartScreen 可能提示未知发布者。
- 桌面端更新统一下载完整安装包后再运行安装程序，不再支持 NSIS 增量更新。
- 免安装的便携版与 ZIP 依赖系统已安装 WebView2 运行时；NSIS 安装版会按需引导安装 WebView2。
- Tauri 版本的本地设置/收藏/订阅/日志与旧 Electron 版本不互通（WebView 存储隔离）。

## 安全说明

- Tauri 2 使用系统 WebView（Windows 为 WebView2）加载前端，前端不暴露 Node.js 能力；Rust 后端通过白名单 IPC 命令提供下载、文件、更新等能力，生产包内置 CSP 内容安全策略；应用只允许导航到自身页面（`tauri://localhost` / `tauri.localhost`），外部链接交给系统浏览器。
- 应用更新固定为 `wupeng-engineer/GH-Release-Downloader` 仓库的资产，并要求提供 SHA-256 digest；镜像地址必须包裹原始 GitHub 资产地址，校验通过后才进入可安装状态，缺少摘要或校验失败不会提供安装。
- GitHub / Gitee / WebDAV 令牌在桌面端通过系统凭据库（`keyring`：Windows Credential Manager / macOS Keychain / Linux Secret Service）加密保存，Web 端保存在浏览器本地存储；桌面启动脚本不再内嵌令牌，首屏后通过 IPC 按需读取。
- 下载与本地文件操作限制在应用默认下载目录或用户授权的目录内；桌面 IPC 文件写入仅允许文本 / 日志 / JSON 导出，打开本地文件前会解析并校验最终真实路径；Gitee 令牌通过请求头发送，日志与错误信息不输出令牌内容。
- GitHub Actions 使用固定提交 SHA 的官方 Action，发布作业仅授予 `contents: write`；tag 发布要求 Android keystore 签名配置完整，缺少密钥时构建失败，CI 也会编译 Android 构建。
- OAuth 设备码默认申请 `public_repo` 权限；需要访问私有仓库时请在个人令牌创建页自行添加 `repo` 权限。

## 许可

本项目基于 [GPL-3.0-only](https://www.gnu.org/licenses/gpl-3.0.html) 许可发布。
