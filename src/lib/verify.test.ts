import { describe, expect, it } from 'vitest';
import { findChecksumSibling, normalizeDigest, parseChecksumFile, sha256Hex, verifyDigest } from './verify';

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const OTHER = 'a'.repeat(64);

describe('digest verification', () => {
  it('normalizes digests', () => {
    expect(normalizeDigest(`sha256:${EMPTY_SHA256}`)).toBe(EMPTY_SHA256);
    expect(normalizeDigest(`0x${EMPTY_SHA256.toUpperCase()}`)).toBe(EMPTY_SHA256);
    expect(normalizeDigest(undefined)).toBe('');
  });

  it('verifies match, mismatch and bad input', () => {
    expect(verifyDigest(EMPTY_SHA256, EMPTY_SHA256).pass).toBe(true);
    const mismatch = verifyDigest(EMPTY_SHA256, OTHER);
    expect(mismatch.pass).toBe(false);
    expect(mismatch.reason).toContain('不一致');
    expect(verifyDigest('', EMPTY_SHA256).reason).toBe('无预期摘要');
    expect(verifyDigest('abc', EMPTY_SHA256).reason).toBe('预期摘要格式无效');
  });

  it('hashes bytes with sha256', async () => {
    expect(await sha256Hex(new Uint8Array())).toBe(EMPTY_SHA256);
  });

  it('parses GNU, BSD and plain checksum files', () => {
    expect(parseChecksumFile(`${OTHER}  v2rayN-windows-64.zip\n${EMPTY_SHA256}  other.zip`, 'v2rayN-windows-64.zip')).toBe(OTHER);
    expect(parseChecksumFile(`SHA256 (file.zip) = ${EMPTY_SHA256}`, 'file.zip')).toBe(EMPTY_SHA256);
    expect(parseChecksumFile(`${OTHER} *file.zip`, 'file.zip')).toBe(OTHER);
    expect(parseChecksumFile(EMPTY_SHA256)).toBe(EMPTY_SHA256);
    expect(parseChecksumFile('no digest here')).toBeNull();
  });

  it('finds checksum sibling asset', () => {
    const assets = [{ name: 'v2rayN-windows-64.zip' }, { name: 'v2rayN-windows-64.zip.sha256' }];
    expect(findChecksumSibling('v2rayN-windows-64.zip', assets)?.name).toBe('v2rayN-windows-64.zip.sha256');
    expect(findChecksumSibling('missing.zip', assets)?.name).toBe('v2rayN-windows-64.zip.sha256');
    expect(findChecksumSibling('missing.zip', [{ name: 'a.zip' }])).toBeNull();
  });
});
