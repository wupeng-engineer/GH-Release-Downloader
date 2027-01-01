#!/usr/bin/env node
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsonPath = path.join(root, 'website', 'mirrors.json');
const signaturePath = path.join(root, 'website', 'mirrors.json.sig');
const keyPath = process.env.GHRD_MIRROR_SIGNING_KEY
  || path.join(os.homedir(), '.dsh', 'ghrd-mirror-signing-key.pem');

if (!existsSync(jsonPath)) {
  console.error(`[mirrors] 找不到 ${path.relative(root, jsonPath)}`);
  process.exit(1);
}
if (!existsSync(keyPath)) {
  console.error(`[mirrors] 找不到签名私钥：${keyPath}`);
  console.error('[mirrors] 可通过 GHRD_MIRROR_SIGNING_KEY 指定 PEM 私钥文件');
  process.exit(1);
}

try {
  const privateKey = createPrivateKey(readFileSync(keyPath, 'utf8'));
  if (privateKey.asymmetricKeyType !== 'ec' || privateKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new Error('需要 ECDSA P-256 私钥');
  }
  const data = readFileSync(jsonPath);
  // WebCrypto verifies ECDSA as IEEE P1363 (raw r||s), not ASN.1 DER.
  const signature = sign('sha256', data, { key: privateKey, dsaEncoding: 'ieee-p1363' });
  writeFileSync(signaturePath, `${signature.toString('base64')}\n`, 'utf8');
  const publicKey = createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).toString('base64');
  console.log(`[mirrors] 已签名 ${path.relative(root, jsonPath)} → ${path.relative(root, signaturePath)}`);
  console.log(`[mirrors] 公钥 SPKI(base64)：${publicKey}`);
} catch (error) {
  console.error(`[mirrors] 签名失败：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
