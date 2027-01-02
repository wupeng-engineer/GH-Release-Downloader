import type { AccountPlatform, Asset, Platform, Release } from './types';
import type { RuntimePlatform } from '../platform/bridge';

/**
 * Platform used by one-click subscription downloads.
 * An explicit default platform wins; otherwise follow the device/browser that is running the app.
 */
export function resolveDownloadPlatform(
  preferred: AccountPlatform,
  runtime: RuntimePlatform,
): Platform | null {
  if (preferred !== 'all') return preferred;
  return runtime === 'web' ? null : runtime;
}

function architectureRank(asset: Asset, target: Platform): number {
  const label = `${asset.platformLabel || ''} ${asset.name}`.toLowerCase();
  if (target === 'android') {
    if (/arm64|aarch64|v8a/.test(label)) return 0;
    if (/universal/.test(label)) return 1;
    if (/armeabi|armv7/.test(label)) return 2;
    return 3;
  }
  if (target === 'windows' || target === 'linux') {
    if (/x64|x86_64|amd64/.test(label)) return 0;
    if (/arm64|aarch64/.test(label)) return 1;
    if (/x86(?!_64)|win32|win86|\b32\b/.test(label)) return 2;
    return 3;
  }
  if (target === 'macos') {
    if (/arm64|aarch64|apple/.test(label)) return 0;
    if (/x64|intel/.test(label)) return 1;
    if (/universal/.test(label)) return 2;
    return 3;
  }
  return 0;
}

/**
 * Pick one downloadable asset for a platform. Assets for other platforms, checksum
 * manifests and source archives are never selected.
 */
export function pickAssetForPlatform(release: Release, target: Platform): Asset | null {
  const candidates = release.assets
    .map((asset, index) => ({ asset, index }))
    .filter(({ asset }) => (
      asset.platform === target
      && asset.kind !== 'source'
      && asset.kind !== 'checksum'
    ));
  if (candidates.length === 0) return null;
  const main = candidates.filter(({ asset }) => asset.kind === 'main');
  const pool = main.length > 0 ? main : candidates;
  return pool
    .slice()
    .sort((a, b) => (
      architectureRank(a.asset, target) - architectureRank(b.asset, target)
      || a.index - b.index
    ))[0]?.asset ?? null;
}
