import { describe, expect, it } from 'vitest';
import { backupFileName, exportBackupJson, stripSettingsSecrets } from './backup';
import { APP_VERSION } from './version';
import type { Favorite, Settings, Subscription } from './types';

const settings = {
  githubToken: 'ghp_github_secret',
  giteeToken: 'gitee_secret',
  webdavPassword: 'webdav_secret',
  webdavUrl: 'https://dav.example.com/',
  webdavUser: 'alice',
  downloadDir: '/home/alice/Downloads/GHReleaseDownloader',
  theme: 'dark',
  mirrors: [],
} as unknown as Settings;

const favorites = [
  { id: 'github:a/b', host: 'github', owner: 'a', name: 'b', version: 'v1.0.0', platforms: 'Windows', icon: 'package', addedAt: 1 },
] as unknown as Favorite[];

const subscriptions = [
  { id: 'github:c/d', host: 'github', owner: 'c', name: 'd', icon: 'package', trackedTag: 'v2.0.0', latestTag: 'v2.0.0', hasUpdate: false, addedAt: 1 },
] as unknown as Subscription[];

describe('local JSON backup', () => {
  it('exports settings, favorites and subscriptions without credentials', () => {
    const now = new Date('2026-12-29T08:09:00.000Z');
    const text = exportBackupJson({ settings, favorites, subscriptions }, now);
    const parsed = JSON.parse(text);

    expect(parsed.format).toBe('ghrd-backup');
    expect(parsed.version).toBe(1);
    expect(parsed.appVersion).toBe(APP_VERSION);
    expect(parsed.exportedAt).toBe(now.toISOString());
    expect(parsed.settings.downloadDir).toBe(settings.downloadDir);
    expect(parsed.settings.webdavUrl).toBe(settings.webdavUrl);
    expect(parsed.favorites).toEqual(favorites);
    expect(parsed.subscriptions).toEqual(subscriptions);

    expect(parsed.settings.githubToken).toBeUndefined();
    expect(parsed.settings.giteeToken).toBeUndefined();
    expect(parsed.settings.webdavPassword).toBeUndefined();
    expect(text).not.toContain('ghp_github_secret');
    expect(text).not.toContain('gitee_secret');
    expect(text).not.toContain('webdav_secret');
  });

  it('does not mutate the source settings', () => {
    const before = { ...settings };
    stripSettingsSecrets(settings);
    expect(settings).toEqual(before);
  });

  it('builds a timestamped backup file name', () => {
    expect(backupFileName(new Date(2026, 11, 29, 8, 9))).toBe('ghrd-backup-20261229-0809.json');
  });
});
