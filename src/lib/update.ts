import { requestJson } from '../api/http';
import { buildRouteOrder, rewriteUrl } from './mirror';
import type { AppUpdateAsset, AppUpdateRelease, Mirror, MirrorId } from './types';
import { APP_RELEASE_API_URL, APP_VERSION } from './version';

export type UpdatePlatform = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'web';

interface RawGithubRelease {
  tag_name?: string;
  name?: string;
  body?: string | null;
  published_at?: string;
  html_url?: string;
  prerelease?: boolean;
  draft?: boolean;
  assets?: Array<{
    name?: string;
    browser_download_url?: string;
    size?: number;
    digest?: string;
  }>;
}

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
}

export function normalizeTagVersion(tag: string): string {
  return tag.trim().replace(/^v/i, '');
}

export function parseVersion(value: string): ParsedVersion | null {
  const match = normalizeTagVersion(value).match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/);
  if (!match) return null;
  return {
    major: Number(match[1] || 0),
    minor: Number(match[2] || 0),
    patch: Number(match[3] || 0),
    prerelease: match[4] || '',
  };
}

function comparePrerelease(a: string, b: string): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const left = a.split('.');
  const right = b.split('.');
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const l = left[i];
    const r = right[i];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    if (l === r) continue;
    const ln = /^\d+$/.test(l) ? Number(l) : null;
    const rn = /^\d+$/.test(r) ? Number(r) : null;
    if (ln !== null && rn !== null) return ln - rn;
    if (ln !== null) return -1;
    if (rn !== null) return 1;
    return l < r ? -1 : 1;
  }
  return 0;
}

export function compareVersions(a: string, b: string): number {
  const av = parseVersion(a);
  const bv = parseVersion(b);
  if (!av && !bv) return 0;
  if (!av) return -1;
  if (!bv) return 1;
  if (av.major !== bv.major) return av.major - bv.major;
  if (av.minor !== bv.minor) return av.minor - bv.minor;
  if (av.patch !== bv.patch) return av.patch - bv.patch;
  return comparePrerelease(av.prerelease, bv.prerelease);
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0;
}

function cleanAssetName(name: string): boolean {
  return !/(\.blockmap|\.yml|\.yaml|\.sha256|SHA256SUMS|\.sig)$/i.test(name);
}

export function normalizeUpdateDigest(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim().toLowerCase();
  return /^sha256:[0-9a-f]{64}$/.test(value) ? value : undefined;
}

export function parseRelease(raw: RawGithubRelease): AppUpdateRelease {
  const tag = String(raw.tag_name || raw.name || '').trim();
  const version = normalizeTagVersion(tag || raw.name || '0.0.0');
  const assets: AppUpdateAsset[] = (raw.assets || [])
    .map((asset) => ({
      name: String(asset.name || '').trim(),
      url: String(asset.browser_download_url || '').trim(),
      size: Number(asset.size || 0),
      digest: normalizeUpdateDigest(asset.digest),
    }))
    .filter((asset) => asset.name && /^https:\/\//i.test(asset.url) && cleanAssetName(asset.name));
  return {
    tag,
    version,
    title: String(raw.name || tag || version),
    notes: String(raw.body || '').trim() || '该版本未附带更新说明。',
    publishedAt: String(raw.published_at || ''),
    htmlUrl: String(raw.html_url || ''),
    prerelease: Boolean(raw.prerelease),
    assets,
  };
}

/**
 * Mirror sources for the update package in route order. The direct GitHub
 * asset is kept as the final fallback (or first when the user pinned direct).
 */
export function buildUpdateDownloadUrls(
  assetUrl: string,
  mirrors: Mirror[],
  fixedMirror: MirrorId | 'auto' = 'auto',
  allowMirrors = true,
): string[] {
  if (!/^https:\/\//i.test(assetUrl)) return [];
  if (!allowMirrors) return [assetUrl];
  const routes = buildRouteOrder(fixedMirror, mirrors, Math.max(4, mirrors.length));
  const urls: string[] = [];
  for (const mirror of routes) {
    const candidate = mirror.id === 'direct' || !mirror.prefix
      ? assetUrl
      : rewriteUrl(assetUrl, mirror.id, mirrors);
    if (!urls.includes(candidate)) urls.push(candidate);
  }
  if (!urls.includes(assetUrl)) urls.push(assetUrl);
  return urls;
}

export async function fetchLatestAppRelease(options: {
  token?: string;
  signal?: AbortSignal;
} = {}): Promise<AppUpdateRelease> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `GHRD/${APP_VERSION}`,
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const raw = await requestJson<RawGithubRelease>(APP_RELEASE_API_URL, {
    headers,
    signal: options.signal,
    timeoutMs: 20_000,
  });
  if (!raw || typeof raw !== 'object' || !raw.tag_name) {
    throw new Error('更新服务返回了无法解析的版本信息');
  }
  if (raw.draft) throw new Error('未找到已发布的正式版本');
  return parseRelease(raw);
}

function assetScore(asset: AppUpdateAsset, platform: UpdatePlatform, mode: 'incremental' | 'full' | 'web' | 'android'): number {
  const name = asset.name.toLowerCase();
  let score = 0;
  if (platform === 'android') {
    if (!name.endsWith('.apk')) return -100;
    if (name.includes('android')) score += 20;
    return score;
  }
  if (platform === 'windows') {
    if (name.endsWith('.exe')) score += 10;
    else if (name.endsWith('.zip')) score += 4;
    else if (name.endsWith('.msi')) score += 6;
    else return -100;
    if (name.includes('windows') || name.includes('win')) score += 14;
    if (name.includes('x64') || name.includes('amd64')) score += 3;
    if (name.includes('setup') || name.includes('install')) score += mode === 'full' || mode === 'web' ? 8 : 4;
    if (name.includes('portable')) score += mode === 'full' ? 2 : -8;
    return score;
  }
  if (platform === 'macos') {
    if (name.endsWith('.dmg')) score += 10;
    else if (name.endsWith('.zip')) score += 4;
    else return -100;
    if (name.includes('mac') || name.includes('darwin')) score += 10;
    return score;
  }
  if (platform === 'linux') {
    if (name.endsWith('.appimage')) score += 8;
    else if (name.endsWith('.deb')) score += 6;
    else if (name.endsWith('.zip')) score += 2;
    else return -100;
    if (name.includes('linux')) score += 8;
    return score;
  }
  return 0;
}

export function selectUpdateAsset(
  release: AppUpdateRelease,
  platform: UpdatePlatform,
  mode: 'incremental' | 'full' | 'web' | 'android' = 'full',
): AppUpdateAsset | null {
  if (release.assets.length === 0) return null;
  if (platform === 'android') {
    const apk = release.assets.find((asset) => /\.apk$/i.test(asset.name));
    return apk ?? null;
  }
  const ranked = release.assets
    .map((asset, index) => ({ asset, index, score: assetScore(asset, platform, mode) }))
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
  if (ranked.length > 0) return ranked[0].asset;
  if (platform === 'web') {
    return release.assets.find((asset) => /\.(exe|zip|apk|dmg|appimage|deb)$/i.test(asset.name)) ?? null;
  }
  return null;
}

export function updateModeText(mode: 'incremental' | 'full' | 'web' | 'android'): string {
  if (mode === 'incremental') return '增量更新';
  if (mode === 'android') return '完整 APK';
  if (mode === 'web') return '浏览器下载';
  return '完整安装包';
}
