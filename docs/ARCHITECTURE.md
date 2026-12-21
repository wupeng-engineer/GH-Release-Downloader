# 架构说明

## 总体结构

同一套 React 应用同时运行在三种环境中：

- **Web / 开发预览**：Vite 直接提供页面，下载与文件保存走浏览器 `fetch` + Blob 下载。
- **桌面端（Electron）**：`electron/main.cjs` 创建窗口并加载 `dist/index.html`（开发时加载 Vite dev server）；下载、目录选择、系统通知、文件打开等通过 `electron/preload.cjs` 暴露的 `window.ghrd` 完成。
- **移动端（Android / Capacitor）**：`pnpm build` 后由 `cap sync android` 把 `dist/` 复制到 Android 工程 assets，使用 Capacitor 插件处理文件系统、分享与 HTTP。

`src/platform/bridge.ts` 对运行环境做探测与适配，业务层只消费统一的桥接接口。

## 目录职责

| 路径 | 说明 |
| --- | --- |
| `src/api/` | GitHub / Gitee REST API 封装、统一 HTTP 请求与错误处理 |
| `src/downloads/engine.ts` | 下载任务引擎：分片/断点、取消/暂停、镜像路由、进度事件 |
| `src/lib/` | 类型定义、仓库/链接解析、镜像线路、SHA-256 校验、Markdown、代码/文件预览、OAuth、本地存储、格式化 |
| `src/platform/` | Web / Electron / Capacitor 平台桥 |
| `src/state/` | `store.ts`（全局状态、路由、任务、收藏/订阅、日志）与 `settings.ts`（设置持久化） |
| `src/screens/` | 手机端页面、折叠屏双栏 `FoldScreen`、桌面端三栏页面 |
| `src/ui/` | Shell、导航、RepoRow、代码浏览器 `CodeBrowser`、镜像编辑器/选择器、内嵌仓库详情等 |
| `src/styles/` | `tokens.css` 设计令牌、`app.css` 移动/通用样式、`desktop.css` 桌面样式 |
| `electron/` | 主进程、preload、IPC（窗口控制、下载、外部链接、OAuth、通知） |
| `android/` | Capacitor Android 工程（构建产物与 sync 资源已忽略） |
| `docs/design/ghrd/` | 多端高保真 HTML 设计稿 |
| `scripts/` | Electron 启动、图标生成、Android 打包脚本 |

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
- 下载任务在内存中维护，任务状态通过引擎事件回调写入 store；取消的任务保留记录，可重新下载 / 换源 / 删除。
- 仓库代码浏览状态位于 `detail`：`tree`、`treeLoading`、`treeError`、`codePath`、`codeFile`、`codeLoading`、`codeError`，通过 `store.loadTree()` 与 `store.openFile()` 按需加载。

## 镜像与下载

- `src/lib/mirror.ts` 定义 `DEFAULT_MIRRORS`（9 条线路，含 ghfast.cc / ghfast.top / gh-proxy.com 等）与 `MirrorRoute`、URL 重写、测速工具。
- `Settings.mirrors` 持久化用户镜像列表；设置页支持新增、编辑、删除、恢复默认与连通性测速。
- `src/downloads/engine.ts` 根据设置中的固定线路（或自动选路）决定路由顺序；任务记录镜像 ID / 域名 / 延迟，支持取消后换源重下。
- 校验：优先使用 Release asset 的 `digest`，其次同版本校验文件；使用 Web Crypto 计算 SHA-256。

## 代码浏览器

- `src/api/index.ts` 暴露 `fetchTree`、`fetchFileContent`；GitHub 使用 Git Tree / Contents API，Gitee 使用 Contents API 并处理 base64 解码。
- `src/lib/filePreview.ts` 按扩展名 / MIME 分类：`markdown`、`csv`、`text`、`image`、`pdf`、`audio`、`video`、`binary`。
- `src/ui/CodeBrowser.tsx` 负责文件树、搜索筛选、目录展开、文件预览与操作栏；桌面独立页 `DesktopCodeScreen` 与首页右侧详情共用该组件。
- 安全：Markdown 使用 `marked` + `DOMPurify` 净化；文件内容以文本 / Blob URL 方式展示，不执行仓库脚本。

## 测试与质量

- `pnpm typecheck`：`tsc -b`
- `pnpm test`：Vitest（`src/lib/*.test.ts`，覆盖格式化、解析、校验、镜像）
- `pnpm build`：类型检查 + Vite 生产构建，产物位于 `dist/`
- GitHub Actions：`ci.yml` 在 push/PR 上运行类型检查、测试、构建；`release.yml` 在标签 `v*` 或手动触发时构建 Windows 桌面端与 Android APK，并上传/发布产物。

## 发布流水线

发布标签 `v*` 时：

1. `windows` job：`pnpm install --frozen-lockfile` → `pnpm test` → `pnpm desktop:build`，产物 `release/desktop/GHRD-*-windows-x64.exe/.zip`。
2. `android` job：安装 JDK 21 与 Android SDK 35 → `pnpm install --frozen-lockfile` → `pnpm android:build`，产物 `release/android/GHRD-*-android-release.apk`；配置了 Android release keystore secrets 时使用正式签名，未配置时告警并回退 debug 签名。
3. `publish` job：下载两个 artifact，更新 / 创建对应 GitHub Release。

Android 优先使用 `android/keystore.properties` 或环境变量/CI secrets 中的 release keystore 签名，未配置时回退 debug 签名并输出告警。Desktop 当前未签名。
