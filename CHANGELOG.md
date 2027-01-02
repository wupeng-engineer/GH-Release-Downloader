# 更新日志

本文件记录 GH Release Downloader 的重要功能、修复与安全改动，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [3.4.3] - 2027-01-02

### 变更

- 订阅卡片将下载最新版、下载历史版本、忽略此版本和移除订阅全部改为图标按钮，与左侧「已追踪版本号」放在同一行并两端对齐；移除仍保留连续点击两次确认。

## [3.4.2] - 2027-01-02

### 变更

- 订阅卡片将「下载历史版本」和「移除」合并到同一行，并改为图标按钮；移除仍保留连续点击两次确认。

## [3.4.1] - 2027-01-02

### 修复

- 修复 Android 删除已完成任务时，本地文件已被系统或清理工具移除、MediaStore 条目失效而导致清理失败的问题；已完成任务现在可以正常删除。
- Android 媒体项删除改为按条删除，部分系统拒绝单条 URI 时回退 Downloads 集合；内容 URI 清单失败时再尝试任务记录的文件路径，减少任务记录残留。

## [3.4.0] - 2027-01-02

### 新增

- 订阅列表优先显示项目主页的应用图标，找不到时回退到所有者头像；旧订阅会在检查更新或打开详情时补齐头像与主页信息。
- 订阅卡片可直接下载自动匹配当前平台的最新版和历史版本；Android、Windows、Linux、macOS 只选择对应平台资产，缺少该平台资产时再进入详情手动选择。
- 订阅与仓库详情显示 Release 版本日志；订阅详情新增历史版本选择，并可从订阅列表直接定位到指定版本。

### 修复

- 从订阅历史打开旧版本时，不再把旧版本误记为最新版本，也不会用旧版本的资产信息覆盖订阅元数据。

## [3.3.0] - 2027-01-02

### 新增

- Linux x64 桌面端正式发布：Tauri `.deb`（Ubuntu / Debian），支持多线下载、断点续传、应用内更新与 SHA-256 校验。
- Android 下载完成通知接入原生通知通道，并请求 Android 13+ 通知权限。

### 安全

- 桌面端更新改由 Rust 从官方最新 Release API 读取资产地址、大小与 SHA-256，渲染层不再提供可信摘要；下载后与安装前都会复核。
- Tauri 配置生产/开发 CSP；桌面更新加入单飞锁、空闲超时、大小限制，并避免先删除再 rename 目标文件。
- SHA-256 校验文件解析拒绝 SHA-512 截断与签名文件；安装包打包按当前版本精确选择产物并复核 deb 控制信息。
- 下载与更新地址增加保留网段判断（基准测试、文档、6to4、NAT64、Teredo 等）。
- 桌面下载/更新默认绕过系统代理以保持 DNS 固定校验有效；可通过 `GHRD_USE_SYSTEM_PROXY=1` 显式启用系统代理。
- Android 打开文件时校验 MediaStore 路径必须位于应用下载目录。
- Android 发布签名密钥改为在依赖安装与测试之后才解码，缩小密钥暴露步骤。
- Gitee 常用接口改为优先使用 `Authorization` 头，旧接口拒绝时才回退 `access_token` 查询参数；搜索接口按官方要求保留查询参数。

### 修复

- 下载续传保存并校验 ETag / Last-Modified / 总长度，拒绝变化后的续传拼接；补充 `Content-Range` 终点、最终长度与压缩编码校验。
- 修复探测阶段暂停无效、原生 checksum 请求无法取消、删除超时仍移除任务记录、订阅检查覆盖并发增删、选“自动选路”不清除固定线路。
- 移动端仅 Wi‑Fi 下载在恢复网络后自动继续；桌面端不再展示无效的仅 Wi‑Fi 开关。
- 确认框、镜像选择器、镜像编辑器、WebDAV 面板、更新日志和仓库说明弹窗支持 Escape 与 Android 返回键关闭。
- Linux 桌面凭据通过 Secret Service 持久化，安装包声明 `libdbus-1-3` 运行时依赖；CI 的 tag 构建校验 CHANGELOG 当前版本。
- 更新 Linux 支持状态、发布流水线、默认镜像与官网过期说明；移除软件官网链接的未知查询参数。
- 更新官网与 README 的桌面端、移动端截图至 v3.3.0 当前界面。
- 官网新增 Linux 平台下载入口、平台卡片与安装指南。
- README 调整为产品介绍；构建、发布与 CI 文档迁移到 `BUILDING.md`，补充英文 [README.en.md](README.en.md) 与 [BUILDING.en.md](BUILDING.en.md)。
- 补齐 npm 与 Rust 运行依赖的完整许可文本（`RUST_THIRD_PARTY_NOTICES.md`）、MirrorHub 署名与 Tauri 运行时说明。

