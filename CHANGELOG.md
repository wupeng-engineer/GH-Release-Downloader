# 更新日志

本文件记录 GH Release Downloader 的重要功能、修复与安全改动，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [未发布] - 2026-12-21

> 本节记录当前工作区、尚待提交的改动，重点为安全加固、Android 发布构建与依赖升级。

### 安全加固

- **Electron 桌面端**
  - 渲染进程启用 `sandbox`、`contextIsolation`，关闭 `nodeIntegration`、`webviewTag`、`allowRunningInsecureContent` 与 `navigateOnDragDrop`。
  - 生产环境注入 CSP（`default-src 'self'`，脚本仅允许同源，禁止 `object-src`，限制 `frame-src` / `connect-src`）；Vite 构建产物同样注入生产 CSP，开发模式使用独立开发 CSP。
  - 导航、重定向、新窗口与 `will-attach-webview` 做白名单拦截；外部链接仅允许 `http/https`，且禁止带用户名密码的 URL。
  - 限制下载地址为无凭据的 HTTPS 地址并拒绝本机/内网主机；重定向改为手动跟随并逐跳重新校验（最多 8 跳），防止下载跳转到内网或非法协议。
  - 下载目录与本地文件操作按已授权目录校验：新增 `approved-dirs.json` 持久化已选目录，阻止路径穿越、非法文件名、越界打开文件与越界定位文件；写入文件数据限制大小并校验来源。
  - 收紧文件打开、目录选择、系统通知、外部浏览器打开等 IPC 通道的能力边界。
- **凭据保护**
  - Electron 端使用 `safeStorage` 加密保存 GitHub / Gitee / WebDAV 凭据到独立凭据文件（`credentials.bin`，权限 `0600`）。
  - 兼容并自动迁移旧版 `localStorage` 中的 `ghrd.credentials` 与旧设置中的明文令牌；Electron 写入成功后清理明文副本。
  - Web 端仍使用浏览器本地存储保存凭据，并在界面文案中明确说明。
- **Android 与发布构建**
  - 关闭 `AndroidManifest.xml` 中的备份与明文流量：`allowBackup=false`、`fullBackupContent=false`、`usesCleartextTraffic=false`。
  - `capacitor.config.ts` 关闭混合内容加载：`allowMixedContent=false`。
  - Android 增加 release 签名配置：支持 `android/keystore.properties` 及环境变量 `ANDROID_KEYSTORE_PATH`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`；未配置 keystore 时本地/非标签手动构建回退 debug 签名，标签发布构建要求配置 release keystore secrets。
  - `.gitignore` 忽略 `android/keystore.properties`、`*.jks`、`*.keystore`。
  - Gradle wrapper 改用官方 `services.gradle.org` 的 Gradle 8.11.1-bin 分发地址并启用 SHA-256 校验；修正此前错误的 65 位校验和（正确值：`f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6`），网络超时提升到 60000ms。
  - `pnpm android:build` 由 `assembleDebug` 改为 `assembleRelease`，产物改为 `release/android/GHRD-<version>-android-release.apk`；GitHub Actions 产物匹配路径同步更新。
- **GitHub Actions**
  - CI 与 Build & Release 工作流中的 Actions 全部固定到 commit SHA（checkout、pnpm/action-setup、setup-node、setup-java、upload-artifact、download-artifact、action-gh-release）。
  - 收紧工作流权限：默认 `contents: read`，Windows / Android 构建 job 仅 `contents: read`，只有 publish job 授予 `contents: write`。
  - Android 构建下载 cmdline-tools 时增加 SHA-256 校验，校验并验证 Gradle wrapper 的官方分发地址与校验和。
  - 标签发布时强制检查 Android release keystore secrets 完整性，缺失时失败并给出明确错误。
- **API 与内容安全**
  - Gitee API 令牌由 URL 查询参数改为 `Authorization` 请求头发送，避免令牌进入日志/代理/历史记录；Gitee 下载地址限制到 `gitee.com`、`*.gitee.com`、`giteeusercontent.com`、`*.giteeusercontent.com` 的 HTTPS 资源。
  - GitHub 设备码 OAuth 默认权限由 `repo` 调整为 `public_repo`，需要访问私有仓库时由用户在令牌页自行添加 `repo` 权限；OAuth 请求增加 20 秒超时并支持外部 `AbortSignal`。
  - 镜像源前缀默认仅允许 HTTPS（本机回环地址例外），拒绝带用户名/密码的地址；设置页镜像编辑立即校验并提示错误。
  - HTTP 响应读取改为流式累计，达到大小上限立即取消流，避免一次性把超大文件读入内存。
  - Markdown 净化移除 `style` 属性、限制链接/图片协议（`http/https/mailto/#/相对路径` 以及安全的内联图片 `data:image/png|jpeg|gif|webp|avif;base64`）。
  - PDF 预览 iframe 增加 `sandbox=""` 与 `referrerPolicy="no-referrer"`；详情页外部链接在渲染前校验 `http/https` 协议，异常时回退到对应仓库主页。
- **依赖与供应链**
  - 升级 `electron` `^35.2.0` → `^45.8.2`，`vitest` `^3.1.3` → `^5.1.2`，更新 `pnpm-lock.yaml`。
  - `pnpm-workspace.yaml` 增加 `tar` `^8.0.2` 覆盖与 `ansi-regex@4.1.0` → `4.1.1`、`ansi-regex@5.0.0` → `5.0.1` 覆盖。
  - 使用官方 registry 执行 `pnpm audit`：0 critical、0 high、5 moderate（均来自 electron-builder 工具链的传递依赖）；本地镜像 audit endpoint 不支持查询。

