# GH Release Downloader 门户网站

这是 GHRD 的静态官网，独立放在 `website/`，不参与 Tauri / Capacitor 应用构建，也不需要安装依赖或执行打包命令。

站点地址（GitHub Pages 项目页）：

`https://wupeng-engineer.github.io/GH-Release-Downloader/`

## 目录结构

| 文件 | 说明 |
| --- | --- |
| `index.html` | 首页：版本信息卡主视觉、四步下载流程、桌面端截图、功能卡片、下载入口、常见问题 |
| `features.html` | 功能页：搜索发现、版本与资产、下载队列、线路池、文件预览、订阅与凭据、多端与更新 |
| `download.html` | 下载页：Windows / Android 安装包、校验方式、镜像渠道 |
| `guide.html` | 使用指南：安装、搜索、下载、校验四步流程与常见问题 |
| `404.html` | GitHub Pages 自定义 404 页面 |
| `tokens.css` / `site.css` / `pages.css` | 全站设计变量、共享组件与子页样式 |
| `main.js` | 渐进增强脚本：移动端菜单、页头滚动阴影、复制校验命令 |
| `assets/` | 应用截图、应用图标与 SVG 图标 sprite |
| `.nojekyll` | 告知 GitHub Pages 按静态文件原样发布 |
| `robots.txt` / `sitemap.xml` / `site.webmanifest` | 搜索引擎与站点清单配置 |

页面完全静态，所有站内路径均为相对路径，可直接放在仓库子路径（例如 `/GH-Release-Downloader/`）下访问。

## 本地预览

不需要构建，任选其一：

```bash
npx serve website
# 或
python -m http.server 8080 -d website
```

然后打开 `http://localhost:8080/`（或 `npx serve` 输出的地址）。

> 直接双击 `index.html` 时多数样式与跳转可用，但复制命令依赖安全上下文，建议通过本地 HTTP 服务预览。

## 首次发布到 GitHub Pages

> **必须先启用 Pages。** 如果仓库尚未在 Pages 设置中选择 `GitHub Actions`，工作流会在 `Configure Pages` 步骤（`actions/configure-pages`，工作流中已固定提交 SHA）报 `Get Pages site failed ... Not Found`。工作流里的默认 `GITHUB_TOKEN` 不能代替这一步；`configure-pages` 的 `enablement: true` 选项要求额外的 PAT 或 GitHub App 权限。

1. 推送本仓库到 GitHub 的 `master` 或 `main` 分支。
2. 在浏览器打开仓库 **Settings → Pages**，在 **Build and deployment → Source** 选择 **GitHub Actions**（GitHub 移动端 App 通常没有该设置页，请用浏览器打开）。
3. 回到 **Actions**，选择 `Deploy website to GitHub Pages`，点击 **Run workflow** 手动运行一次；之后工作流 [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) 会在以下情况自动运行：
   - `website/**` 或 `.github/workflows/pages.yml` 有推送；
   - **Build & Release** 工作流成功完成后（包括推送 `v*` 标签发布的正式版本）；
   - 在 **Actions** 页手动执行 `Deploy website to GitHub Pages`。
4. 工作流完成后，在 **Actions** 的部署任务或 **Settings → Pages** 中查看访问地址：`https://wupeng-engineer.github.io/GH-Release-Downloader/`。

工作流只上传 `website/` 目录，不执行应用构建，也不会改动 Tauri / Capacitor / React 源码。部署前会读取当前提交里的 `package.json` 版本号并同步站点页面版本号；版本发生变化时会一并更新 `sitemap.xml` 的 `lastmod`。

## 更新内容

### 发布新版本时

站点页面的版本号统一取自 `package.json` 的 `version`，不需要手工修改页面里的版本号和安装包链接：

- 推送 `v*` 标签并等 **Build & Release** 成功后，Pages 工作流会自动用该标签的 `package.json` 版本号同步所有页面的版本文案、`GHRD-<版本>-*` 文件名以及 `releases/download/v<版本>/...` 下载链接，再部署到 GitHub Pages。
- 本地修改 `package.json` 版本或编辑页面前，可运行 `pnpm website:sync` 同步，`pnpm website:check` 可检查是否遗漏。
- 页面中的功能摘要、发布说明和 `CHANGELOG` 摘要仍需随版本人工更新；`sitemap.xml` 的 `lastmod` 可选更新。

### 如果重命名仓库或绑定自定义域名

- 若仓库名不再是 `GH-Release-Downloader`，请修改 `index.html`、`features.html`、`download.html`、`guide.html` 头部的 `canonical`、`og:url`、`og:image`、`twitter:image`，以及 `404.html` 末尾脚本里的 `base`、`sitemap.xml` 和 `robots.txt` 里的站点地址。
- 如果绑定自定义域名并在仓库 **Settings → Pages** 配置了 `CNAME`，请把 `404.html` 末尾脚本里的 `base` 改为 `/`，并把上述绝对地址替换为自定义域名。

### 资源说明

应用截图与图标位于 `assets/`，来自 GHRD 应用的真实界面构建；首页与功能页的版本信息卡、搜索台、线路池等均为 HTML/CSS 绘制的界面示意，不是可直接操作的线上功能。