## [3.2.0] - 2027-01-02

### 新增

- 关于页新增原作者信息：`wupeng-engineer`、QQ 群 `1135046645`、软件官网与 GitHub 仓库。
- QQ 群支持直接唤起 QQ 群名片并申请加群；未安装 QQ 时自动复制群号并提示搜索加入。
- 软件官网在外部浏览器打开；GitHub 仓库在软件内定位到仓库详情。

## [3.1.1] - 2027-01-01

### 新增

- 镜像池加入 `sina.dev` 与 `cdn.crashmc.com` 两条通过发布文件内容、HTTP Range 与浏览器 CORS 复测的线路。

### 变更

- 默认与在线镜像池统一为 6 条复测通过的线路，移除当前间歇或失效的 `gh-proxy.org`、`gh-proxy.com`、`cors.isteed.cc`、`gh.ddlc.top`；GitHub 直连回退始终保留。
- 提升默认镜像池修订号，已有安装会刷新内置线路，同时保留用户自定义线路。
- 修正 MirrorHub 归属链接为当前地址。

## [3.1.0] - 2027-01-01

### 新增

- 下载失败重试保留已下载进度；换源时仅在来源相同或具备可信摘要时续传，否则从头下载。桌面原生下载遵循同一规则。
- 删除任务会清理该任务的分片与已保存文件：Windows / Android 支持原生删除，浏览器端保留说明；任务没有已保存路径时只清理临时文件。
- 新增在线镜像源订阅：支持修改线路源地址、手动更新与启动自动更新；远端只替换内置线路，保留用户自定义线路与直连回退。
- 同一资产已存在未删除任务时不再重复创建，避免多个任务共用最终文件或临时分片。

### 修复

- 修复 Range 探测与校验请求无法取消、删除任务可能长时间等待的问题；增加请求超时和删除等待上限。
- 修复重复任务共用 `.part`，以及删除未完成任务时误删其他任务已完成文件的问题。
- 修复删除 `verify-pending` 任务时校验仍在继续、可能重新写回文件的问题。
- 修复切换线路源期间旧请求结果覆盖新配置，并刷新更新时间导致自动更新被跳过的问题。
- 修复无摘要文件仍显示「SHA-256 校验通过」，以及关闭自动校验后仍读取校验源或计算摘要的问题。
- 修复 Android 删除 `content://` 媒体项范围过宽、删除结果查询异常被当作成功的问题。
- 修复校验失败任务重试时丢失旧文件句柄，导致 Android 下载目录残留文件的问题。
- 修复 Windows CI 未运行 Rust 测试与打包、旧 Windows ZIP 与 Android APK 清理规则不完整的问题。
- 修复原生下载 DNS 校验与连接解析不一致带来的 DNS rebinding 风险。

### 安全

- `website/mirrors.json` 增加 ECDSA P-256 分离签名（`mirrors.json.sig`），App 本地验签；拒绝未签名或被篡改的列表，并限制远程线路数量、仅允许 HTTPS 且排除本机地址。
- Android 删除仅接受单条媒体 ID，并校验 `RELATIVE_PATH` 位于下载器的下载目录。
- 桌面下载将 DNS 解析固定到校验通过的地址。

## [3.0.15] - 2026-12-31

### 新增

- 仓库 Markdown 文档中的仓库内文件链接现在直接在应用内打开；外部链接会先弹出确认框，确认后再交给浏览器。
- 关于页新增应用内更新日志查看，更新日志随构建内置，离线也能查看。

### 变更

- `pnpm version:tag` 现在要求 `CHANGELOG.md` 已包含当前版本条目，确保最新修改随发布提交进入 tag。

## [3.0.14] - 2026-12-31

### 新增

- 仓库详情页的作者名可点击查看其全部公开仓库；GitHub / Gitee 均按页加载，公开列表无需令牌，并支持使用令牌提高配额。
- 移动端新增作者公开仓库页；桌面端在左侧列出作者仓库，右侧保留当前仓库详情。
- 支持 Android 返回、详情返回作者页和作者页返回原仓库；Gitee 组织结构接口异常（例如部分大型组织的仓库列表返回 500）时提供明确提示与 Gitee 网页查看入口。

