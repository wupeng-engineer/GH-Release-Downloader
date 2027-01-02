# GH Release Downloader

[![CI](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/ci.yml/badge.svg)](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/ci.yml)
[![Build & Release](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/release.yml/badge.svg)](https://github.com/wupeng-engineer/GH-Release-Downloader/actions/workflows/release.yml)

简体中文 | [English](README.en.md)

一个统一的 GitHub / Gitee Release 查询与下载工具：同一套界面运行在 Windows、Linux（Tauri）、Android（Capacitor）和 Web 上，支持多线下载、断点续传、SHA-256 校验和仓库文件预览。

> GPL-3.0-only · 当前版本 v3.4.3 · [更新日志](CHANGELOG.md) · [下载最新版](https://github.com/wupeng-engineer/GH-Release-Downloader/releases)

## 功能

- **仓库与 Release**：GitHub / Gitee 仓库与链接搜索（Gitee 支持关键词和用户维度）；Release 分页、平台筛选、资产多选；仅有预发布版本时自动回退展示；详情页可点击作者名查看其全部公开仓库（分页加载，无需令牌）；可 Star / 取消 Star 到仓库平台账号（需令牌）；仓库说明最多 5 行，点击查看完整弹窗。
- **发现与缓存**：发现页支持 GitHub / Gitee 切换，GitHub 动态榜单与 Gitee 实时汇总榜单；搜索和发现页切换页面后保留当前内容。Gitee 公开仓库搜索无需令牌，按用户维度也可匿名浏览；Gitee 榜单支持继续加载。
- **代码与文件预览**：分支文件树；Markdown、表格、代码、图片、PDF、音视频等文件预览；Markdown 中的仓库内文件链接直接打开，外部链接先确认再用浏览器打开。
- **下载**：队列、并发分段、断点续传、暂停 / 继续 / 取消 / 重试（失败重试保留进度；换源仅在可信校验下续传）；删除任务会清理临时文件与已保存文件；SHA-256 校验优先读取 Release digest；内置镜像池测速、自动选路与手动换源。
- **镜像源订阅**：内置线路由仓库中的 `website/mirrors.json` 在线订阅；JSON 附带 ECDSA 签名校验，且只收录通过发布文件内容、HTTP Range 与浏览器 CORS 复测的节点。部分节点由 [MirrorHub](https://mihsian77.github.io/MirrorHub/) 提供。可在设置中修改线路源地址、手动更新或开启启动自动更新；更新只替换内置线路，保留用户自定义线路与直连回退。
- **订阅与设置**：收藏与订阅更新检查、忽略版本；订阅列表优先读取项目主页的应用图标（找不到时回退所有者头像），可直接下载自动匹配当前设备平台（Android / Windows / Linux / macOS）的最新版和历史版本，详情内可查看版本日志并手动挑选历史版本资产；浅色 / 深色主题、响应式布局；本地 JSON 备份支持导出和导入，导入时合并收藏与订阅并与本地数据去重；关于页可查看内置更新日志。
- **应用内更新**：Windows / Linux / Android 更新包必须带 SHA-256 digest，校验通过后才允许安装；Web 跳转 Releases。
- **日志**：日志缓冲、级别筛选与导出。

## 支持平台

| 平台 | 分发形态 |
| --- | --- |
| Windows 10/11 x64 | Tauri NSIS 安装版、便携 exe、zip |
| Linux x64 | Tauri `.deb`（Ubuntu / Debian） |
| Android 7.0+ | Capacitor APK |
| Web | Vite 静态构建或官网直接使用 |

## 下载与安装

从 [GitHub Releases](https://github.com/wupeng-engineer/GH-Release-Downloader/releases) 选择当前版本：

- Windows：`GHRD-<version>-windows-x64-setup.exe`、`-portable.exe` 或 `.zip`。安装包当前未签名；便携版与 ZIP 需要系统已安装 WebView2。
- Linux：`GHRD-<version>-linux-x64.deb`，适用于 Ubuntu / Debian x64。通过系统包管理器或双击安装。
- Android：`GHRD-<version>-android-release.apk`，安装时需允许「安装未知应用」。
- Web：无需安装，直接使用官网，或从源码构建（见 [构建与开发](BUILDING.md)）。

## 界面

| 桌面端 | 移动端 |
| --- | --- |
| ![桌面端首页](docs/screenshots/desktop-home.png) | ![移动端首页](docs/screenshots/mobile-home.png) |
| ![桌面端下载队列](docs/screenshots/desktop-downloads.png) | ![移动端仓库详情](docs/screenshots/mobile-detail.png) |

## 安全与隐私

- Tauri 2 使用系统 WebView，前端不暴露 Node.js 能力；IPC 仅提供白名单下载、文件与更新命令，生产包内置 CSP，应用只允许导航到自身页面，外部链接交给系统浏览器。
- 桌面端更新由 Rust 从本仓库官方最新 Release API 读取资产地址、大小与 SHA-256 摘要；渲染层传入的 URL 只是选择项，摘要不以渲染层为准。镜像地址必须包裹原始 GitHub 资产地址，下载后与安装前都会校验摘要。
- 桌面端 GitHub / Gitee 令牌通过系统凭据库按需读取，启动脚本不内嵌凭据；Linux 使用 Secret Service 持久化，系统不可用时回退本地存储。本地文件操作限制在应用下载目录或用户授权目录内，打开前校验真实路径。
- 下载校验优先使用 Release digest；缺少 digest 时直连仓库获取校验文件，不信任下载镜像返回的校验元数据。

## 已知限制

- 未配置 GitHub 令牌时使用匿名 API（60 次/小时），可能触发限流。
- 公共镜像线路的可用性会随时间变化，可在设置中测速、增删改源或恢复默认。
- 在线线路源依赖 GitHub Pages / raw 或可用镜像的可达性；更新失败时继续使用当前线路与内置默认线路。
- Windows 安装包当前未签名，SmartScreen 可能提示未知发布者。
- 便携版与 zip 依赖系统已安装的 WebView2；NSIS 安装版会按需引导安装。
- 桌面端仅提供完整安装包更新，不支持增量更新。
- Linux 桌面凭据通过 Secret Service（D-Bus）持久化；系统未提供 Secret Service 时回退到本地存储并保留令牌。
- Gitee 的仓库详情、仓库列表、Star 与权限验证优先使用 `Authorization` 头，旧接口无法接受时回退 `access_token` 查询参数；Gitee 搜索接口按官方要求仍使用查询参数。若经过会记录 URL 的代理或网关，搜索或回退请求中的令牌可能暴露，建议仅在可信网络中使用。
- Gitee 公开仓库搜索使用 Gitee 搜索索引，无需令牌；令牌用于 Star 与开放 API 兜底（创建时勾选 `projects` 权限）。Gitee API 只提供关键词与用户维度，不支持按仓库名或 README 内容限定。Gitee 接口不暴露可读取的配额响应头，界面显示「未提供配额」。若公开索引不可用会回退开放 API，并保留 Gitee 网页搜索入口。
- 作者公开仓库依赖平台列表接口；Gitee 少数大型组织的列表接口会返回 500，应用会提示并提供 Gitee 网页查看入口，无法在应用内保证列出其全部仓库。
- 桌面下载/更新默认不使用系统代理，以保证本地 DNS 固定校验有效；如需系统代理，可设置环境变量 `GHRD_USE_SYSTEM_PROXY=1`，此时代理端解析地址的风险由所用代理承担。

## 更多文档

- [构建与开发](BUILDING.md) · [Build & Development (English)](BUILDING.en.md)
- [English README](README.en.md)
- [架构说明](docs/ARCHITECTURE.md)
- [更新日志](CHANGELOG.md)
- [软件官网](https://wupeng-engineer.github.io/GH-Release-Downloader/)

## 许可

本项目基于 [GPL-3.0-only](LICENSE) 许可发布，完整条款见 [LICENSE](LICENSE)。
第三方图标（Tabler Icons）、MirrorHub 镜像元数据、npm 依赖与 Tauri NSIS 模板的许可说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；Rust 依赖清单与许可文本见 [RUST_THIRD_PARTY_NOTICES.md](RUST_THIRD_PARTY_NOTICES.md)。
