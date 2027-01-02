import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = path.join(root, 'package.json');
const versionTsPath = path.join(root, 'src', 'lib', 'version.ts');
const gradlePath = path.join(root, 'android', 'app', 'build.gradle');
const tauriConfPath = path.join(root, 'src-tauri', 'tauri.conf.json');
const cargoPath = path.join(root, 'src-tauri', 'Cargo.toml');
const cargoLockPath = path.join(root, 'src-tauri', 'Cargo.lock');
const changelogPath = path.join(root, 'CHANGELOG.md');
const rawArgs = process.argv.slice(2);
const flags = new Set(rawArgs);
const checkOnly = flags.has('--check');
const tagMode = flags.has('--tag');

function fail(message) {
  console.error(`[version] ${message}`);
  process.exit(1);
}

if (flags.has('--help') || flags.has('-h')) {
  console.log(`用法:
  node scripts/sync-version.mjs           以 package.json 为准同步 src/lib/version.ts、src-tauri/tauri.conf.json、src-tauri/Cargo.toml 与 src-tauri/Cargo.lock
  node scripts/sync-version.mjs --check   校验生成文件是否已同步，且 CHANGELOG 包含当前版本（CI 使用）
  node scripts/sync-version.mjs --tag     同步后按 package.json 版本创建 v<version> git tag（要求 CHANGELOG 已包含当前版本）

版本号唯一来源：package.json 的 version（MAJOR.MINOR.PATCH）。
Android versionName 直接读取 package.json，versionCode 由 build.gradle 按 MAJOR*10000+MINOR*100+PATCH 计算。`);
  process.exit(0);
}

let pkg;
try {
  pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
} catch (error) {
  fail(`无法读取 package.json: ${error.message}`);
}

const version = String(pkg.version ?? '').trim();
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
if (!match) fail(`package.json version 必须是 MAJOR.MINOR.PATCH，当前为 "${version}"`);
const major = Number(match[1]);
const minor = Number(match[2]);
const patch = Number(match[3]);
if (minor > 99 || patch > 99) fail('version 的 MINOR 和 PATCH 必须小于 100（用于生成 Android versionCode）');
const versionCode = major * 10000 + minor * 100 + patch;
if (versionCode < 1 || versionCode > 2100000000) fail(`生成的 Android versionCode 超出范围: ${versionCode}`);

if (!existsSync(versionTsPath)) fail(`缺少文件: ${path.relative(root, versionTsPath)}`);
const current = readFileSync(versionTsPath, 'utf8');
const versionPattern = /export const APP_VERSION = '[^']*';/;
const codePattern = /export const APP_VERSION_CODE = \d+;/;
if (!versionPattern.test(current) || !codePattern.test(current)) {
  fail('src/lib/version.ts 缺少 APP_VERSION 或 APP_VERSION_CODE 导出');
}
const synced = current
  .replace(versionPattern, `export const APP_VERSION = '${version}';`)
  .replace(codePattern, `export const APP_VERSION_CODE = ${versionCode};`);

if (existsSync(gradlePath)) {
  const gradle = readFileSync(gradlePath, 'utf8');
  if (!gradle.includes('versionName packageJson.version') || !gradle.includes('versionCode ghrdVersionCode')) {
    fail('android/app/build.gradle 未使用 package.json 版本或未使用自动计算的 ghrdVersionCode');
  }
} else if (checkOnly) {
  fail('缺少 android/app/build.gradle');
}