## [3.0.13] - 2026-12-30

### 修复

- Gitee 关键词搜索改用 Gitee 网页搜索背后的公开索引；无需令牌即可获取仓库列表，支持分页，单次搜索最多约 200 条。
- 公开索引不可用时回退开放 API；搜索日志会标明检索来源，空结果提示不再误报为权限问题。

### 变更

- Gitee 搜索不再要求配置令牌；令牌继续用于 Star 与开放 API 兜底，界面与文档说明已同步。

## [3.0.12] - 2026-12-30

### 修复

- 修正 Gitee 列表接口的 `owner.login` 与仓库真实命名空间不一致导致的详情页 404；仓库 owner / name 和详情路由统一以 `full_name` 为准。
- Gitee 公开仓库读取在令牌鉴权失败或 404 时匿名重试；仓库没有 Release 时也能正常打开详情。
- 复制日志现在包含子详情（是否携带令牌、权限校验结果和原始错误）；详情加载失败会记录仓库路径。
- Gitee 搜索请求改为按 `stars_count` 降序尝试；结果为空时明确提示可能是 Gitee 上游搜索接口返回空，并突出 Gitee 网页搜索入口。

## [3.0.11] - 2026-12-30

### 修复

- Gitee 搜索增加令牌仓库读取权限校验；日志记录是否携带令牌、是否返回空结果、`/user/repos` 校验结果与原始错误。权限不足时提供配置令牌入口，接口返回空时提供 Gitee 网页搜索入口。
- Gitee 搜索「用户」维度在令牌不可用时自动回退匿名读取，避免已有令牌状态影响公开仓库浏览。
- Gitee 仓库详情在令牌不可用或缺少权限时匿名重试公开仓库；Release 加载失败或仓库没有 Release 时仍可打开详情页。
- 从发现页打开仓库详情后，顶部返回按钮与系统返回键会回到发现页；详情 URL 保留来源信息。
- 发现页加载 Gitee 榜单前校验令牌仓库权限，避免无效令牌导致重复请求。

## [3.0.10] - 2026-12-30

### 新增

- Gitee 发现页改为从公开组织 / 用户仓库实时汇总：AI 使用 PaddlePaddle 与 MindSpore，Java 使用 dromara / baomidou / macrozheng / chinabugotech / sofastack，云原生使用 apache / sofastack / dromara，基础软件增加 openKylin / anolis；首屏 12 项，支持继续加载。
- 本地 JSON 备份新增导入：合并收藏与订阅并按仓库去重，保留当前设置、令牌与下载目录；重复导入不会产生重复项。

### 修复

- Gitee 仓库搜索改为按官方文档使用 `access_token` 查询参数传递令牌，并提示创建令牌时勾选 `projects` 权限；无结果时提供 Gitee 网页搜索入口。
- 修正 Gitee 发现页固定 16 项后无法继续加载的问题。
- 修正桌面端账户信息把 GitHub Token 状态误显示为 Gitee 状态的问题。
- 说明 Gitee API 仅支持关键词与用户维度，不支持按仓库名或 README 内容限定搜索。

## [3.0.9] - 2026-12-29

### 新增

- 发现页新增 GitHub / Gitee 来源切换；Gitee 提供基础软件、AI、Java、云原生与中间件四组精选榜单。
- 搜索页和发现页在切换页面或来源时保留各自的关键词、搜索维度、结果、榜单和当前分类。

### 修复

- 修复 Gitee 搜索页把 API 配额显示为 `0 / 0` 的问题；Gitee 不通过 CORS 暴露配额响应头时显示「未提供配额」。Gitee 全部仓库搜索需要个人访问令牌，未配置时会给出明确引导；「用户」维度可匿名查看公开仓库，并修正 Gitee 搜索总数分页。
- 修复 Windows 安装升级时运行旧版卸载器导致 WebView2 中的收藏、订阅和设置被删除的问题，升级改为直接覆盖安装。

### 变更

- 补充 Tauri NSIS 安装器模板的第三方许可声明；官网补充 Gitee 搜索令牌与发现页来源切换说明。

## [3.0.8] - 2026-12-29

### 新增

- 仓库详情说明最多显示 5 行，超出部分省略；点击说明可在手机端、桌面端与收藏 / 订阅内联详情中打开完整内容弹窗。
- 说明弹窗限制宽度和高度，内容过长时在弹窗内滚动，支持右上角关闭、点击遮罩关闭和按 `Esc` 关闭。

