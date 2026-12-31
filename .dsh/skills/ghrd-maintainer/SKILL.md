---
name: ghrd-maintainer
description: GH-Release-Downloader 的开发、验证、发版与 CI 速查。任务涉及 /root/workspace/GH-Release-Downloader 的代码修改、测试、提交、打 tag、发布、排查 Actions 或镜像时加载；用现成脚本代替重复探索，可显著减少 token。
---

# GH-Release-Downloader 维护速查

仓库根: `/root/workspace/GH-Release-Downloader`
技术栈: React 19 + TS + Vite（Web / Android Capacitor）· Tauri 2 Rust（Windows）· 静态官网 `website/`。
这是代码仓库，不涉及 design_studio。改动前先 `git status --short`。

## 验证：一条命令，不逐个跑
- `pnpm verify` — version / website / typecheck / test。每步只输出一行；失败只给尾部，完整日志在 `.ghrd-check/logs/<步骤>.log`。
- `pnpm verify --rust` — 追加 build、cargo check、cargo test；`--full` 再追加 clippy。
- 只跑某几步: `pnpm verify test typecheck`。步骤名: version website typecheck test build cargo cargo-test clippy。
- 不要整段粘贴日志；先看失败尾部，需要细节再读对应日志文件。
- 没有 Android SDK 时不要硬跑 `pnpm android:build`，交给 CI（`.github/workflows/ci.yml` 的 Android job）。

## 发版（按顺序）
1. `pnpm release:prepare [X.Y.Z]` — 可选版本号；同步 package.json → `src/lib/version.ts`、`src-tauri/tauri.conf.json`、`Cargo.toml`、`Cargo.lock` 与官网版本号，并跑快速验证。`--no-verify` 跳过验证。
2. 手动更新: `CHANGELOG.md`、`README.md` 版本行、官网首页发布摘要（同步脚本只改版本号和 sitemap 日期）。
3. `git add -A && git commit -m "..."`，然后 `pnpm version:tag`，再 `git push origin master vX.Y.Z`。
4. `pnpm release:status vX.Y.Z --watch` — 紧凑跟踪 Actions 与 Release 资产；无 `GITHUB_TOKEN` 时默认 60 秒一次，可放后台运行。
- tag 必须等于 package.json 版本；tag 发布缺 Android keystore secrets 会直接失败；`version:tag` 要求工作区干净且 `CHANGELOG.md` 已包含当前版本条目。
- 不要给 `pnpm/action-setup` 设置 version（`packageManager` 已固定，重复会冲突）。
- Pages 工作流的 setup-node 保持 `package-manager-cache: false`（自动 pnpm cache 曾导致发布失败）。

## 发布后检查 / 排查 CI
- `pnpm release:status [ref]` — 默认检查 `v<当前版本>`（本地有该 tag 时），否则当前分支；`--json` 机器可读。退出码: 0 成功 / 1 失败缺资产 / 2 进行中。
- 先看这张摘要，不要手动拉 Actions 或 Release 的完整 JSON。
- 失败运行会带 `run.html_url`，按需再看日志；Release 摘要会列出缺失资产。

## 镜像
- `pnpm mirrors:probe [--samples=3] [--timeout=5000] [--json]` — 探测 `src/lib/mirror.ts` 中 `DEFAULT_MIRRORS` 的当前可用性；只是当下采样，不代表长期稳定。

## 审查与定位（省 token 的做法）
- 大范围审查按目录分给子代理: `src-tauri`（Rust/安全）、`android` + `.github`（原生/发布）、`src`（前端/状态）；每个子代理只回报 `文件:行 + 严重级别 + 建议`，不贴完整日志。
- 高风险区: 桌面原生下载/更新、Tauri IPC 权限、Android 签名与 FileProvider、下载引擎 Range 回退、校验源信任。改这里必须跑 `pnpm verify --rust` 并关注 Android CI。
- 架构看 `docs/ARCHITECTURE.md`，历史看 `CHANGELOG.md`（按需 grep，别整篇读）。
- 官网检查: `pnpm website:check`；官网源码 `website/`，静态页可直接打开。

## 已知现状（减少重复确认）
- Windows 安装包未签名；Android 启动图仍是 Capacitor 默认；桌面更新只支持完整包；Web 端更新跳 Releases。
- 官网已有 WebP、CSS/JS 版本参数、sitemap 自动更新；不要再写 Electron 或 WebDAV 同步文案。
- CI 工作流: CI / Build & Release / Deploy website to GitHub Pages。tag push 会触发 Build & Release、CI，也会触发 Pages。
- 本地无 `gh` CLI；GitHub API 用 Node fetch，可选 `GITHUB_TOKEN`。SSH 推送: `GIT_SSH_COMMAND="ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15" git push ...`。

（本技能写于 v3.0.3；仓库 `.dsh/skills/ghrd-maintainer/SKILL.md` 与用户技能目录各有一份，改流程时一起更新。）
