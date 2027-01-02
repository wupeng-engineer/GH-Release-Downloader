import { describe, expect, it } from 'vitest';
import { repoIconUrls } from './repoIcon';

describe('repository app icon candidates', () => {
  it('uses an owner GitHub Pages site icon before other fallbacks', () => {
    const urls = repoIconUrls(
      'wupeng-engineer',
      'GH-Release-Downloader',
      'https://wupeng-engineer.github.io/GH-Release-Downloader/',
    );
    expect(urls[0]).toBe('https://wupeng-engineer.github.io/GH-Release-Downloader/favicon.svg');
    expect(urls).toContain('https://wupeng-engineer.github.io/GH-Release-Downloader/assets/app-icon.png');
  });

  it('ignores a homepage that belongs to an unrelated third-party store', () => {
    expect(repoIconUrls(
      'Termux',
      'termux-app',
      'https://f-droid.org/en/packages/com.termux',
    )).toEqual([]);
  });

  it('accepts a project domain that contains the owner or repository name', () => {
    const urls = repoIconUrls('Termux', 'termux-app', 'https://termux.dev/');
    expect(urls[0]).toBe('https://termux.dev/favicon.svg');
  });
});
