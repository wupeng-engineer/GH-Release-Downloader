/** Public key for the detached `website/mirrors.json.sig` signature (ECDSA P-256). */
export const MIRROR_SOURCE_PUBLIC_KEY_SPKI = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEb+SiDk2oPdO+Q6Q3B+2SpeY9v+FctrC63igTQxUF52YPfZHUY7W74ecKjvNs8e9n3cIfRgjfKqA5PJc5uyOG2g==';

let keyPromise: Promise<CryptoKey> | null = null;

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function publicKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) throw new Error('当前环境不支持签名校验');
    keyPromise = subtle.importKey(
      'spki',
      decodeBase64(MIRROR_SOURCE_PUBLIC_KEY_SPKI),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
  }
  return keyPromise;
}

/** Verify the exact bytes of a remote mirror JSON file against its detached signature. */
export async function verifyMirrorSourceSignature(
  data: Uint8Array,
  signatureBase64: string,
): Promise<boolean> {
  try {
    const signature = decodeBase64(signatureBase64.trim());
    if (signature.length === 0) return false;
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return false;
    return await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      await publicKey(),
      signature,
      data,
    );
  } catch {
    return false;
  }
}