const tauriConfBefore = existsSync(tauriConfPath) ? readFileSync(tauriConfPath, 'utf8') : null;
const tauriConfPattern = /("version":\s*")[^"]*(")/;
if (tauriConfBefore !== null && !tauriConfPattern.test(tauriConfBefore)) {
  fail('src-tauri/tauri.conf.json 缺少 version 字段');
}
const tauriConfAfter = tauriConfBefore === null
  ? null
  : tauriConfBefore.replace(tauriConfPattern, `$1${version}$2`);

const cargoBefore = existsSync(cargoPath) ? readFileSync(cargoPath, 'utf8') : null;
const cargoPattern = /(\[package\][\s\S]*?\nversion = ")[^"]*(")/;
if (cargoBefore !== null && !cargoPattern.test(cargoBefore)) {
  fail('src-tauri/Cargo.toml 缺少 [package] version');
}
const cargoAfter = cargoBefore === null ? null : cargoBefore.replace(cargoPattern, `$1${version}$2`);

const cargoLockBefore = existsSync(cargoLockPath) ? readFileSync(cargoLockPath, 'utf8') : null;
const cargoLockPattern = /(\[\[package\]\]\nname = "ghrd"\nversion = ")[^"]*(")/;
if (cargoLockBefore !== null && !cargoLockPattern.test(cargoLockBefore)) {
  fail('src-tauri/Cargo.lock 缺少 ghrd 包版本');
}
const cargoLockAfter = cargoLockBefore === null ? null : cargoLockBefore.replace(cargoLockPattern, `$1${version}$2`);

const tag = `v${version}`;

function ensureChangelogEntry() {
  if (!existsSync(changelogPath)) fail('缺少 CHANGELOG.md，无法确认当前版本已写入更新日志');
  const changelog = readFileSync(changelogPath, 'utf8');
  const versionEntry = new RegExp(`^## \\[${version.replace(/\./g, '\\.')}\\]`, 'm');
  if (!versionEntry.test(changelog)) {
    fail(`CHANGELOG.md 缺少当前版本条目 ## [${version}]；请先更新更新日志`);
  }
}

if (checkOnly) {
  if (synced !== current) {
    fail(`src/lib/version.ts 与 package.json 不一致。请先运行: pnpm version:sync`);
  }
  if (tauriConfAfter !== tauriConfBefore) {
    fail('src-tauri/tauri.conf.json 与 package.json 版本不一致。请先运行: pnpm version:sync');
  }
  if (cargoAfter !== cargoBefore) {
    fail('src-tauri/Cargo.toml 与 package.json 版本不一致。请先运行: pnpm version:sync');
  }
  if (cargoLockAfter !== cargoLockBefore) {
    fail('src-tauri/Cargo.lock 与 package.json 版本不一致。请先运行: pnpm version:sync');
  }
  ensureChangelogEntry();
  console.log(`[version] 版本一致: ${tag} (Android versionCode ${versionCode})`);
  process.exit(0);
}

if (synced !== current) {
  writeFileSync(versionTsPath, synced, 'utf8');
  console.log(`[version] 已同步 src/lib/version.ts → ${tag} (Android versionCode ${versionCode})`);
} else {
  console.log(`[version] src/lib/version.ts 已是最新: ${tag} (Android versionCode ${versionCode})`);
}

if (tauriConfAfter !== null && tauriConfAfter !== tauriConfBefore) {
  writeFileSync(tauriConfPath, tauriConfAfter, 'utf8');
  console.log(`[version] 已同步 src-tauri/tauri.conf.json → ${version}`);
}
if (cargoAfter !== null && cargoAfter !== cargoBefore) {
  writeFileSync(cargoPath, cargoAfter, 'utf8');
  console.log(`[version] 已同步 src-tauri/Cargo.toml → ${version}`);
}
if (cargoLockAfter !== null && cargoLockAfter !== cargoLockBefore) {
  writeFileSync(cargoLockPath, cargoLockAfter, 'utf8');
  console.log(`[version] 已同步 src-tauri/Cargo.lock → ${version}`);
}

if (!tagMode) {
  console.log(`[version] 发布 tag 应为 ${tag}（使用 pnpm version:tag 可自动创建）`);
  process.exit(0);
}

const status = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' });
if (status.status !== 0) fail(`无法检查 git 状态: ${status.stderr || status.stdout || 'git 不可用'}`);
if (status.stdout.trim()) {
  fail('工作区有未提交改动。请先提交版本同步结果，再运行 pnpm version:tag');
}
ensureChangelogEntry();
const existing = spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`], { cwd: root, encoding: 'utf8' });
if (existing.status === 0) fail(`tag ${tag} 已存在，请先提升 package.json 版本`);
const created = spawnSync('git', ['tag', tag], { cwd: root, encoding: 'utf8' });
if (created.status !== 0) fail(`创建 tag ${tag} 失败: ${created.stderr || created.stdout}`);
console.log(`[version] 已创建 tag ${tag}；推送: git push origin ${tag}`);
