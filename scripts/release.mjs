#!/usr/bin/env node
// 发版辅助：prepare 同步版本并快速验证；status 用紧凑摘要跟踪 Actions 与 Release。
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const command = process.argv[2];
const rest = process.argv.slice(3);
const API = 'https://api.github.com';

function fail(message, code = 1) {
  console.error(`[release] ${message}`);
  process.exit(code);
}

function git(args) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8' });
}

function readPkg() {
  return JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
}

function runNode(scriptName, args = []) {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', scriptName), ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
  });
  return { code: result.status ?? 1, output: `${result.stdout || ''}${result.stderr || ''}` };
}

function printUsage() {
  console.log(`用法:
  pnpm release:prepare [X.Y.Z] [--no-verify]
      修改/同步 package.json 版本到各处，并运行快速验证。
  pnpm release:status [ref] [--watch] [--json] [--links] [--interval=秒] [--timeout=分钟] [--repo=owner/name]
      汇总该提交的 Actions 运行与 Release 资产。
      ref 默认 v<package.json version>（本地存在该 tag 时），否则当前分支。
      --watch 轮询到本次提交的所有 workflow 结束；无 GITHUB_TOKEN 时默认 60 秒一次。
      退出码: 0 完成且成功 / 1 失败或缺资产 / 2 仍在运行或等待超时。`);
}

function prepare(args) {
  const noVerify = args.includes('--no-verify');
  const versionArg = args.find((arg) => !arg.startsWith('-'));
  const pkgPath = path.join(root, 'package.json');
  let version = String(readPkg().version || '');

  if (versionArg) {
    if (!/^\d+\.\d+\.\d+$/.test(versionArg)) fail(`版本号必须是 X.Y.Z: ${versionArg}`);
    if (versionArg !== version) {
      const before = readFileSync(pkgPath, 'utf8');
      const after = before.replace(/("version":\s*")[^"]*(")/, `$1${versionArg}$2`);
      if (after === before) fail('无法在 package.json 中定位顶层 version 字段');
      writeFileSync(pkgPath, after, 'utf8');
      console.log(`[release] package.json: ${version} -> ${versionArg}`);
      version = versionArg;
    }
  }

  for (const [label, script] of [['version', 'sync-version.mjs'], ['website', 'sync-website-version.mjs']]) {
    const result = runNode(script);
    if (result.output.trim()) console.log(result.output.trimEnd());
    if (result.code !== 0) fail(`${label} 同步失败`);
  }

  if (!noVerify) {
    const result = runNode('verify.mjs');
    if (result.output.trim()) console.log(result.output.trimEnd());
    if (result.code !== 0) fail('快速验证失败，未完成发布准备');
  }

  console.log(`[release] 已准备 v${version}`);
  console.log(`[release] 下一步: 更新 CHANGELOG.md、README 版本行/发布摘要 → git commit → pnpm version:tag → git push origin master v${version}`);
}

function parseStatusArgs(args) {
  const options = {
    ref: null,
    watch: false,
    json: false,
    links: false,
    interval: null,
    timeoutMin: 30,
    repo: null,
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--watch') options.watch = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--links') options.links = true;
    else if (arg.startsWith('--interval=')) options.interval = Number(arg.split('=')[1]);
    else if (arg === '--interval') options.interval = Number(args[++index]);
    else if (arg.startsWith('--timeout=')) options.timeoutMin = Number(arg.split('=')[1]);
    else if (arg === '--timeout') options.timeoutMin = Number(args[++index]);
    else if (arg.startsWith('--repo=')) options.repo = arg.slice('--repo='.length);
    else if (arg === '--repo') options.repo = args[++index];
    else if (!arg.startsWith('-') && !options.ref) options.ref = arg;
    else fail(`未知参数: ${arg}`);
  }
  if (options.json && options.watch) fail('--json 与 --watch 不能同时使用');
  if (options.interval !== null && (!Number.isFinite(options.interval) || options.interval < 5)) {
    fail('--interval 必须是不小于 5 的秒数');
  }
  if (!Number.isFinite(options.timeoutMin) || options.timeoutMin <= 0) fail('--timeout 必须是正数（分钟）');
  return options;
}

function defaultRepo(pkg) {
  const url = String(pkg.repository?.url || pkg.repository || '');
  const match = /github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url);
  if (!match) return null;
  return `${match[1]}/${match[2].replace(/\.git$/, '')}`;
}

