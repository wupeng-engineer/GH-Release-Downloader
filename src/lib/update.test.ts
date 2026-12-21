import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  isNewerVersion,
  parseRelease,
  parseVersion,
  selectUpdateAsset,
  updateModeText,
} from './update';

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
});