## [3.0.7] - 2026-12-29

### 变更

- 补齐许可证材料：仓库根目录新增 GPL-3.0-only `LICENSE`；`Cargo.toml` 与 Tauri bundle 声明 GPL-3.0-only，Windows 安装包显示许可页。
- 新增 `THIRD_PARTY_NOTICES.md`，为仓库内 Tabler Icons（MIT）补齐版权与许可声明，并在四份图标 SVG 顶部标注来源。
- Web / Android 构建产物、桌面 ZIP 与 GitHub Release 资产同步包含 `LICENSE` 与 `THIRD_PARTY_NOTICES.md`；`release:status` 从 v3.0.7 起校验这两个资产。

## [3.0.6] - 2026-12-29

### 修复

- 修复 Release 资产列表中的超长文件名在移动端、桌面端和折叠屏上与文件大小列重叠、截断缺少省略号的问题：文件名最多显示两行，超出后省略；桌面端悬停可查看完整文件名。
- 平台标签与 `SHA-256 digest` 改为整块换行，不再在词中间断开。
- 补充仓库名、Release 名称、仓库描述与任务标题等超长文本的换行处理，避免连续长字符串撑破布局。

## [3.0.5] - 2026-12-29

### 新增

- 仓库详情支持对 GitHub / Gitee 仓库执行 Star 与取消 Star：桌面端、移动端、折叠屏及收藏 / 订阅内联详情均可操作并显示状态；需要先在设置 → 账户与令牌中配置对应平台令牌。
- 本地 JSON 配置导出增加二次确认，移动端与桌面端均会提示将导出的配置、收藏与订阅数量，并说明不含令牌与密码。

### 修复

- 修复 Android 端导出本地 JSON 与镜像列表失败：原生 `FileSaver.saveText` 此前只允许 `.txt` 文件名，现已支持 `.json`，并按扩展名使用正确的 MIME 类型；导出失败会显示具体原因并写入运行日志。
- 修复移动端仓库详情订阅入口位置过低的问题：订阅按钮移至顶栏、收藏按钮左侧，并保留订阅状态高亮。

### 变更

- 顶栏收藏与订阅按钮增加选中态高亮。

## [3.0.4] - 2026-12-29

### 新增

- 官网与 App 新增「Release 调度台」动态首屏：官网首页票据加入线路与校验章动画；App 按版本首次启动时播放票据、线路和校验章动画，首页增加可折叠 Release Sheet，桌面端与折叠屏空详情面板展示同一票据；支持减少动态效果和跳过动画。

### 修复

- 修复官网移动端菜单按钮未右对齐导致菜单弹层超出屏幕左侧的问题，并限制弹层高度与内部滚动。

### 变更

- 重构 README；官网移除过时的签名、WebDAV 与平台说明，补充 WebP 截图、JSON-LD、sitemap 日期自动更新和 CSS/JS 版本缓存参数。
- 新增本地验证、发版准备与状态检查、镜像探测脚本，`version:sync` 同步更新 Cargo.lock。

## [3.0.3] - 2026-12-29

### 修复

- 桌面端原生下载使用任务代次与 compare-and-remove，暂停/取消等待原生确认后再更新状态，修复快速暂停/继续导致的旧任务事件串扰、无法取消和 `.part` 并发写入；恢复下载时传递 `resume` 并校验 `Content-Range` 与 416 失效分片。
- 浏览器与 Android 分段下载在探测支持 Range、后续分片却被服务器整包返回时，改为抛错并回退单流重试，避免把字节 0 开始的响应写入中间分片造成文件损坏；补充回归测试。
- 仓库详情加载后回填 `latestVersion`，修复“最新版本”和收藏版本一直显示 `—`；移除未生效的“校验文件”“线路源地址”设置项。
- Android 6–9 保存文件前通过 Capacitor Filesystem 请求旧版存储权限；Android 更新包改存应用私有 files 目录，安装前校验包名与版本号。

### 安全

