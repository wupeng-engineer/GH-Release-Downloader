export type DigestSource = 'digest' | 'sha256' | 'checksums' | 'none';

export interface DigestResult {
  pass: boolean;
  expected: string;
  actual: string;
  reason: string;
}

const HEX64 = /^[a-f0-9]{64}$/i;

export function normalizeDigest(input: string | null | undefined): string {
  if (!input) return '';
  return input
    .trim()
    .replace(/^sha256[:=]\s*/i, '')
    .replace(/^0x/i, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function isSha256Hex(value: string): boolean {
  return HEX64.test(value.trim());
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export async function sha256Hex(data: Uint8Array | ArrayBuffer): Promise<string> {
  const buffer = data instanceof Uint8Array ? data : new Uint8Array(data);
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    // Ensure a plain ArrayBuffer-backed view for TS DOM typings.
    const copy = new Uint8Array(buffer.byteLength);
    copy.set(buffer);
    const digest = await subtle.digest('SHA-256', copy.buffer);
    return bytesToHex(new Uint8Array(digest));
  }
  // Extremely rare fallback (insecure contexts): use Node crypto if available.
  const nodeCrypto = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process?.getBuiltinModule?.('node:crypto') as
    | { createHash: (alg: string) => { update: (d: Uint8Array) => void; digest: (enc: string) => string } }
    | undefined;
  if (nodeCrypto) {
    const h = nodeCrypto.createHash('sha256');
    h.update(buffer);
    return h.digest('hex');
  }
  throw new Error('当前环境不支持 SHA-256 计算');
}

export async function sha256OfBlob(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return sha256Hex(bytes);
}

export async function sha256OfFile(file: File): Promise<string> {
  return sha256Hex(await file.arrayBuffer());
}

export function verifyDigest(expectedInput: string, actualInput: string): DigestResult {
  const expected = normalizeDigest(expectedInput);
  const actual = normalizeDigest(actualInput);
  if (!expected) {
    return { pass: false, expected, actual, reason: '无预期摘要' };
  }
  if (!isSha256Hex(expected)) {
    return { pass: false, expected, actual, reason: '预期摘要格式无效' };
  }
  if (!isSha256Hex(actual)) {
    return { pass: false, expected, actual, reason: '未获得本地摘要' };
  }
  return expected === actual
    ? { pass: true, expected, actual, reason: '摘要一致' }
    : { pass: false, expected, actual, reason: '摘要不一致（文件可能被篡改或线路返回了错误内容）' };
}

/**
 * Extract SHA-256 for `fileName` from a checksum asset.
 * Supports: "<hex>  file", "<hex> *file", "SHA256 (file) = <hex>", "sha256:<hex>", plain "<hex>".
 */
export function parseChecksumFile(text: string, fileName?: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const target = fileName?.trim().toLowerCase();

  for (const line of lines) {
    const hexMatch = line.match(/[a-f0-9]{64}/i);
    if (!hexMatch) continue;
    const hex = hexMatch[0].toLowerCase();
    if (!target) return hex;
    const lower = line.toLowerCase();
    // BSD style: SHA256 (name) = hex
    const bsd = lower.match(/sha256\s*\(([^)]+)\)\s*=/);
    if (bsd && bsd[1].trim() === target) return hex;
    // GNU style: hex  name | hex *name
    const gnu = lower.match(/^[a-f0-9]{64}\s+[* ]?(.+)$/);
    if (gnu && gnu[1].trim() === target) return hex;
    if (lower.includes(target)) return hex;
  }
  // Single-hash file with no filename: accept it.
  if (trailingPlainHash(lines)) return trailingPlainHash(lines);
  return null;
}

function trailingPlainHash(lines: string[]): string | null {
  const nonEmpty = lines.filter(Boolean);
  if (nonEmpty.length !== 1) return null;
  const m = nonEmpty[0].match(/^(?:sha256[:=]\s*)?([a-f0-9]{64})$/i);
  return m ? m[1].toLowerCase() : null;
}

export function checksumFileNameFor(assetName: string): string[] {
  const base = assetName.toLowerCase();
  return [`${base}.sha256`, `${base}.sha256sum`, `${base}.sha512`, `${base}.sha256.txt`, `${base}.md5`, 'checksums.txt', 'sha256sums', 'sha256sums.txt', 'sha256.txt'];
}

/** Find a checksum sibling asset that likely covers `assetName`. */
export function findChecksumSibling<T extends { name: string }>(assetName: string, assets: T[]): T | null {
  const base = assetName.toLowerCase();
  const candidates = assets.filter((a) => a.name.toLowerCase() !== base);
  // exact `<asset>.sha256` or `<asset>.sha256sum`
  for (const suffix of ['.sha256', '.sha256sum', '.sha512', '.md5']) {
    const hit = candidates.find((a) => a.name.toLowerCase() === `${base}${suffix}`);
    if (hit) return hit;
  }
  return (
    candidates.find((a) => /(sha256sums?|checksums?|sha256\.txt)(\.txt)?$/i.test(a.name) || /\.sha256$/i.test(a.name)) ?? null
  );
}

export function digestSourceLabel(source: DigestSource): string {
  switch (source) {
    case 'digest':
      return 'Release digest';
    case 'sha256':
      return '.sha256 文件';
    case 'checksums':
      return 'checksums 资产';
    default:
      return '无校验源';
  }
}

/** Split a 64-char hex digest for the two-line display in the desktop design. */
export function formatDigestLines(hex: string): [string, string] {
  const h = normalizeDigest(hex);
  if (!h) return ['—', '—'];
  const padded = h.padEnd(64, '·');
  return [padded.slice(0, 32), padded.slice(32, 64)];
}

export function shortDigest(hex: string): string {
  const h = normalizeDigest(hex);
  if (!h) return '—';
  return `${h.slice(0, 8)}…${h.slice(-8)}`;
}