async function status(args) {
  const options = parseStatusArgs(args);
  const pkg = readPkg();
  const repo = options.repo || defaultRepo(pkg);
  if (!repo || !/^[^/]+\/[^/]+$/.test(repo)) fail('无法确定 GitHub 仓库，请用 --repo=owner/name');
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

  let resolvedRef = options.ref;
  let refIsTag = false;
  if (!resolvedRef) {
    const versionTag = `v${pkg.version}`;
    const existingTag = git(['rev-parse', '--verify', '--quiet', `refs/tags/${versionTag}`]);
    if (existingTag.status === 0) {
      resolvedRef = versionTag;
      refIsTag = true;
    } else {
      resolvedRef = git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() || 'HEAD';
    }
  } else {
    refIsTag = /^v\d+\.\d+\.\d+$/.test(resolvedRef) || git(['rev-parse', '--verify', '--quiet', `refs/tags/${resolvedRef}`]).status === 0;
  }

  const shaResult = git(['rev-parse', `${resolvedRef}^{commit}`]);
  if (shaResult.status !== 0) fail(`本地找不到 ${resolvedRef}，请先运行 git fetch --tags`);
  const sha = shaResult.stdout.trim();

  async function apiGet(pathname) {
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'ghrd-release-status',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`${API}${pathname}`, {
      headers,
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      let message = '';
      try {
        message = (await response.json())?.message || '';
      } catch {
        // 忽略非 JSON 错误体
      }
      const error = new Error(`GitHub API ${response.status} ${pathname}: ${message || response.statusText}`);
      error.status = response.status;
      error.remaining = response.headers.get('x-ratelimit-remaining');
      error.reset = response.headers.get('x-ratelimit-reset');
      throw error;
    }
    return response.json();
  }

  async function getRuns() {
    const data = await apiGet(`/repos/${repo}/actions/runs?head_sha=${sha}&per_page=30`);
    const latest = new Map();
    for (const run of data.workflow_runs || []) {
      const key = run.workflow_id ?? run.name;
      const previous = latest.get(key);
      if (!previous || Date.parse(run.created_at) > Date.parse(previous.created_at)) latest.set(key, run);
    }
    return [...latest.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }

  async function getRelease() {
    if (!refIsTag) return null;
    try {
      return await apiGet(`/repos/${repo}/releases/tags/${encodeURIComponent(resolvedRef)}`);
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  function expectedAssets() {
    const match = /^v(\d+\.\d+\.\d+)$/.exec(resolvedRef);
    if (!match) return [];
    const version = match[1];
    const assets = [
      `GHRD-${version}-android-release.apk`,
      `GHRD-${version}-windows-x64-setup.exe`,
      `GHRD-${version}-windows-x64-portable.exe`,
      `GHRD-${version}-windows-x64.zip`,
      'SHA256SUMS.txt',
    ];
    // v3.0.7 is the first release that ships license texts as release assets.
    const [major, minor, patch] = version.split('.').map(Number);
    if (major > 3 || (major === 3 && (minor > 0 || patch >= 7))) {
      assets.push('LICENSE', 'THIRD_PARTY_NOTICES.md');
    }
    // v3.3.0 is the first release that ships the full Rust dependency notices.
    if (major > 3 || (major === 3 && minor >= 3)) {
      assets.push('RUST_THIRD_PARTY_NOTICES.md');
    }
    // v3.2.0 was the last release before the Linux desktop build was added.
    if (major > 3 || (major === 3 && (minor > 2 || (minor === 2 && patch > 0)))) {
      assets.push(`GHRD-${version}-linux-x64.deb`);
    }
    return assets;
  }

  function missingAssets(release) {
    if (!release) return expectedAssets();
    const names = new Set((release.assets || []).map((asset) => asset.name));
    return expectedAssets().filter((name) => !names.has(name));
  }

  const stateOf = (run) => (run.status === 'completed' ? run.conclusion || 'completed' : run.status);
  const okConclusions = new Set(['success', 'skipped', 'neutral']);
  const failedConclusions = new Set(['failure', 'cancelled', 'timed_out', 'startup_failure', 'action_required']);
  function iconOf(run) {
    const state = stateOf(run);
    if (state === 'success') return '✓';
    if (failedConclusions.has(state)) return '✗';
    if (state === 'skipped' || state === 'neutral') return '-';
    return '…';
  }
  function minutesOf(run) {
    if (!run.run_started_at || !run.updated_at) return '';
    const minutes = (Date.parse(run.updated_at) - Date.parse(run.run_started_at)) / 60000;
    return minutes >= 0.1 ? ` ${minutes.toFixed(1)}m` : '';
  }
  function runLine(run, forceLinks = false) {
    const url = (options.links || forceLinks) && run.html_url ? ` ${run.html_url}` : '';
    return `${iconOf(run)} ${run.name}: ${stateOf(run)}${minutesOf(run)}${url}`;
  }
  function releaseLines(release) {
    if (!refIsTag) return [];
    if (!release) return ['release: 尚未创建'];
    const missing = missingAssets(release);
    const assets = release.assets || [];
    const total = expectedAssets().length || assets.length;
    const flags = release.draft ? ' (draft)' : release.prerelease ? ' (prerelease)' : '';
    return [
      `release: ${release.html_url}${flags}`,
      `assets: ${assets.length}/${total}${missing.length ? `，缺少: ${missing.join(', ')}` : '，齐全'}`,
    ];
  }
  function summaryLines(runs, release) {
    const lines = [`ref: ${resolvedRef} @ ${sha.slice(0, 7)} (${repo})`];
    if (!runs.length) {
      lines.push('runs: 该提交尚未触发 workflow');
    } else {
      lines.push('runs:');
      for (const run of runs) lines.push(`  ${runLine(run)}`);
    }
    lines.push(...releaseLines(release));
    return lines;
  }
  function jsonSummary(runs, release) {
    const missing = refIsTag ? missingAssets(release) : [];
    return JSON.stringify({
      ref: resolvedRef,
      sha,
      runs: runs.map((run) => ({
        name: run.name,
        status: run.status,
        conclusion: run.conclusion || null,
        id: run.id,
        url: run.html_url,
      })),
      release: release
        ? {
            tag: release.tag_name,
            url: release.html_url,
            assets: (release.assets || []).map((asset) => asset.name),
            missing,
          }
        : null,
    });
  }
  function exitCode(runs, release) {
    if (!runs.length) return 2;
    if (runs.some((run) => run.status !== 'completed')) return 2;
    if (runs.some((run) => !okConclusions.has(run.conclusion))) return 1;
    if (refIsTag && (!release || missingAssets(release).length)) return 1;
    return 0;
  }

  function explainFailure(error) {
    if (error.status === 403 || error.status === 429) {
      const reset = error.reset ? `；限额重置 ${new Date(Number(error.reset) * 1000).toISOString()}` : '';
      return `${error.message}${reset}。设置 GITHUB_TOKEN 可提高限额`;
    }
    return error.message;
  }

  const tokenNote = token ? '' : '无 GITHUB_TOKEN，Actions API 限额 60 次/小时';
  const interval = options.interval ?? (token ? 15 : 60);

  if (!options.watch) {
    let runs;
    let release;
    try {
      runs = await getRuns();
      release = await getRelease();
    } catch (error) {
      fail(explainFailure(error), 2);
    }
    if (options.json) {
      console.log(jsonSummary(runs, release));
    } else {
      for (const line of summaryLines(runs, release)) console.log(line);
    }
    process.exit(exitCode(runs, release));
  }

  console.log(`[release] 监视 ${resolvedRef} @ ${sha.slice(0, 7)}，每 ${interval}s 一次（${tokenNote || '使用 GITHUB_TOKEN'}）`);
  const startedAt = Date.now();
  let previousStates = null;
  let previousRelease = null;
  for (;;) {
    let runs;
    let release;
    try {
      runs = await getRuns();
      release = await getRelease();
    } catch (error) {
      if (error.status === 403 || error.status === 429) fail(explainFailure(error), 2);
      console.error(`[release] 本次查询失败，稍后重试: ${explainFailure(error)}`);
      if (Date.now() - startedAt > options.timeoutMin * 60000) fail(`等待超过 ${options.timeoutMin} 分钟`, 2);
      await new Promise((resolve) => setTimeout(resolve, interval * 1000));
      continue;
    }

    if (previousStates === null) {
      for (const line of summaryLines(runs, release)) console.log(line);
    } else {
      for (const run of runs) {
        const before = previousStates.get(run.workflow_id ?? run.name);
        const now = stateOf(run);
        if (before !== now) console.log(`  ${runLine(run, !okConclusions.has(now))}`);
      }
      if (release && !previousRelease) {
        for (const line of releaseLines(release)) console.log(line);
      }
    }
    previousStates = new Map(runs.map((run) => [run.workflow_id ?? run.name, stateOf(run)]));
    previousRelease = release;

    const code = exitCode(runs, release);
    if (code !== 2) {
      const missing = refIsTag ? missingAssets(release) : [];
      if (code === 0) {
        console.log(`[release] 完成: workflow 全部成功${refIsTag ? '，Release 资产齐全' : ''}`);
      } else {
        console.log(`[release] 完成但未通过:${runs.some((run) => !okConclusions.has(run.conclusion)) ? ' 存在失败的 workflow；' : ''}${missing.length ? ` 缺少资产 ${missing.join(', ')}` : ''}${!release && refIsTag ? ' Release 尚未创建' : ''}`);
      }
      process.exit(code);
    }
    if (Date.now() - startedAt > options.timeoutMin * 60000) {
      console.error(`[release] 等待超过 ${options.timeoutMin} 分钟，仍在进行；稍后重跑同一命令`);
      process.exit(2);
    }
    await new Promise((resolve) => setTimeout(resolve, interval * 1000));
  }
}

if (!command || command === '--help' || command === '-h') {
  printUsage();
  process.exit(command ? 0 : 2);
} else if (command === 'prepare') {
  prepare(rest);
} else if (command === 'status') {
  await status(rest);
} else {
  fail(`未知命令: ${command}；可用: prepare status`);
}