- 更新包必须提供 SHA-256 摘要，且只接受本仓库 GitHub Release 资产；镜像候选必须包裹原始资产地址，摘要校验通过后桌面端才把文件标记为可安装；校验文件只直连仓库获取，不再经过下载镜像。
- 桌面启动脚本不再内嵌 GitHub / Gitee / WebDAV 凭据，改为首屏后按需调用系统凭据库；生产环境只允许导航到应用自身页面，开发服务器仍限制为 `127.0.0.1:5173`。
- 桌面 IPC 文件写入限制为文本 / 日志 / JSON 导出，打开本地文件与下载目标增加真实路径（符号链接）校验；移除整个“下载”目录的默认访问授权，下载地址增加 DNS 解析到内网地址的拦截。
- Android FileProvider 只暴露更新目录与 `Download/GHReleaseDownloader/`，`openFile` 不再接受任意外部路径或任意 content URI；tag 发布缺少 Android release keystore 时构建失败，CI 新增 Android 构建检查。
- GitHub Actions Pages 工作流固定 Action SHA 并将 Pages / OIDC 权限下沉到部署 job；CI 增加网站版本一致性检查，`package.json` 固定 pnpm 版本。

## [3.0.2] - 2026-12-29

### 修复

- Release 列表改为分页读取：GitHub 每页 100 条最多 5 页、Gitee 每页 20 条最多 5 页；后续页请求失败时保留已加载的版本，不再只显示第一页。
- 仓库只有预发布版本时自动展示 pre-release 版本并在详情页提示，不再显示为「没有 Release」；开启「含预发布」「源码包」后当前仓库详情会立即刷新，订阅检查和批量扫描在没有正式版时也会回退到预发布版本。
- 修正「含预发布」设置说明：草稿 Release 始终不展示（GitHub 仅对有写权限的账号返回草稿，其资源也未公开发布）。

## [3.0.1] - 2026-12-29

### 新增

- 应用内更新支持镜像源加速：解析 GitHub Release 资产的 SHA-256 `digest`，桌面端与 Android 更新下载按当前镜像线路顺序尝试多个来源，安装前校验摘要；来源失败或摘要不一致会自动切换下一来源，没有摘要时仅使用 GitHub 直连。

### 修复

- 重建内置 GitHub 镜像线路池：实测确认 ghfast.top / ghfast.cc 已无 DNS 解析，ghproxy.cn 已停放出售，gh.llkk.cc / mirror.ghproxy.com 连接超时，均已从默认池移除；新增经内容校验、Range 与 CORS 实测的 gh-proxy.org（首选）、gh.monlor.com、cors.isteed.cc、gh.ddlc.top、gh-proxy.gdpicp.top、github.ihnic.com、ghproxy.monkeyray.net，并保留 gh-proxy.com 与直连回退。
- 旧版本保存的内置线路池在启动时自动迁移一次（保留用户自定义线路与直连回退）；镜像设置新增「恢复默认」按钮用于恢复内置线路池，并显示 MirrorHub 线路来源声明。
- 镜像测速请求不再显式发送 `Cache-Control` 请求头，避免触发不必要的 CORS 预检；只发送可跨域安全的 `Range`，支持 GET + Range + CORS 的线路在 Web / Android 端也能正常完成测速。

## [3.0.0] - 2026-12-29

### 新增

- 设置 → 备份与同步新增「导出本地 JSON」：将应用配置、收藏与订阅导出为 `ghrd-backup` JSON 文件，文件名带时间戳（`ghrd-backup-YYYYMMDD-HHmm.json`）；导出内容不包含 GitHub / Gitee 令牌与 WebDAV 密码，Web 端走浏览器下载，桌面端保存到下载目录，Android 保存到文档目录。

### 变更

- 桌面端由 Electron 迁移到 Tauri 2（Rust 后端）：复用现有 React 前端，新增 `src-tauri/` 实现窗口创建、下载（流式落盘、Range 续传、暂停 / 取消 / 事件回传）、应用内更新（完整安装包）、密钥（系统凭据库）、日志、OAuth、目录选择、文件打开、通知与窗口控制。
- 前端平台桥新增 Tauri 实现（`window.__GHRD_BOOT__` 启动快照 + 异步密钥刷新），把 `isElectron` 能力判断更名为通用的 `isDesktop`；桌面标题栏改用 `data-tauri-drag-region` 拖拽。
- Windows 构建改为 Tauri NSIS + `scripts/package-desktop.mjs` 整理产物；CI 新增 Linux Rust `cargo check` / 单元测试与 Windows `cargo check`，发布工作流安装 Rust stable 并缓存 Cargo 构建。
- README、架构文档与官网文案同步改为 Tauri / WebView2，并说明更新模式与数据迁移差异。

### 说明

- Tauri 版本不再提供 NSIS 增量更新，桌面端统一下载完整安装包后启动安装程序。
- 便携版与 ZIP 依赖系统已安装 WebView2；NSIS 安装版会按需引导安装 WebView2。
- 与旧 Electron 版本的本地设置 / 收藏 / 订阅 / 日志及系统密钥库不互通，升级后需要重新配置；下载目录中的已有文件不受影响。

