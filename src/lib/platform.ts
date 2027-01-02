import type { AccountPlatform, Asset, Platform, Repo, Release } from './types';
import { starsText } from './format';

export const PLATFORMS: AccountPlatform[] = ['all', 'windows', 'macos', 'linux', 'android'];

export const PLATFORM_LABELS: Record<Platform, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  android: 'Android',
  ios: 'iOS',
  source: '源码包',
  checksum: '校验文件',
  other: '其他',
};

const CHECKSUM_RE = /(\.sha(1|256|512|384)?$|\.asc$|\.sig$|\.md5$|checksums?|SHA256SUMS|SHA512SUMS)/i;
const SOURCE_RE = /(source\s*code|\.src\.|[-_.]src\.(zip|tar|tgz)$)/i;

export function inferPlatform(name: string): Platform {
  const lower = name.toLowerCase();
  if (CHECKSUM_RE.test(name) || CHECKSUM_RE.test(lower)) return 'checksum';
  if (SOURCE_RE.test(lower)) return 'source';
  if (/(android|apk|aab|arm64-v8a|armeabi|arm-v8a|universal\.apk)/.test(lower)) return 'android';
  if (/(ios|iphone|ipad|\.ipa$)/.test(lower)) return 'ios';
  if (/(macos|mac os|darwin|osx|\.dmg$|\.pkg$|apple|universal)/.test(lower)) return 'macos';
  if (/(windows|win32|win64|win-x|win_|[-_.]win[-_.]|\.exe$|\.msi$|portable)/.test(lower)) return 'windows';
  if (/(linux|ubuntu|debian|fedora|\.deb$|\.rpm$|appimage|x86_64|amd64|aarch64|armv7|musl|\.tar\.(gz|xz)$|\.tgz$)/.test(lower)) {
    return 'linux';
  }
  return 'other';
}

export function platformLabel(platform: Platform): string {
  return PLATFORM_LABELS[platform];
}

export function assetPlatformLabel(name: string, platform: Platform): string {
  if (platform === 'checksum') return '校验文件';
  if (platform === 'source') return '源码包';
  const lower = name.toLowerCase();
  if (platform === 'windows') {
    if (/arm64|aarch64/.test(lower)) return 'Windows arm64';
    if (/x86|32/.test(lower) && !/x64|x86_64|amd64|64/.test(lower)) return 'Windows x86';
    return 'Windows x64';
  }
  if (platform === 'macos') {
    if (/arm64|aarch64|apple/.test(lower)) return 'macOS arm64';
    if (/x64|intel/.test(lower)) return 'macOS x64';
    return 'macOS universal';
  }
  if (platform === 'linux') {
    if (/arm64|aarch64/.test(lower)) return 'Linux arm64';
    if (/armv7|armhf/.test(lower)) return 'Linux armv7';
    return 'Linux x64';
  }
  if (platform === 'android') {
    if (/arm64|aarch64|v8a/.test(lower)) return 'Android arm64';
    if (/armeabi|armv7/.test(lower)) return 'Android armv7';
    if (/universal/.test(lower)) return 'Android universal';
    return 'Android';
  }
  if (platform === 'ios') return 'iOS';
  return '其他';
}

export function platformFromAccount(value: AccountPlatform): Platform | null {
  if (value === 'all') return null;
  return value;
}

export function assetsForPlatform(assets: Asset[], filter: AccountPlatform): Asset[] {
  const platform = platformFromAccount(filter);
  if (!platform) return assets;
  return assets.filter((a) => a.platform === platform);
}

/** Sort assets so the preferred platform appears first while keeping original order otherwise. */
export function sortAssetsForPlatform(assets: Asset[], preferred: Platform | null): Asset[] {
  if (!preferred) return assets;
  const priority = (a: Asset): number => {
    if (a.kind === 'checksum') return 3;
    if (a.kind === 'source') return 2;
    if (a.platform === preferred) return 0;
    return 1;
  };
  return assets
    .map((asset, index) => ({ asset, index, p: priority(asset) }))
    .sort((a, b) => a.p - b.p || a.index - b.index)
    .map((x) => x.asset);
}

export function inferAssetKind(name: string, platform: Platform): Asset['kind'] {
  if (platform === 'checksum') return 'checksum';
  if (platform === 'source') return 'source';
  if (/\.(zip|7z|rar|tar|gz|xz|bz2|apk|exe|msi|dmg|pkg|deb|rpm|appimage|ipa|bin|jar|whl)$/i.test(name)) return 'main';
  return 'other';
}

const CHECKSUM_NAME_RE = /(sha256|checksum)/i;

