#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = String(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version || '').trim();
const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
const debArch = arch === 'arm64' ? 'arm64' : 'amd64';

function fail(message) {
  console.error(`[linux] ${message}`);
  process.exit(1);
}

if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`package.json version 无效: "${version}"`);

const bundleDir = path.join(root, 'src-tauri', 'target', 'release', 'bundle', 'deb');
if (!existsSync(bundleDir)) fail('缺少 Tauri Linux deb 构建产物，请先运行 pnpm desktop:build');

const debNames = readdirSync(bundleDir).filter(
  (name) => name.endsWith(`_${version}_${debArch}.deb`),
);
if (debNames.length !== 1) {
  fail(
    debNames.length === 0
      ? `未在 ${path.relative(root, bundleDir)} 中找到 ${version} ${debArch} 的 deb 包`
      : `找到多个 ${version} ${debArch} 的 deb 包: ${debNames.join(', ')}`,
  );
}
const debName = debNames[0];
const debPath = path.join(bundleDir, debName);
const control = spawnSync('dpkg-deb', ['-f', debPath, 'Version'], { encoding: 'utf8' });
if (control.status !== 0) {
  fail(`无法读取 deb 版本信息: ${(control.stderr || control.stdout || '').trim()}`);
}
if (control.stdout.trim() !== version) {
  fail(`deb control Version 为 ${control.stdout.trim()}，与 package.json 的 ${version} 不一致`);
}

const releaseDir = path.join(root, 'release', 'linux');
mkdirSync(releaseDir, { recursive: true });
for (const entry of readdirSync(releaseDir)) {
  if (entry === `GHRD-${version}-linux-${arch}.deb`) rmSync(path.join(releaseDir, entry), { force: true });
}

const target = path.join(releaseDir, `GHRD-${version}-linux-${arch}.deb`);
copyFileSync(path.join(bundleDir, debName), target);
console.log(`[linux] DEB: ${path.relative(root, target)}`);
