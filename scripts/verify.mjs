#!/usr/bin/env node
// 一次运行常用检查，只输出每步一行摘要；完整输出写入 .ghrd-check/logs/。
// 用法: node scripts/verify.mjs [--rust|--full] [--json] [步骤...]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('-')));
const names = argv.filter((a) => !a.startsWith('-'));
const logDir = path.join(root, '.ghrd-check', 'logs');
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const isWindows = process.platform === 'win32';
const cargoHome = process.env.CARGO_HOME || path.join(process.env.HOME || '', '.cargo');
const cargoBinDir = path.join(cargoHome, 'bin');
const cargoExe = path.join(cargoBinDir, isWindows ? 'cargo.exe' : 'cargo');
const cargo = existsSync(cargoExe) ? cargoExe : 'cargo';
const extraPath = existsSync(cargoBinDir) ? `${cargoBinDir}${path.delimiter}${process.env.PATH || ''}` : process.env.PATH;

if (flags.has('--help') || flags.has('-h')) {
  console.log(`用法: pnpm verify [--rust|--full] [--json] [步骤...]

默认步骤: version website typecheck test
--rust   追加 build cargo cargo-test
--full   追加 build cargo cargo-test clippy
步骤名  : version website typecheck test build cargo cargo-test clippy
示例    : pnpm verify test typecheck
完整日志: .ghrd-check/logs/<步骤>.log`);
  process.exit(0);
}

const steps = [
  { name: 'version', cmd: process.execPath, args: ['scripts/sync-version.mjs', '--check'] },
  { name: 'website', cmd: process.execPath, args: ['scripts/sync-website-version.mjs', '--check'] },
  { name: 'typecheck', cmd: pnpm, args: ['exec', 'tsc', '-b', '--pretty', 'false'] },
  { name: 'test', cmd: pnpm, args: ['exec', 'vitest', 'run', '--reporter=dot'] },
  { name: 'build', cmd: pnpm, args: ['exec', 'vite', 'build'] },
  { name: 'cargo', cmd: cargo, args: ['check', '--manifest-path', 'src-tauri/Cargo.toml', '--locked'] },
  { name: 'cargo-test', cmd: cargo, args: ['test', '--manifest-path', 'src-tauri/Cargo.toml', '--lib', '--locked'] },
  { name: 'clippy', cmd: cargo, args: ['clippy', '--manifest-path', 'src-tauri/Cargo.toml', '--locked', '--', '-D', 'warnings'] },
];

const QUICK = ['version', 'website', 'typecheck', 'test'];
const RUST = ['build', 'cargo', 'cargo-test'];
const known = new Set(steps.map((step) => step.name));
const unknown = names.filter((name) => !known.has(name));
if (unknown.length) {
  console.error(`[verify] 未知步骤: ${unknown.join(', ')}；可用: ${[...known].join(' ')}`);
  process.exit(2);
}

let selected;
if (names.length) {
  selected = names;
} else {
  selected = [...QUICK];
  if (flags.has('--rust') || flags.has('--full')) selected.push(...RUST);
  if (flags.has('--full')) selected.push('clippy');
}
const wanted = new Set(selected);

// Rust 检查需要先有 dist/；没构建过就自动补上 build。
const needsDist = ['cargo', 'cargo-test', 'clippy'].some((name) => wanted.has(name));
if (needsDist && !wanted.has('build') && !existsSync(path.join(root, 'dist', 'index.html'))) {
  wanted.add('build');
  console.log('[verify] 未找到 dist/index.html，自动追加 build');
}

const ordered = steps.filter((step) => wanted.has(step.name));

function run(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: root,
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', PATH: extraPath },
      shell: isWindows,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = [];
    const collect = (data) => chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    let settled = false;
    const finish = (code, error) => {
      if (settled) return;
      settled = true;
      resolve({ code: code ?? 1, output: Buffer.concat(chunks).toString('utf8'), error });
    };
    child.on('error', (error) => finish(1, error));
    child.on('close', (code) => finish(code));
  });
}

const stripAnsi = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
function tail(text, maxLines = 30) {
  return stripAnsi(text)
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .slice(-maxLines)
    .map((line) => (line.length > 240 ? `${line.slice(0, 240)}…` : line))
    .join('\n');
}

mkdirSync(logDir, { recursive: true });
const startedAt = Date.now();
const results = [];

for (const step of ordered) {
  const started = Date.now();
  const result = await run(step.cmd, step.args);
  const seconds = (Date.now() - started) / 1000;
  const logPath = path.join(logDir, `${step.name}.log`);
  const header = `$ ${step.cmd} ${step.args.join(' ')}\n\n`;
  writeFileSync(logPath, `${header}${result.output}\n`, 'utf8');
  const ok = result.code === 0;
  const record = {
    name: step.name,
    ok,
    seconds: Number(seconds.toFixed(1)),
    log: path.relative(root, logPath).replaceAll('\\', '/'),
  };
  if (!ok) {
    record.error = result.error ? String(result.error.message || result.error) : undefined;
    record.tail = tail(result.output) || record.error || `退出码 ${result.code}`;
  }
  results.push(record);
}

const failed = results.filter((result) => !result.ok);
const totalSeconds = Number(((Date.now() - startedAt) / 1000).toFixed(1));

if (flags.has('--json')) {
  console.log(JSON.stringify({
    ok: failed.length === 0,
    seconds: totalSeconds,
    steps: results,
  }));
} else {
  for (const result of results) {
    if (result.ok) {
      console.log(`  ok   ${result.name} (${result.seconds}s)`);
    } else {
      console.log(`  FAIL ${result.name} (${result.seconds}s) 日志: ${result.log}`);
      if (result.tail) {
        for (const line of result.tail.split('\n')) console.log(`       ${line}`);
      }
    }
  }
  console.log(`verify: ${failed.length ? 'FAIL' : 'OK'} ${results.length - failed.length}/${results.length} 通过，${totalSeconds}s`);
  if (failed.length) console.log(`完整日志: ${path.relative(root, logDir).replaceAll('\\', '/')}/`);
}

process.exit(failed.length ? 1 : 0);
