import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const isWindows = process.platform === 'win32';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: isWindows,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('pnpm', ['build']);
run('pnpm', ['exec', 'cap', 'sync', 'android']);

const androidDir = path.join(root, 'android');
if (isWindows) {
  run('gradlew.bat', ['assembleRelease'], { cwd: androidDir, shell: true });
} else {
  run('bash', [path.join(androidDir, 'gradlew'), 'assembleRelease'], { cwd: androidDir });
}

const apkSource = path.join(
  root,
  'android',
  'app',
  'build',
  'outputs',
  'apk',
  'release',
  'app-release.apk',
);
if (!existsSync(apkSource)) {
  console.error(`[android] APK not found: ${apkSource}`);
  process.exit(1);
}

const outDir = path.join(root, 'release', 'android');
mkdirSync(outDir, { recursive: true });
for (const entry of readdirSync(outDir)) {
  if (/^GHRD-.*-android-release\.apk$/i.test(entry)) {
    rmSync(path.join(outDir, entry), { force: true });
  }
}
const outFile = path.join(outDir, `GHRD-${pkg.version}-android-release.apk`);
cpSync(apkSource, outFile);
console.log(`[android] APK: ${path.relative(root, outFile)}`);
