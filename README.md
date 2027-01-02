# GH Release Downloader

[![CI](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/ci.yml/badge.svg)](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/ci.yml)
[![Build & Release](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/release.yml/badge.svg)](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/release.yml)

一个统一的 GitHub / Gitee Release 查询与下载工具：同一套 React 代码运行在 Windows（Tauri）、Android（Capacitor）和 Web 上。

> GPL-3.0-only · 当前版本 v3.2.0 · [更新日志](CHANGELOG.md) · [下载最新版](https://github.com/wupeng-engineer/GH-Release-Downloader/releases)

## 功能

- **仓库与 Release**：GitHub / Gitee 仓库与链接搜索（Gitee 支持关键词和用户维度）；Release 分页、平台筛选、资产多选；仅有预发布版本时自动回退展示；详情页可点击作者名查看其全部公开仓库（分页加载，无需令牌）；可 Star / 取消 Star 到仓库平台账号（需令牌）；仓库说明最多 5 行，点击查看完整弹窗。
- **发现与缓存**：发现页支持 GitHub / Gitee 切换，GitHub 动态榜单与 Gitee 实时汇总榜单；搜索和发现页切换页面后保留当前内容。Gitee 公开仓库搜索无需令牌，按用户维度也可匿名浏览；Gitee 榜单支持继续加载。
- **代码与文件预览**：分支文件树；Markdown、表格、代码、图片、PDF、音视频等文件预览；Markdown 中的仓库内文件链接直接打开，外部链接先确认再用浏览器打开。
- **下载**：队列、并发分段、断点续传、暂停 / 继续 / 取消 / 重试（失败重试保留进度；换源仅在可信校验下续传）；删除任务会清理临时文件与已保存文件；SHA-256 校验优先读取 Release digest；内置镜像池测速、自动选路与手动换源。
- **镜像源订阅**：内置线路由仓库中的 `website/mirrors.json` 在线订阅；JSON 附带 ECDSA 签名校验，且只收录通过发布文件内容、HTTP Range 与浏览器 CORS 复测的节点。部分节点由 [MirrorHub](https://mihsian77.github.io/MirrorHub/) 提供。可在设置中修改线路源地址、手动更新或开启启动自动更新；更新只替换内置线路，保留用户自定义线路与直连回退。
- **Release 调度台**：官网与 App 的动态首屏，以票据、线路与校验章展示当前版本状态；App 首启播放一次，首页保留可折叠 Release Sheet。
- **订阅与设置**：收藏与订阅更新检查、忽略版本；浅色 / 深色主题、响应式布局；本地 JSON 备份支持导出和导入，导入时合并收藏与订阅并与本地数据去重；关于页可查看内置更新日志。
- **应用内更新**：Windows / Android 更新包必须带 SHA-256 digest，校验通过后才允许安装；Web 跳转 Releases。
- **日志**：日志缓冲、级别筛选与导出。

## 支持平台

| 平台 | 构建形态 |
| --- | --- |
| Windows 10/11 x64 | Tauri NSIS 安装版、便携 exe、zip |
| Android 7.0+ | Capacitor APK |
| Linux x64 | Tauri .deb（Ubuntu / Debian） |
| Web | Vite 开发 / 静态构建 |

## 界面

| 桌面端 | 移动端 |
| --- | --- |
| ![桌面端首页](docs/screenshots/desktop-home.png) | ![移动端首页](docs/screenshots/mobile-home.png) |
| ![桌面端下载队列](docs/screenshots/desktop-downloads.png) | ![移动端仓库详情](docs/screenshots/mobile-detail.png) |

## 快速开始

环境要求：

- Node.js 22+、pnpm 11+
- Windows 桌面构建：Rust stable（MSVC 工具链）
- Android：JDK 21、Android SDK（Platform 35、Build-Tools 35.0.0）
- Linux 下开发 / 检查 Rust 后端：WebKitGTK 4.1 等 Tauri 系统依赖，见 CI 工作流

```bash
pnpm install

pnpm dev            # Web 开发，默认 http://127.0.0.1:5173
pnpm desktop:dev    # Tauri 桌面开发

pnpm typecheck
pnpm test
pnpm build
pnpm desktop:check  # Rust 检查，需先生成 dist
pnpm verify         # 一次跑完版本校验、类型检查和单测（--rust 追加构建与 Rust 检查）
```

GitHub 设备码 OAuth 需要复制 `.env.example` 为 `.env.local`，并设置 `VITE_GITHUB_CLIENT_ID`；未配置时可直接使用个人令牌。

## 构建与打包

### Windows

```bash
pnpm desktop:build
pnpm desktop:package
```

产物位于 `release/desktop/`：NSIS 安装版、便携 exe 和 zip。当前未配置代码签名证书；便携版与 zip 需要系统已安装 WebView2。

NSIS 安装器使用 [src-tauri/windows/installer.nsi](src-tauri/windows/installer.nsi) 模板。升级时直接覆盖旧版本，不运行旧版卸载器，避免删除 WebView2 中的收藏、订阅和本地设置。

### Android

```bash
pnpm android:build
```

产物：`release/android/GHRD-<version>-android-release.apk`。需要 `JAVA_HOME` 指向 JDK 21，并配置 `ANDROID_HOME` / `ANDROID_SDK_ROOT`。

发布签名可通过 `android/keystore.properties`，或 `ANDROID_KEYSTORE_PATH`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` 提供；GitHub Actions 使用 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` 四个 secrets。tag 构建缺少 release keystore 时会失败；本地构建和手动 `workflow_dispatch` 允许回退 debug 签名（仅用于测试）。

### 版本发布

版本号以 `package.json` 为准，tag 必须与 `package.json` 版本一致（例如 `v3.0.3`）。

```bash
# 先修改 package.json 的 version
pnpm release:prepare   # 同步版本文件并跑快速验证；也可以直接传版本号

# 提交版本改动后
pnpm version:tag
git push origin master vX.Y.Z   # 替换为实际 tag
```

tag 推送后，`Build & Release` 会构建 Windows 与 Android 并发布 GitHub Release；`CI` 在 push / PR 上执行类型检查、测试、构建、网站版本检查以及 Rust / Android 检查。也可以在 Actions 手动运行 `Build & Release`，仅生成构建 artifacts。

发布后可运行 `pnpm release:status vX.Y.Z --watch` 查看 Actions 与 Release 资产状态（输出为紧凑摘要，可设置 `GITHUB_TOKEN` 提高 API 限额）。

## 技术栈

React 19 + TypeScript + Vite 6 · Tauri 2（Rust）· Capacitor 7 · marked + DOMPurify · Vitest

更详细的模块说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 已知限制

- 未配置 GitHub 令牌时使用匿名 API（60 次/小时），可能触发限流。
- 公共镜像线路的可用性会随时间变化，可在设置中测速、增删改源或恢复默认。
- 在线线路源依赖 GitHub Pages / raw 或可用镜像的可达性；更新失败时继续使用当前线路与内置默认线路。
- Windows 安装包当前未签名，SmartScreen 可能提示未知发布者。
- 便携版与 zip 依赖系统已安装的 WebView2；NSIS 安装版会按需引导安装。
- 桌面端仅提供完整安装包更新，不支持增量更新。
- Android tag 发布需要完整的 release keystore secrets；本地或手动构建的 debug 签名仅用于测试。
- Gitee 公开仓库搜索使用 Gitee 搜索索引，无需令牌；令牌用于 Star 与开放 API 兜底（创建时勾选 `projects` 权限）。Gitee API 只提供关键词与用户维度，不支持按仓库名或 README 内容限定。Gitee 接口不暴露可读取的配额响应头，界面显示「未提供配额」。若公开索引不可用会回退开放 API，并保留 Gitee 网页搜索入口。
- 作者公开仓库依赖平台列表接口；Gitee 少数大型组织的列表接口会返回 500，应用会提示并提供 Gitee 网页查看入口，无法在应用内保证列出其全部仓库。

## 安全说明

- Tauri 2 使用系统 WebView，前端不暴露 Node.js 能力；IPC 仅提供白名单下载、文件与更新命令，生产包内置 CSP，应用只允许导航到自身页面，外部链接交给系统浏览器。
- 应用更新固定从本仓库 GitHub Release 获取资产并要求 SHA-256 digest；镜像地址必须包裹原始 GitHub 资产地址，校验通过后才允许安装。
- 桌面端 GitHub / Gitee 令牌通过系统凭据库按需读取，启动脚本不内嵌凭据；本地文件操作限制在应用下载目录或用户授权目录内，打开前校验真实路径。
- 下载校验优先使用 Release digest；缺少 digest 时直连仓库获取校验文件，不信任下载镜像返回的校验元数据。

## 维护镜像源

编辑 `website/mirrors.json` 后运行 `pnpm mirrors:sign`，再把 JSON 与 `website/mirrors.json.sig` 一起提交。签名私钥默认位于 `~/.dsh/ghrd-mirror-signing-key.pem`，可用 `GHRD_MIRROR_SIGNING_KEY` 指定其他 PEM 文件；私钥不要提交到仓库。App 只接受签名校验通过的线路源，因此修改 JSON 后忘记重新签名时，更新会被拒绝，验证测试也会失败。
- GitHub Actions 固定 Action 提交 SHA；tag 发布要求 Android 签名配置完整。

## 许可

本项目基于 [GPL-3.0-only](LICENSE) 许可发布，完整条款见 [LICENSE](LICENSE)。
第三方图标（Tabler Icons，MIT）与 NSIS 模板（Tauri，MIT OR Apache-2.0）的许可说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