## [2.7.3] - 2026-12-23

### 修复

- 修复 Windows / Android 下载完成后点击“打开”提示无法打开的问题：Electron 改用 `shell.openPath` 打开本地文件；Android 新增原生 `FileSaverPlugin.openFile`，通过 `FileProvider` / `MediaStore` 授予临时 URI 权限并用系统默认应用打开。
- 修复订阅或筛选详情中的下载列表时仍会自动勾选多个资产的问题：进入详情默认不再勾选任何资产，切换平台筛选、资产筛选或 Release 版本时清空已选列表。
- 修复移动端删除二次确认弹窗左上角出现 2px 白边的问题：重置遮罩按钮的默认边框与内边距。

### 新增

- 镜像线路池支持导出与导入 JSON：导出的 `ghrd-mirrors.json` 包含可编辑的 `name` / `prefix` / `note` 字段，修改后可在移动端与桌面端设置页导入（带格式校验，自动保留直连回退）。

## [2.7.2] - 2026-12-22

### 修复

- 运行日志改为本机持久化保存：Web 使用 `localStorage`，Electron 写入 `userData/logs/runtime.log`，Android 写入应用私有目录 `files/logs/runtime.log`；退出或重启应用后不再清空，仍可查看之前的搜索、下载与校验记录。
- 增加前端 `error` / `unhandledrejection` 捕获与 Android 未捕获异常处理器，闪退或异常退出前会立即追加错误详情与堆栈到持久日志，并在下次启动时合并回日志列表（最多保留 512 KB / 1000 行，并按 `logLimit` 截断）。
- 清空日志会同时清理本地缓存与原生日志文件，避免重启后旧日志再次出现。

## [2.7.1] - 2026-12-22

### 修复

- Android 下载完成后的保存与 SHA-256 校验改为原生分块流式写入（512 KB/块），由 `FileSaverPlugin` 边写临时文件边计算摘要，避免 WebView 将整个大文件转成 Blob/base64 导致内存不足闪退。
- 因闪退、进程被杀或保存/校验中断而停留在 `verifying` 的任务，重启后恢复为“待校验”状态，可点击“继续校验”重试，或直接删除任务并清理临时分片。
- 移除移动端叠加的模拟状态栏内容，仅保留顶部安全区占位，避免与系统状态栏重叠。

### 变更

- 下载任务的取消、删除与“清理已完成”，收藏/订阅/镜像删除，以及设置页“恢复默认”等关键操作统一增加二次确认弹窗。

## [2.7.0] - 2026-12-22

### 新增

- 镜像线路池支持真实测速：测速会直连探测公开 Release 测试文件并更新每条线路的延迟、P50 与可用状态；结果持久化保存并展示最近测速时间，自动选路优先使用测速可用线路并按真实延迟排序，保留直连回退。
- README 新增“应用截图”章节，加入桌面端与移动端共 10 张由真实运行构建产物连接 GitHub API、执行真实镜像测速后截取的界面图片（`docs/screenshots/`）。
- GitHub Actions 工作流升级到 Node 24 运行时版本：`actions/checkout`、`pnpm/action-setup`、`actions/setup-node`、`actions/setup-java`、`actions/upload-artifact`、`actions/download-artifact` 与 `softprops/action-gh-release`，去掉 Node 20 弃用警告。

### 变更

- 镜像编辑器的“预估延迟”改名为“排序延迟”，明确其只用于测速前的排序估计；下载与镜像设置页、线路选择器和侧栏线路卡片改为展示“未测速 / 测速中 / 不可用（含错误原因）/ 真实延迟”，不再显示写死的默认测速值。
- 桌面端下载任务校验卡片底部的版本号改为读取 `APP_VERSION`，不再写死旧版本。

### 修复

- 图标改由打包后的 SVG sprite 内联注入 DOM，不再运行时请求 `icons.svg`，修复 Android WebView 中图标丢失、延迟出现和切换页面闪烁。
- Android 下载引擎改用 Capacitor 保留的原始 Web `fetch`（`CapacitorWebFetch`）进行 Range 探测与分片流式下载，绕过 `CapacitorHttp` 的整包缓冲，修复移动端全部镜像下载失败的问题。
- Android 接入系统返回键/返回手势回调：优先关闭更新弹窗与浮层、退出详情并返回上一层路由，仅在首页根部允许系统退出应用。
- 线路池“测速”改为真实网络探测：并发请求公开 Release 测试文件（直连探测 GitHub API），记录每条线路的可用状态、延迟、P50 与最近测速时间；移除“2026-12 内置实测”固定文案，未测速线路显示“未测速”，测速失败线路自动排到健康线路之后。

