# 架构说明

## 总体结构

同一套 React 应用同时运行在三种环境中：

- **Web / 开发预览**：Vite 直接提供页面，下载与文件保存走浏览器 `fetch` + Blob 下载。
- **桌面端（Tauri 2 / Rust）**：`src-tauri/src/lib.rs` 创建无边框窗口并加载 `dist/index.html`（开发时加载 `http://127.0.0.1:5173`）；下载、目录选择、系统通知、文件打开、OAuth、更新等由 Rust 命令实现，`src/platform/bridge.ts` 通过 `@tauri-apps/api` 的 `invoke` / `listen` 调用，并把桥接对象挂到 `window.ghrd` 供桌面标题栏等现有代码使用。
- **移动端（Android / Capacitor）**：`pnpm build` 后由 `cap sync android` 把 `dist/` 复制到 Android 工程 assets，使用 Capacitor 插件处理文件系统、分享与 HTTP。

`src/platform/bridge.ts` 对运行环境做探测与适配，业务层只消费统一的桥接接口。

## 目录职责

| 路径 | 说明 |
| --- | --- |
| `src/api/` | GitHub / Gitee REST API 封装、统一 HTTP 请求与错误处理 |
| `src/downloads/engine.ts` | 下载任务引擎：分片/断点、取消/暂停、镜像路由、进度事件 |
| `src/lib/` | 类型定义、仓库/链接解析、镜像线路、SHA-256 校验、Markdown、代码/文件预览、OAuth、本地存储、格式化 |
| `src/platform/` | Web / Tauri / Capacitor 平台桥 |
| `src/state/` | `store.ts`（全局状态、路由、任务、收藏/订阅、日志）与 `settings.ts`（设置持久化） |
| `src/screens/` | 手机端页面、折叠屏双栏 `FoldScreen`、桌面端三栏页面 |
| `src/ui/` | Shell、导航、RepoRow、代码浏览器 `CodeBrowser`、镜像编辑器/选择器、内嵌仓库详情等 |
| `src/styles/` | `tokens.css` 设计令牌、`app.css` 移动/通用样式、`desktop.css` 桌面样式 |
| `src-tauri/` | Tauri（Rust）桌面后端：窗口、下载、更新、密钥、日志、OAuth、文件与对话框、窗口控制；`tauri.conf.json`、`capabilities/` 与图标 |
| `android/` | Capacitor Android 工程（构建产物与 sync 资源已忽略） |
| `docs/design/ghrd/` | 多端高保真 HTML 设计稿 |
| `scripts/` | 图标生成、Android 打包、桌面产物整理脚本 |

## 路由

hash 路由集中在 `src/state/store.ts` 的 `parseLocation()`：

- `#/home`：搜索台（含 `repo` / `tab` 参数，桌面端右侧显示详情）
- `#/discover`：发现榜单
- `#/repo/:host/:owner/:name`：仓库详情（移动/折叠屏）
- `#/code/:host/:owner/:name`：桌面端独立代码浏览页
- `#/favorites`、`#/subscriptions`：收藏 / 订阅独立页面
- `#/downloads`：下载任务（移动端为任务卡片，桌面端为队列 + 详情）
- `#/settings`、`#/settings/download`：设置与下载/镜像设置
- `#/logs`：日志与诊断

`params` 中的 `repo`、`tab`、`path` 等用于刷新后保持状态。`DetailTab` 为 `info | code | releases`，旧的 `readme` 参数会映射到 `code`。

## 状态与持久化

- `store.ts` 为单例 store，通过 `useSyncExternalStore` 驱动 React 更新；状态更新使用浅拷贝 `mutate()` 保证快照变化。
- 设置、收藏、订阅、最近查询、下载历史与日志通过 `src/lib/storage.ts` 保存在本地（`localStorage`）；设置页分为多个分组，变更即时保存。
- Tauri 启动时由 Rust 通过初始化脚本注入 `window.__GHRD_BOOT__`（仅版本号、更新模式、运行平台，不含密钥）；首屏渲染前 `store.hydrateDesktopCredentials()` 通过 `secrets_get` 从系统凭据库按需读取令牌。`writeSecrets` 在 Tauri 下是异步的，本地副本会在写入成功后移除，失败时保留作为回退。
- 下载任务在内存中维护，任务状态通过引擎事件回调写入 store；取消的任务保留记录，可重新下载 / 换源 / 删除。
- 仓库代码浏览状态位于 `detail`：`tree`、`treeLoading`、`treeError`、`codePath`、`codeFile`、`codeLoading`、`codeError`，通过 `store.loadTree()` 与 `store.openFile()` 按需加载。
- Release 读取由 `src/lib/releases.ts` 的 `resolveVisibleReleases` 统一过滤草稿与预发布：仓库没有正式版时回退展示预发布版本并标记 `prereleaseFallback`；GitHub / Gitee 的 Release 接口均按页读取，后续页失败时保留已加载结果。

## 镜像与下载