### 文档与测试

- 更新 `README.md`：Electron 45 / Vitest 5、Android release 签名与产物说明、Android release keystore 回退规则、Actions Artifacts 说明、新增安全说明章节。
- 更新 `docs/ARCHITECTURE.md`：Android release 构建流程、keystore 要求与签名回退说明。
- 补充镜像前缀安全测试（`src/lib/mirror.test.ts`）。
- 验证结果：
  - `pnpm typecheck` 通过
  - `pnpm test`：21 个测试通过
  - `pnpm build` 通过（Vite 生产构建）
  - `node --check electron/main.cjs` 通过
  - Android release 构建在本地缓存 Gradle 8.11.1 下执行 `assembleRelease` 成功（未配置 keystore，回退 debug 签名）

### 其他修复与清理

- 发现页标题文案统一为“发现榜单”（`docs/design/ghrd/discover.html` 与 `src/screens/DiscoverScreen.tsx` 同步）。
- Electron 下载任务不再向主进程传递令牌参数（`src/downloads/engine.ts`），避免凭据出现在 IPC 调用参数中。

### 本次提交建议

建议提交全部源码、工作流与文档改动，并同时提交本文件。推荐提交信息：

```text
chore(security): harden downloads and release pipeline, add changelog

- harden Electron sandbox/CSP, IPC, navigation, download redirects and file paths
- migrate desktop credentials to safeStorage with legacy migration
- secure Gitee/GitHub OAuth, mirrors, markdown/PDF preview and HTTP size limits
- adopt Android release signing and harden CI permissions/action checksums
- upgrade Electron 45 / Vitest 5 and update docs, tests and CHANGELOG
```

本次涉及的待提交文件（供 `git add` 参考）：

```text
.github/workflows/ci.yml
.github/workflows/release.yml
.gitignore
README.md
CHANGELOG.md
android/app/build.gradle
android/app/src/main/AndroidManifest.xml
android/gradle/wrapper/gradle-wrapper.properties
capacitor.config.ts
docs/ARCHITECTURE.md
docs/design/ghrd/discover.html
electron/main.cjs
electron/preload.cjs
package.json
pnpm-lock.yaml
pnpm-workspace.yaml
scripts/build-android.mjs
src/api/gitee.ts
src/api/http.ts
src/downloads/engine.ts
src/lib/markdown.ts
src/lib/mirror.test.ts
src/lib/mirror.ts
src/lib/oauth.ts
src/platform/bridge.ts
src/screens/DetailScreen.tsx
src/screens/DiscoverScreen.tsx
src/state/settings.ts
src/ui/BrowserAuth.tsx
src/ui/CodeBrowser.tsx
src/ui/MirrorEditor.tsx
vite.config.ts
```

## [2.4.4] - 2026-12-20

### 新增

- 完成手机、折叠屏与桌面端统一的多端界面（设计稿整理在 `docs/design/ghrd`），覆盖仓库搜索、发现榜单、仓库详情、下载、设置、日志、收藏与订阅。
- 仓库详情新增“代码”标签页与独立代码浏览器：
  - 文件树支持目录展开、文件筛选、刷新与当前分支展示；
  - 支持 Markdown（表格/代码块）、CSV/TSV 表格、纯文本与代码高亮、图片、PDF、音频、视频预览，其余二进制文件提供下载或浏览器打开；
  - 桌面端支持独立代码浏览页面。
- 镜像源扩展至 9 条（含 `ghfast.cc`、`ghfast.top`、`gh-proxy.com` 等），移动端与桌面端均支持镜像源增删改查、测速、自动选路、手动换源与恢复默认。
- 下载任务增强：取消后的任务支持重新下载、换源、删除；支持已完成/失败任务清理与定位。
- 移动端发现页新增分类榜单 Tab 与“加载更多”，桌面端发现榜单支持分 tab 展示、独立计分页与错误重试。
- 收藏与订阅改为独立路由页面；桌面端列表 + 右侧详情、移动端单页详情；订阅跟踪最新 Release 与资产元数据，支持检查更新、忽略版本、移除订阅。
- GitHub Actions 建立 CI 与 Build & Release 工作流，支持 Windows 便携版与 Android APK 构建及标签发布。

### 修复

- 修复桌面端首页/发现点击仓库列表后右侧仍提示“还没有选中仓库”的问题：加载中、加载失败与未选中状态现在分别展示，并支持错误重试。
- 修复取消下载后任务缺少后续操作入口、以及筛选状态不同步的问题。
- 修复 README 多语言切换缓存、加载状态与更新日志显示问题。
- 修复设置页复选框、历史版本展开按钮、订阅跟踪版本、自定义下拉选择等交互问题。
- 修复 GitHub Actions 中 Android SDK 初始化失败与构建产物路径问题。

### 变更

- 仓库整理：设计稿迁移到 `docs/design/ghrd`，新增 `README.md`、`docs/ARCHITECTURE.md`、`.editorconfig`、`.gitattributes` 与 GitHub Workflows。
- 文案统一：取件台 → 下载器，查单 → 搜索，并更新搜索范围与发现页标题。

### 已知限制

- GitHub 未配置 Token 时使用匿名 API，可能触发每小时 60 次的速率限制。
- Desktop 构建产物当前未进行代码签名；正式分发前需配置签名。
- Android 未配置 release keystore 时会回退 debug 签名，仅适合测试。
- 公共镜像线路可用性会随时间变化，可在设置页重新测速或增删改源。