## [2.6.0] - 2026-12-21

### 修复

- 列表中的仓库说明不再被压成一行并溢出：移动端首页/发现/折叠屏/收藏与订阅列表以及桌面端首页/发现列表统一最多展示 3 行，超出范围可正常滚动查看。
- 下载任务在刚开始、速度或剩余时间尚未计算出来时，不再显示 `NaN%`、`0 s` 等错误值，统一显示 `--`。
- 更新弹窗中的“关闭 / 稍后提醒 / 后台下载 / 稍后安装 / 完成 / 前往发布页 / 立即重启安装”等按钮恢复可点击（修复按钮事件绑定错误）。

### 新增

- 移动端“设置 → 关于”改为独立页面（`/settings/about`），集中展示应用信息、版本、自动检查更新、自动下载更新与“检查应用更新”；桌面端“设置 → 关于”同步展示应用更新设置，设置首页只保留分区入口。
- Android 端日志导出改用原生 `FileSaver` Capacitor 插件写入应用外部文件目录并返回实际路径，不再依赖浏览器 blob 链接（在 WebView 中不可用）。
- 版本号自动同步：
  - `scripts/sync-version.mjs` 以 `package.json` 的 `version` 为唯一来源，生成 `src/lib/version.ts`（`APP_VERSION`、`APP_VERSION_CODE`）。
  - Android `versionCode` 由 `MAJOR * 10000 + MINOR * 100 + PATCH` 自动计算（2.5.0 → 20500），`versionName` 继续读取 `package.json`。
  - 新增 `pnpm version:sync`、`pnpm version:check`、`pnpm version:tag`；`pnpm build`、`pnpm desktop:build`、`pnpm android:build` 构建前自动同步。
  - CI 与 Release 工作流增加版本一致性校验；标签发布要求 tag 必须为 `v<package.json version>`。

### 变更

- “订阅与更新”分区更名为“订阅”，自动更新相关设置迁移到“关于”页面；桌面侧栏与移动设置页的“检查更新”入口仍可用并跳转到关于页。
- README 与更新日志补充 Android 版本号规则、版本发布流程和本次修复说明。

## [2.5.0] - 2026-12-21

> 本版本包含应用内更新能力、安全加固、Android 发布构建与依赖升级。

### 新增：应用内更新

- **桌面端（Windows Electron）**
  - 集成 `electron-updater`，主进程新增 `update:mode`、`update:download`、`update:install` IPC 与更新事件通道，preload 暴露 `getVersion`、`getUpdateMode`、`desktopUpdateDownload`、`desktopUpdateInstall`、`onDesktopUpdateEvent`。
  - 自动识别更新方式：已安装的 NSIS 版本走 `electron-updater` 增量更新；便携版、zip 版或未生成更新配置时，下载完整安装包后通过系统默认方式启动安装程序。
  - 增量更新与完整安装包下载均限制 GitHub 域名与 HTTPS，逐跳校验重定向，限制下载文件名与保存目录，并上报进度、完成与错误事件。
- **Android**
  - 新增原生 `AppUpdater` Capacitor 插件（`AppUpdaterPlugin.java`）并在 `MainActivity` 注册；下载 APK 时校验 GitHub HTTPS 域名、重定向与安全文件名，支持进度事件与缓存目录保存。
  - 通过 FileProvider 调起系统安装器；Android 8.0+ 未授予“安装未知应用”权限时自动跳转权限设置并提示返回重试；`file_paths.xml` 新增更新缓存目录。
- **更新界面与设置**
  - 新增 `src/ui/UpdateModal.tsx`：展示发现新版本、下载进度（百分比与已下载/总大小）、安装就绪、已是最新版本、检查/下载失败等状态，支持 Markdown 更新日志、稍后提醒、重试、立即安装与跳转发布页。
  - 新增 `src/lib/update.ts`：版本解析与比较（支持预发布版本）、GitHub Releases 解析（过滤不安全或元数据资产）、按平台选择安装包（Windows setup/portable/zip、Android APK、macOS/Linux 及 Web 兜底）、更新方式文案。
  - `src/lib/version.ts` 统一版本号与发布仓库常量；`package.json` 与 Android `versionName` 升至 `2.5.0`，`versionCode` 按 `2.5.0 → 20500` 生成。
  - `src/state/store.ts` 新增更新状态机、定时自动检查（启动后 4 秒及每 6 小时）、手动检查、自动下载、桌面/Android 更新事件处理、安装与弹窗关闭记忆；发现新版本时支持按版本号记住“稍后提醒”。
  - 关于页（移动端与桌面端）新增“自动检查应用更新”“自动下载应用更新”“检查应用更新”，侧栏底部与桌面设置页的检查更新按钮改为真实检查最新版本；Web 端显示“浏览器下载 / 前往发布页”。