- `src/lib/mirror.ts` 定义 `DEFAULT_MIRRORS`（6 条代理线路 + 直连回退，含 gh-proxy.gdpicp.top / gh.monlor.com / sina.dev 等）与 `MirrorRoute`、URL 重写、测速工具；已移除解析失效的 gh-proxy.org / ghfast.top / ghfast.cc / ghproxy.cn / gh.llkk.cc / mirror.ghproxy.com，旧版本保存的内置线路池会按 `MIRROR_DEFAULTS_REVISION` 在启动时自动迁移一次（保留自定义线路）。
- `Settings.mirrors` 持久化用户镜像列表；设置页支持新增、编辑、删除、恢复默认与连通性测速。`src/lib/mirrorSource.ts` 从 GitHub Pages / raw / 镜像回退读取带 ECDSA 签名的 `website/mirrors.json`，内置线路按订阅更新，用户自定义线路和直连保留。
- `src/downloads/engine.ts` 根据设置中的固定线路（或自动选路）决定路由顺序；任务记录镜像 ID / 域名 / 延迟，支持取消后换源重下。
- 校验：优先使用 Release asset 的 `digest`，其次同版本校验文件；使用 Web Crypto 计算 SHA-256。
- 桌面端下载由 Rust 命令 `download_start` 在后台流式写入 `.part` 文件（Range 续传、校验重定向、暂停/取消），通过 `download:event` 推送进度、完成、错误等事件；Web / Android 继续使用前端 fetch 分片引擎。
- 密钥：桌面端使用系统凭据库（`keyring`），Linux 通过 Secret Service（D-Bus）持久化并用会话密钥环缓存；Secret Service 不可用时回退本地存储。令牌不写入日志，Web 端使用 localStorage。桌面端更新只提供完整安装包模式（启动快照里的 `updateMode` 固定为 `full`），下载完成后通过系统打开安装包。
- 应用内更新复用镜像池：`src/lib/update.ts` 解析 GitHub Release 资产的 `digest` 并按当前线路顺序生成候选 URL。桌面端 `update_download` 在 Rust 侧重新读取官方最新 Release API，以官方资产的大小与 SHA-256 为准；镜像地址只能包裹官方 URL，下载完成后、安装前都会校验。Android 原生更新下载器同样依次尝试来源并校验 SHA-256，失败或不一致自动切换。

## 代码浏览器

- `src/api/index.ts` 暴露 `fetchTree`、`fetchFileContent`；GitHub 使用 Git Tree / Contents API，Gitee 使用 Contents API 并处理 base64 解码。
- `src/lib/filePreview.ts` 按扩展名 / MIME 分类：`markdown`、`csv`、`text`、`image`、`pdf`、`audio`、`video`、`binary`。
- `src/ui/CodeBrowser.tsx` 负责文件树、搜索筛选、目录展开、文件预览与操作栏；桌面独立页 `DesktopCodeScreen` 与首页右侧详情共用该组件。
- 安全：Markdown 使用 `marked` + `DOMPurify` 净化；文件内容以文本 / Blob URL 方式展示，不执行仓库脚本。

## 测试与质量

- `pnpm typecheck`：`tsc -b`
- `pnpm test`：Vitest（`src/lib/*.test.ts`，覆盖格式化、解析、校验、镜像）
- `pnpm build`：类型检查 + Vite 生产构建，产物位于 `dist/`
- `pnpm desktop:check`：`cargo check --locked`（需先 `pnpm build` 生成 `dist/`）
- `cargo test --manifest-path src-tauri/Cargo.toml --lib`：Rust 单元测试（URL 白名单、路径安全、更新文件名等）
- GitHub Actions：`ci.yml` 在 push/PR 上运行类型检查、测试、构建、网站版本检查，Linux 上的 Rust `cargo check` / 单元测试、Android APK 构建、Linux x64 `.deb` 构建，以及 Windows 上的 Rust `cargo check` 与 Windows 安装包构建；`release.yml` 在标签 `v*` 或手动触发时构建 Windows 桌面端、Android APK 与 Linux x64 `.deb`，并上传/发布产物。

## 发布流水线

发布标签 `v*` 时：

1. `windows` job：安装 Rust stable 与依赖缓存 → `pnpm install --frozen-lockfile` → `pnpm test` → `pnpm desktop:build` → `pnpm desktop:package`，产物 `release/desktop/GHRD-*-windows-x64-setup.exe`、`-portable.exe`、`.zip`。
2. `android` job：安装 JDK 21 与 Android SDK 35 → `pnpm install --frozen-lockfile` → `pnpm android:build`，产物 `release/android/GHRD-*-android-release.apk`；tag 发布要求 Android release keystore secrets 完整，缺失时构建失败。
3. `linux` job：安装 Tauri Linux 依赖 → `pnpm desktop:build` → `pnpm desktop:package:linux`，产物 `release/linux/GHRD-*-linux-x64.deb`。
4. `release` job：下载三个平台的 artifact，更新 / 创建对应 GitHub Release。

Android 优先使用 `android/keystore.properties` 或环境变量/CI secrets 中的 release keystore 签名；本地非 tag 构建未配置时仍会回退 debug 签名并输出告警，tag 发布则强制要求正式签名。Desktop 当前未签名。Tauri 构建需要 Rust stable（Windows 目标使用 MSVC 工具链），NSIS 安装包由 Tauri bundler 生成，便携版与 ZIP 使用同一 Tauri 可执行文件。
