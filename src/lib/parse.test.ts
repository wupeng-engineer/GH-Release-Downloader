import { describe, expect, it } from 'vitest';
import { buildGiteeQuery, buildGithubQuery, isRepoInput, parseRepoInput, planSearch, splitRepoPath } from './parse';

describe('parseRepoInput', () => {
  it('parses github / gitee urls', () => {
    expect(parseRepoInput('https://github.com/2dust/v2rayN/releases', 'gitee')).toEqual({ kind: 'repo', host: 'github', owner: '2dust', name: 'v2rayN' });
    expect(parseRepoInput('gitee.com/microsoft/PowerToys', 'github')).toEqual({ kind: 'repo', host: 'gitee', owner: 'microsoft', name: 'PowerToys' });
    expect(parseRepoInput('https://www.github.com/termux/termux-app.git', 'github')).toEqual({ kind: 'repo', host: 'github', owner: 'termux', name: 'termux-app' });
  });

  it('parses owner/repo shorthand on the active host', () => {
    expect(parseRepoInput('  oven-sh/bun  ', 'gitee')).toEqual({ kind: 'repo', host: 'gitee', owner: 'oven-sh', name: 'bun' });
    expect(isRepoInput('owner/repo', 'github')).toBe(true);
    expect(isRepoInput('two words', 'github')).toBe(false);
  });

  it('falls back to keyword search', () => {
    expect(parseRepoInput('xray core', 'github', 'repo')).toEqual({ kind: 'search', host: 'github', query: 'xray core', scope: 'repo' });
    expect(parseRepoInput('', 'github', 'content')).toEqual({ kind: 'search', host: 'github', query: '', scope: 'content' });
  });
});

describe('search query builders', () => {
  it('adds scope qualifiers', () => {
    expect(buildGithubQuery('v2ray', 'repo')).toBe('v2ray in:name');
    expect(buildGithubQuery('2dust', 'user')).toBe('user:2dust');
    expect(buildGithubQuery('xray', 'content')).toBe('xray in:readme');
    expect(buildGithubQuery('xray', 'all')).toBe('xray');
    expect(buildGiteeQuery('v2ray', 'repo')).toBe('v2ray in:name');
    expect(buildGithubQuery('   ', 'repo')).toBe('');
  });
});

describe('splitRepoPath', () => {
  it('rejects invalid names', () => {
    expect(splitRepoPath('onlyone')).toBeNull();
    expect(splitRepoPath('-bad/repo')).toBeNull();
    expect(splitRepoPath('owner/')).toBeNull();
  });
});

describe('planSearch', () => {
  it('opens a repo directly only for scope=all without forceKeyword', () => {
    expect(planSearch('2dust/v2rayN', 'github', 'all', false)).toEqual({ kind: 'open-repo', host: 'github', owner: '2dust', name: 'v2rayN' });
    expect(planSearch('2dust/v2rayN', 'github', 'all', true)).toEqual({ kind: 'search', query: 'v2rayN', scope: 'all' });
  });

  it('searches by the selected dimension instead of navigating', () => {
    expect(planSearch('2dust/v2rayN', 'github', 'repo')).toEqual({ kind: 'search', query: 'v2rayN', scope: 'repo' });
    expect(planSearch('2dust/v2rayN', 'github', 'user')).toEqual({ kind: 'search', query: '2dust', scope: 'user' });
    expect(planSearch('2dust/v2rayN', 'github', 'content')).toEqual({ kind: 'search', query: 'v2rayN', scope: 'content' });
    expect(planSearch('https://github.com/2dust/v2rayN', 'github', 'user')).toEqual({ kind: 'search', query: '2dust', scope: 'user' });
  });

  it('keeps plain keywords intact for every dimension', () => {
    expect(planSearch('xray core', 'github', 'repo')).toEqual({ kind: 'search', query: 'xray core', scope: 'repo' });
    expect(planSearch('2dust', 'github', 'user')).toEqual({ kind: 'search', query: '2dust', scope: 'user' });
    expect(planSearch('', 'github', 'content')).toEqual({ kind: 'search', query: '', scope: 'content' });
  });
});