- **测试与文档**
  - 新增 `src/lib/update.test.ts`，覆盖版本比较、Release 资产安全过滤、各平台安装包选择与更新方式文案。
  - 更新 `README.md`：应用内更新功能、桌面产物（NSIS/portable/zip 及 `latest.yml`）、版本发布示例与已知限制。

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
  - Android 增加 release 签名配置：支持 `android/keystore.properties` 及环境变量 `ANDROID_KEYSTORE_PATH`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`；未配置 keystore 时本地、手动及标签构建均回退 debug 签名并输出告警。
  - `.gitignore` 忽略 `android/keystore.properties`、`*.jks`、`*.keystore`。
  - Gradle wrapper 改用官方 `services.gradle.org` 的 Gradle 8.11.1-bin 分发地址并启用 SHA-256 校验；修正此前错误的 65 位校验和（正确值：`f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6`），网络超时提升到 60000ms。
  - `pnpm android:build` 由 `assembleDebug` 改为 `assembleRelease`，产物改为 `release/android/GHRD-<version>-android-release.apk`；GitHub Actions 产物匹配路径同步更新。
- **GitHub Actions**
  - CI 与 Build & Release 工作流中的 Actions 全部固定到 commit SHA（checkout、pnpm/action-setup、setup-node、setup-java、upload-artifact、download-artifact、action-gh-release）。
  - 收紧工作流权限：默认 `contents: read`，Windows / Android 构建 job 仅 `contents: read`，只有 publish job 授予 `contents: write`。
  - Android 构建下载 cmdline-tools 时增加 SHA-256 校验，校验并验证 Gradle wrapper 的官方分发地址与校验和。
  - 标签发布时检查 Android release keystore secrets：部分配置不完整时失败并给出明确错误；完全未配置时告警并回退 debug 签名，避免阻断构建。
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
  - `pnpm test`：24 个测试通过
  - `pnpm build` 通过（Vite 生产构建）
  - `node --check electron/main.cjs` 通过
  - Android release 构建在本地缓存 Gradle 8.11.1 下执行 `assembleRelease` 成功（未配置 keystore，回退 debug 签名）

### 其他修复与清理

- 发现页标题文案统一为“发现榜单”（`docs/design/ghrd/discover.html` 与 `src/screens/DiscoverScreen.tsx` 同步）。
- Electron 下载任务不再向主进程传递令牌参数（`src/downloads/engine.ts`），避免凭据出现在 IPC 调用参数中。

### 本次提交建议

建议提交全部源码、工作流与文档改动，并同时提交本文件。推荐提交信息：

```text
feat(update): add in-app update for desktop, Android and Web

- integrate electron-updater for NSIS incremental updates with full installer fallback
- add Android AppUpdater plugin for secure APK download and system installer flow
- add update state machine, auto/manual check, auto download and update modal
- resolve release versions with update notes, progress, retry and dismiss memory
- bump to 2.5.0, update README/CHANGELOG and add update unit tests
```

本次涉及的待提交文件（供 `git add` 参考）：

```text
CHANGELOG.md
README.md
.github/workflows/release.yml
android/app/build.gradle
android/app/src/main/AndroidManifest.xml
android/app/src/main/java/io/ghrd/app/AppUpdaterPlugin.java
android/app/src/main/java/io/ghrd/app/MainActivity.java
android/app/src/main/res/xml/file_paths.xml
electron/main.cjs
electron/preload.cjs
package.json
pnpm-lock.yaml
src/App.tsx
src/lib/types.ts
src/lib/update.ts
src/lib/update.test.ts
src/lib/version.ts
src/platform/bridge.ts
src/screens/DesktopSettingsScreen.tsx
src/screens/SettingsScreen.tsx
src/state/settings.ts
src/state/store.ts
src/styles/app.css
src/ui/DesktopShell.tsx
src/ui/UpdateModal.tsx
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
