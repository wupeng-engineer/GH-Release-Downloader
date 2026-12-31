import changelogRaw from '../../CHANGELOG.md?raw';

/** Keep the changelog source in the bundle so About works offline. */
export const APP_CHANGELOG_MARKDOWN = changelogRaw.replace(/^#\s+更新日志\s*\r?\n+/, '');