export function looksLikeChecksum(name: string): boolean {
  return CHECKSUM_NAME_RE.test(name) || /\.(sha\d+|md5|sig|asc)$/i.test(name);
}

export function assetIcon(asset: Pick<Asset, 'name' | 'platform' | 'kind'>): string {
  if (asset.kind === 'checksum') return 'checksum';
  if (asset.kind === 'source') return 'file-code';
  switch (asset.platform) {
    case 'windows':
    case 'macos':
    case 'linux':
      return 'device-desktop';
    case 'android':
    case 'ios':
      return 'device-mobile';
    default:
      return 'package';
  }
}

export function iconForRepo(name: string, platforms: AccountPlatform[]): string {
  const lower = name.toLowerCase();
  if (lower.includes('termux') || lower.includes('fairmail') || platforms.length === 1 && platforms[0] === 'android') {
    return 'device-mobile';
  }
  if (lower.includes('xray') || lower.includes('core') || lower.includes('server')) return 'server';
  if (lower.includes('kotlinx') || lower.includes('coroutine') || lower.includes('serialization')) return 'refresh';
  if (lower.includes('weekly') || lower.includes('awesome')) return 'calendar-week';
  if (lower.includes('bun') || lower.includes('terminal')) return 'terminal';
  if (lower.includes('shields') || lower.includes('email')) return 'mail';
  if (lower.includes('ghproxy') || lower.includes('mirror')) return 'cloud-download';
  return 'device-desktop';
}

export function repoPlatformsFromAssets(releases: Release[]): AccountPlatform[] {
  const set = new Set<AccountPlatform>();
  for (const release of releases) {
    for (const asset of release.assets) {
      if (asset.platform === 'windows' || asset.platform === 'macos' || asset.platform === 'linux' || asset.platform === 'android') {
        set.add(asset.platform);
      }
    }
  }
  return PLATFORMS.filter((p) => p === 'all' || set.has(p));
}

export function platformSummary(platforms: AccountPlatform[]): string {
  const list = platforms.filter((p) => p !== 'all');
  if (list.length === 0) return '多平台';
  if (list.length >= 3 || (list.includes('windows') && list.includes('android'))) return '多平台';
  return list.map((p) => PLATFORM_LABELS[p]).join(' · ');
}

export function repoFromMeta(meta: {
  host: Repo['host'];
  owner: string;
  name: string;
  desc?: string | null;
  stars?: number;
  language?: string | null;
  license?: string | { spdx_id?: string | null } | null;
  defaultBranch?: string;
  updatedAt?: string;
  topics?: string[];
  htmlUrl?: string;
  homepage?: string;
  avatarUrl?: string;
}): Repo {
  const stars = meta.stars ?? 0;
  const license =
    typeof meta.license === 'string'
      ? meta.license
      : meta.license && (meta.license as { spdx_id?: string | null }).spdx_id
        ? String((meta.license as { spdx_id?: string | null }).spdx_id)
        : '未标注';
  return {
    id: `${meta.host}:${meta.owner}/${meta.name}`.toLowerCase(),
    host: meta.host,
    owner: meta.owner,
    name: meta.name,
    fullName: `${meta.owner}/${meta.name}`,
    desc: meta.desc || '暂无描述',
    stars,
    starsText: starsText(stars),
    language: meta.language || '—',
    license: license || '未标注',
    defaultBranch: meta.defaultBranch || 'main',
    updatedAt: meta.updatedAt || new Date().toISOString(),
    topics: meta.topics || [],
    htmlUrl: meta.htmlUrl || (meta.host === 'gitee' ? `https://gitee.com/${meta.owner}/${meta.name}` : `https://github.com/${meta.owner}/${meta.name}`),
    homepage: meta.homepage?.trim() || undefined,
    latestVersion: '—',
    platforms: ['all'],
    platformText: '多平台',
    icon: iconForRepo(meta.name, ['all']),
    avatar: initials(meta.name),
    avatarUrl: normalizeAvatarUrl(meta.avatarUrl),
  };
}

export function initials(name: string): string {
  const clean = name.replace(/[^A-Za-z0-9]+/g, ' ').trim();
  if (!clean) return 'GH';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

/** Avatars are only loaded from HTTPS; invalid or unsafe values fall back to the local glyph. */
export function normalizeAvatarUrl(raw: string | null | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

/** Resolve when a platform label matches an account platform chip. */
export function platformMatches(platform: Platform, filter: AccountPlatform): boolean {
  if (filter === 'all') return platform === 'windows' || platform === 'macos' || platform === 'linux' || platform === 'android';
  return platform === filter;
}
