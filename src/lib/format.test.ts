import { describe, expect, it } from 'vitest';
import { formatBytes, formatClock, formatDate, formatNumber, formatSpeed, maskToken, sanitizeFilename, starsText, timeAgo } from './format';

describe('format helpers', () => {
  it('formats byte sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(85.4 * 1024 * 1024)).toBe('85.4 MB');
    expect(formatBytes(-1)).toBe('—');
  });

  it('formats stars and numbers', () => {
    expect(starsText(82400)).toBe('82.4k');
    expect(starsText(999)).toBe('999');
    expect(formatNumber(4812)).toBe('4,812');
    expect(formatSpeed(8.3 * 1024 * 1024)).toBe('8.3 MB/s');
  });

  it('formats clocks and relative time', () => {
    expect(formatClock(11)).toBe('00:11');
    expect(formatClock(-1)).toBe('--:--');
    const now = new Date('2026-12-16T12:00:00Z').getTime();
    expect(timeAgo(new Date(now - 2 * 60 * 60 * 1000).toISOString(), now)).toBe('2 小时前');
    expect(timeAgo(new Date(now - 3 * 86400 * 1000).toISOString(), now)).toBe('3 天前');
  });

  it('sanitizes filenames and masks tokens', () => {
    expect(sanitizeFilename('a/b:c*d?.zip')).not.toContain('/');
    expect(sanitizeFilename('a/b:c*d?.zip')).not.toContain(':');
    expect(maskToken('ghp_1234567890abcdef')).toContain('•');
    expect(formatDate('2026-12-14T00:00:00Z')).toMatch(/^2026-12-1[34]$/);
  });
});
