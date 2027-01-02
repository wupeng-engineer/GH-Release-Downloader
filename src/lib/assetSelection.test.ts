import { describe, expect, it } from 'vitest';
import { pickAssetForPlatform, resolveDownloadPlatform } from './assetSelection';
import type { Asset, Release } from './types';

function asset(partial: Partial<Asset> & Pick<Asset, 'id' | 'name' | 'platform' | 'platformLabel' | 'kind'>): Asset {
  return {
    size: 100,
    downloadUrl: `https://example.com/${partial.name}`,
    ...partial,
  };
}

function release(assets: Asset[]): Release {
  return {
    id: 'r1',
    tag: 'v1.0.0',
    name: 'v1.0.0',
    publishedAt: '2027-01-01T00:00:00Z',
    prerelease: false,
    draft: false,
    body: '',
    htmlUrl: 'https://example.com/release',
    assets,
  };
}

describe('subscription download platform', () => {
  it('prefers an explicit default platform, otherwise follows the running device', () => {
    expect(resolveDownloadPlatform('all', 'android')).toBe('android');
    expect(resolveDownloadPlatform('all', 'windows')).toBe('windows');
    expect(resolveDownloadPlatform('all', 'linux')).toBe('linux');
    expect(resolveDownloadPlatform('all', 'web')).toBeNull();
    expect(resolveDownloadPlatform('windows', 'android')).toBe('windows');
  });

  it('picks exactly one Android asset and prefers the modern architecture', () => {
    const picked = pickAssetForPlatform(release([
      asset({ id: 'w', name: 'app-windows.exe', platform: 'windows', platformLabel: 'Windows x64', kind: 'main' }),
      asset({ id: 'a7', name: 'app-armeabi-v7a.apk', platform: 'android', platformLabel: 'Android armv7', kind: 'main' }),
      asset({ id: 'a64', name: 'app-arm64-v8a.apk', platform: 'android', platformLabel: 'Android arm64', kind: 'main' }),
      asset({ id: 'sum', name: 'SHA256SUMS.txt', platform: 'checksum', platformLabel: '校验文件', kind: 'checksum' }),
    ]), 'android');
    expect(picked?.id).toBe('a64');
  });

  it('picks the matching desktop asset and never falls back to another platform', () => {
    const winRelease = release([
      asset({ id: 'wa', name: 'app-windows-arm64.exe', platform: 'windows', platformLabel: 'Windows arm64', kind: 'main' }),
      asset({ id: 'wx', name: 'app-windows-x64.exe', platform: 'windows', platformLabel: 'Windows x64', kind: 'main' }),
      asset({ id: 'mac', name: 'app-macos.dmg', platform: 'macos', platformLabel: 'macOS universal', kind: 'main' }),
    ]);
    expect(pickAssetForPlatform(winRelease, 'windows')?.id).toBe('wx');
    expect(pickAssetForPlatform(winRelease, 'android')).toBeNull();
  });
});
