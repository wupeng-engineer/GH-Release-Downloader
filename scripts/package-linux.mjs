#!/usr/bin/env node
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

const debName = readdirSync(bundleDir).find((name) => name.endsWith(`_${debArch}.deb`));
if (!debName) fail(`未在 ${path.relative(root, bundleDir)} 中找到 ${debArch} 的 deb 包`);

const releaseDir = path.join(root, 'release', 'linux');
mkdirSync(releaseDir, { recursive: true });
for (const entry of readdirSync(releaseDir)) {
  if (entry === `GHRD-${version}-linux-${arch}.deb`) rmSync(path.join(releaseDir, entry), { force: true });
}

const target = path.join(releaseDir, `GHRD-${version}-linux-${arch}.deb`);
copyFileSync(path.join(bundleDir, debName), target);
console.log(`[linux] DEB: ${path.relative(root, target)}`);
