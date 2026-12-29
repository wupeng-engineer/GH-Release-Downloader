import type { Favorite, Settings, Subscription } from './types';
import { APP_VERSION } from './version';

export const BACKUP_FORMAT = 'ghrd-backup';
export const BACKUP_VERSION = 1;

export type BackupSettings = Omit<Settings, 'githubToken' | 'giteeToken' | 'webdavPassword'>;

export interface BackupSource {
  settings: Settings;
  favorites: Favorite[];
  subscriptions: Subscription[];
}

/** Remove credentials before the configuration leaves the app (local file or future WebDAV sync). */
export function stripSettingsSecrets(settings: Settings): BackupSettings {
  const {
    githubToken: _githubToken,
    giteeToken: _giteeToken,
    webdavPassword: _webdavPassword,
    ...rest
  } = settings;
  return rest;
}

export function exportBackupJson(source: BackupSource, now: Date = new Date()): string {
  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      appVersion: APP_VERSION,
      exportedAt: now.toISOString(),
      help: 'settings 为应用配置，已排除 GitHub / Gitee 令牌与 WebDAV 密码；favorites 与 subscriptions 为本地收藏与订阅。',
      settings: stripSettingsSecrets(source.settings),
      favorites: source.favorites,
      subscriptions: source.subscriptions,
    },
    null,
    2,
  );
}

export function backupFileName(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `ghrd-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}
