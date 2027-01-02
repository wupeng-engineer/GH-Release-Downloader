import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = String(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version || '').trim();

function fail(message) {
  console.error(`[desktop] ${message}`);
  process.exit(1);
}

if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`package.json version 无效: "${version}"`);

const targetDir = path.join(root, 'src-tauri', 'target', 'release');
const setupDir = path.join(targetDir, 'bundle', 'nsis');
const releaseDir = path.join(root, 'release', 'desktop');
const baseName = `GHRD-${version}-windows-x64`;

if (!existsSync(setupDir)) fail('缺少 Tauri NSIS 构建产物，请先运行 pnpm desktop:build');
const setupNames = readdirSync(setupDir).filter(
  (name) => /-setup\.exe$/i.test(name) && name.includes(`_${version}_`),
);
if (setupNames.length !== 1) {
  fail(
    setupNames.length === 0
      ? `未在 src-tauri/target/release/bundle/nsis 中找到版本 ${version} 的安装包`
      : `找到多个版本 ${version} 的安装包: ${setupNames.join(', ')}`,
  );
}
const setupName = setupNames[0];

const appExe = path.join(targetDir, 'ghrd.exe');
if (!existsSync(appExe)) fail('未找到桌面可执行文件 src-tauri/target/release/ghrd.exe');

mkdirSync(releaseDir, { recursive: true });
for (const entry of readdirSync(releaseDir)) {
  if (/^GHRD-.*-windows-x64(?:-[^/]+)?\.(exe|zip)$/i.test(entry)) {
    rmSync(path.join(releaseDir, entry), { force: true });
  }
}

const targetSetup = path.join(releaseDir, `${baseName}-setup.exe`);
// 便携版与 ZIP 使用同一个 Tauri 可执行文件（需要系统已安装 WebView2 运行时）。
const targetPortable = path.join(releaseDir, `${baseName}-portable.exe`);
const targetZip = path.join(releaseDir, `${baseName}.zip`);
copyFileSync(path.join(setupDir, setupName), targetSetup);
copyFileSync(appExe, targetPortable);

const stageDir = path.join(releaseDir, 'zip-stage');
rmSync(stageDir, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });
copyFileSync(appExe, path.join(stageDir, 'GH Release Downloader.exe'));
copyFileSync(path.join(root, 'LICENSE'), path.join(stageDir, 'LICENSE'));
copyFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(stageDir, 'THIRD_PARTY_NOTICES.md'));
copyFileSync(path.join(root, 'RUST_THIRD_PARTY_NOTICES.md'), path.join(stageDir, 'RUST_THIRD_PARTY_NOTICES.md'));

const zipResult = process.platform === 'win32'
  ? spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$ErrorActionPreference='Stop'; Compress-Archive -Path (Join-Path $env:GHRD_STAGE '*') -DestinationPath $env:GHRD_ZIP -Force",
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, GHRD_STAGE: stageDir, GHRD_ZIP: targetZip },
    },
  )
  : spawnSync('zip', ['-r', '-q', targetZip, '.'], { cwd: stageDir, stdio: 'inherit' });
rmSync(stageDir, { recursive: true, force: true });
if (zipResult.status !== 0) fail('创建 ZIP 压缩包失败（Windows 需要 PowerShell，其他系统需要 zip 命令）');

console.log('[desktop] 产物：');
for (const file of [targetSetup, targetPortable, targetZip]) {
  const size = statSync(file).size;
  console.log(`  - ${path.relative(root, file)} (${(size / 1024 / 1024).toFixed(1)} MB)`);
}
