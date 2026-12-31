import { describe, expect, it } from 'vitest';
import { parseRepoContentLink } from './repoLinks';

const github = { host: 'github' as const, owner: 'acme', name: 'project', branch: 'main' };
const gitee = { host: 'gitee' as const, owner: 'acme', name: 'project', branch: 'master' };

describe('repository content links', () => {
  it('recognizes a GitHub file link and decodes its path', () => {
    expect(parseRepoContentLink(
      'https://github.com/acme/project/blob/main/docs/%E4%BD%BF%E7%94%A8%20%E8%AF%B4%E6%98%8E.md?plain=1#L2',
      github,
    )).toEqual({ kind: 'file', path: 'docs/使用 说明.md' });
  });

  it('recognizes a Gitee file and a directory tree link', () => {
    expect(parseRepoContentLink('https://gitee.com/acme/project/blob/master/README.md', gitee))
      .toEqual({ kind: 'file', path: 'README.md' });
    expect(parseRepoContentLink('https://gitee.com/acme/project/tree/master/docs', gitee))
      .toEqual({ kind: 'dir', path: 'docs' });
  });

  it('supports branch names containing slashes', () => {
    expect(parseRepoContentLink(
      'https://github.com/acme/project/blob/feature/readme/docs/guide.md',
      { ...github, branch: 'feature/readme' },
    )).toEqual({ kind: 'file', path: 'docs/guide.md' });
  });

  it('rejects external repositories, other branches and non-content URLs', () => {
    expect(parseRepoContentLink('https://github.com/other/project/blob/main/README.md', github)).toBeNull();
    expect(parseRepoContentLink('https://github.com/acme/project/blob/dev/README.md', github)).toBeNull();
    expect(parseRepoContentLink('https://github.com/acme/project/issues/1', github)).toBeNull();
    expect(parseRepoContentLink('https://example.com/README.md', github)).toBeNull();
    expect(parseRepoContentLink('#install', github)).toBeNull();
    expect(parseRepoContentLink('mailto:dev@example.com', github)).toBeNull();
  });
});
