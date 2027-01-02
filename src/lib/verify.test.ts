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
    expect(parseChecksumFile(`${OTHER}  dist/file.zip`, 'file.zip')).toBe(OTHER);
    expect(parseChecksumFile(`SHA256 (dist/file.zip) = ${EMPTY_SHA256}`, 'file.zip')).toBe(EMPTY_SHA256);
    expect(parseChecksumFile(EMPTY_SHA256)).toBe(EMPTY_SHA256);
    expect(parseChecksumFile('no digest here')).toBeNull();
    expect(parseChecksumFile(`${EMPTY_SHA256}  file.zip`, 'other.zip')).toBeNull();
  });

  it('ignores non-SHA256 checksum assets and signatures', () => {
    const sha512 = 'a'.repeat(128);
    expect(parseChecksumFile(`${sha512}  file.zip`, 'file.zip')).toBeNull();
    expect(parseChecksumFile(sha512)).toBeNull();
    expect(parseChecksumFile(`SHA512 (file.zip) = ${sha512}`, 'file.zip')).toBeNull();
    expect(parseChecksumFile(`${EMPTY_SHA256}  file.zip.sig`, 'file.zip')).toBeNull();
    expect(parseChecksumFile('-----BEGIN PGP SIGNATURE-----\nnot a sha256\n-----END PGP SIGNATURE-----', 'file.zip')).toBeNull();
  });

  it('finds checksum sibling asset', () => {
    const assets = [
      { name: 'v2rayN-windows-64.zip' },
      { name: 'v2rayN-windows-64.zip.sig' },
      { name: 'v2rayN-windows-64.zip.sha512' },
      { name: 'v2rayN-windows-64.zip.sha256' },
    ];
    expect(findChecksumSibling('v2rayN-windows-64.zip', assets)?.name).toBe('v2rayN-windows-64.zip.sha256');
    expect(findChecksumSibling('missing.zip', assets)).toBeNull();
    expect(findChecksumSibling('missing.zip', [{ name: 'a.zip' }])).toBeNull();
    expect(findChecksumSibling('missing.zip', [{ name: 'SHA256SUMS.txt' }])?.name).toBe('SHA256SUMS.txt');
  });
});
