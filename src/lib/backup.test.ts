import { describe, expect, it } from 'vitest';
import {
  backupFileName,
  exportBackupJson,
  mergeBackupData,
  parseBackupJson,
  stripSettingsSecrets,
} from './backup';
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
  { id: 'github:c/d', host: 'github', owner: 'c', name: 'd', icon: 'package', avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4', homepage: 'https://c.github.io/d/', trackedTag: 'v2.0.0', latestTag: 'v2.0.0', hasUpdate: false, addedAt: 1 },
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

  it('parses an exported backup without returning settings', () => {
    const text = exportBackupJson({ settings, favorites, subscriptions });
    const parsed = parseBackupJson(text);
    expect(parsed.favorites).toEqual(favorites);
    expect(parsed.subscriptions).toEqual(subscriptions);
    expect('settings' in parsed).toBe(false);
  });

  it('rejects invalid or unsupported backup files', () => {
    expect(() => parseBackupJson('not json')).toThrow('文件不是有效的 JSON');
    expect(() => parseBackupJson('{}')).toThrow('不是 GH Release Downloader 的本地备份文件');
    expect(() => parseBackupJson(JSON.stringify({
      format: 'ghrd-backup',
      version: 99,
      favorites: [],
      subscriptions: [],
    }))).toThrow('不支持的备份版本');
    expect(() => parseBackupJson(JSON.stringify({
      format: 'ghrd-backup',
      version: 1,
      settings: {},
    }))).toThrow('备份中没有收藏或订阅数据');
  });

  it('merges new items and deduplicates repositories already present locally', () => {
    const result = mergeBackupData({ favorites, subscriptions }, {
      favorites: [
        { ...favorites[0], version: 'v9.9.9' },
        { ...favorites[0], owner: 'A', name: 'B' },
        {
          id: 'gitee:x/y',
          host: 'gitee',
          owner: 'x',
          name: 'y',
          version: 'v3.0.0',
          platforms: '多平台',
          icon: 'package',
          addedAt: 2,
        },
        { host: 'other', owner: 'bad', name: 'item' },
      ],
      subscriptions: [
        { ...subscriptions[0], trackedTag: 'v9.0.0', latestTag: 'v9.0.0' },
        { ...subscriptions[0], owner: 'C', name: 'D' },
        {
          id: 'gitee:x/y',
          host: 'gitee',
          owner: 'x',
          name: 'y',
          icon: 'package',
          trackedTag: 'v1.0.0',
          latestTag: 'v1.1.0',
          hasUpdate: true,
          addedAt: 2,
        },
        { host: 'other', owner: 'bad', name: 'item' },
      ],
    });

    expect(result.addedFavorites).toBe(1);
    expect(result.skippedFavorites).toBe(3);
    expect(result.addedSubscriptions).toBe(1);
    expect(result.skippedSubscriptions).toBe(3);
    expect(result.favorites).toHaveLength(2);
    expect(result.subscriptions).toHaveLength(2);
    expect(result.favorites[0]).toEqual(favorites[0]);
    expect(result.subscriptions[0]).toEqual(subscriptions[0]);
    expect(result.favorites[1].id).toBe('gitee:x/y');
    expect(result.subscriptions[1].id).toBe('gitee:x/y');
    expect(result.subscriptions[1].hasUpdate).toBe(true);
  });
});
