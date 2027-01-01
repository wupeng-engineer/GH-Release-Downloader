import { describe, expect, it } from 'vitest';
import {
  buildUpdateDownloadUrls,
  compareVersions,
  isNewerVersion,
  normalizeUpdateDigest,
  parseRelease,
  parseVersion,
  selectUpdateAsset,
  updateModeText,
} from './update';
import { DEFAULT_MIRRORS } from './mirror';

const assets = [
  { name: 'GHRD-2.5.0-windows-x64-setup.exe', browser_download_url: 'https://github.com/a/b/releases/download/v2.5.0/setup.exe', size: 100 },
  { name: 'GHRD-2.5.0-windows-x64-portable.exe', browser_download_url: 'https://github.com/a/b/releases/download/v2.5.0/portable.exe', size: 100 },
  { name: 'GHRD-2.5.0-windows-x64.zip', browser_download_url: 'https://github.com/a/b/releases/download/v2.5.0/win.zip', size: 100 },
  { name: 'GHRD-2.5.0-android-release.apk', browser_download_url: 'https://github.com/a/b/releases/download/v2.5.0/app.apk', size: 100 },
  { name: 'latest.yml', browser_download_url: 'https://github.com/a/b/releases/download/v2.5.0/latest.yml', size: 10 },
  { name: 'bad.exe', browser_download_url: 'http://example.com/bad.exe', size: 10 },
];

describe('app update helpers', () => {
  it('parses and compares semantic versions', () => {
    expect(parseVersion('v2.5.0-beta.1')?.prerelease).toBe('beta.1');
    expect(isNewerVersion('2.5.0', '2.4.9')).toBe(true);
    expect(isNewerVersion('v2.5.0', '2.5.0')).toBe(false);
    expect(compareVersions('2.5.0-beta.2', '2.5.0-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('2.5.0-beta.1', '2.5.0')).toBeLessThan(0);
  });

  it('parses releases and filters unsafe or metadata assets', () => {
    const release = parseRelease({
      tag_name: 'v2.5.0',
      name: 'GHRD 2.5.0',
      body: '- 支持应用内更新',
      assets,
    });
    expect(release.version).toBe('2.5.0');
    expect(release.assets.map((asset) => asset.name)).not.toContain('latest.yml');
    expect(release.assets.map((asset) => asset.name)).not.toContain('bad.exe');
    expect(release.notes).toContain('应用内更新');
  });

  it('selects the best installer for each platform', () => {
    const release = parseRelease({ tag_name: 'v2.5.0', assets });
    expect(selectUpdateAsset(release, 'windows', 'incremental')?.name).toBe('GHRD-2.5.0-windows-x64-setup.exe');
    expect(selectUpdateAsset(release, 'windows', 'full')?.name).toBe('GHRD-2.5.0-windows-x64-setup.exe');
    expect(selectUpdateAsset(release, 'windows', 'web')?.name).toBe('GHRD-2.5.0-windows-x64-setup.exe');
    expect(selectUpdateAsset(release, 'android', 'android')?.name).toBe('GHRD-2.5.0-android-release.apk');
    expect(updateModeText('incremental')).toBe('增量更新');
  });

  it('keeps GitHub SHA-256 digests and builds mirror fallback URLs', () => {
    const digest = `sha256:${'a'.repeat(64)}`;
    const release = parseRelease({
      tag_name: 'v3.0.0',
      assets: [{
        name: 'GHRD-3.0.0-windows-x64-setup.exe',
        browser_download_url: 'https://github.com/a/b/releases/download/v3.0.0/GHRD-3.0.0-windows-x64-setup.exe',
        size: 100,
        digest,
      }],
    });
    expect(release.assets[0].digest).toBe(digest);
    expect(normalizeUpdateDigest(`SHA256:${'A'.repeat(64)}`)).toBe(digest);
    expect(normalizeUpdateDigest('md5:abc')).toBeUndefined();

    const url = 'https://github.com/a/b/releases/download/v3.0.0/GHRD-3.0.0-windows-x64-setup.exe';
    const urls = buildUpdateDownloadUrls(url, DEFAULT_MIRRORS, 'auto');
    expect(urls[0]).toBe(`${DEFAULT_MIRRORS[0].prefix}${url}`);
    expect(urls[urls.length - 1]).toBe(url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toHaveLength(DEFAULT_MIRRORS.length);

    const directFirst = buildUpdateDownloadUrls(url, DEFAULT_MIRRORS, 'direct');
    expect(directFirst[0]).toBe(url);
    expect(directFirst[1]).toMatch(/^https:\/\//);
    expect(buildUpdateDownloadUrls(url, DEFAULT_MIRRORS, 'auto', false)).toEqual([url]);
  });
});
