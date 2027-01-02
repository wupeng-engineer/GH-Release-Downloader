import { describe, expect, it } from 'vitest';
import { normalizeAvatarUrl } from './platform';

describe('normalizeAvatarUrl', () => {
  it('keeps safe HTTPS avatar URLs', () => {
    expect(normalizeAvatarUrl('https://avatars.githubusercontent.com/u/1?v=4'))
      .toBe('https://avatars.githubusercontent.com/u/1?v=4');
  });

  it('rejects unsafe or malformed URLs', () => {
    expect(normalizeAvatarUrl('http://avatars.githubusercontent.com/u/1')).toBeUndefined();
    expect(normalizeAvatarUrl('javascript:alert(1)')).toBeUndefined();
    expect(normalizeAvatarUrl('https://user:pass@avatars.githubusercontent.com/u/1')).toBeUndefined();
    expect(normalizeAvatarUrl('not a url')).toBeUndefined();
    expect(normalizeAvatarUrl('')).toBeUndefined();
  });
});
