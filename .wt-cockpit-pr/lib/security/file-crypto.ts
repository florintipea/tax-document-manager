/**
 * App-level encryption for original uploaded files at rest (AES-256-GCM).
 * Reuses ENCRYPTION_KEY / NEXTAUTH_SECRET patterns from credentials.ts.
 *
 * Format: magic(6) + iv(16) + tag(16) + ciphertext
 * Legacy plaintext files remain readable (no magic → passthrough).
 *
 * Key management: see docs/ops/FILE-ENCRYPTION.md
 */

import crypto from 'crypto';
import { readFile, writeFile } from 'fs/promises';
import { createReadStream } from 'fs';

export const FILE_ENC_MAGIC = Buffer.from('TDENC1'); // 6 bytes
const IV_LENGTH = 16;
const TAG_LENGTH = 16;

/** Default on when ENCRYPTION_KEY (≥32) is set; override with FILE_ENCRYPTION_ENABLED=false */
export function isFileEncryptionEnabled(): boolean {
  const flag = process.env.FILE_ENCRYPTION_ENABLED?.trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  const key = process.env.ENCRYPTION_KEY;
  return Boolean(key && key.length >= 32);
}

function getFileKey(): Buffer {
  const primary = process.env.ENCRYPTION_KEY;
  if (primary && primary.length >= 32) {
    return crypto.createHash('sha256').update(`taxdoc-file-v1:${primary}`).digest();
  }
  const fallback = process.env.NEXTAUTH_SECRET;
  if (fallback && fallback.length >= 16) {
    return crypto
      .createHash('sha256')
      .update(`taxdoc-file-v1:${fallback}`)
      .digest();
  }
  throw new Error(
    'FILE encryption requires ENCRYPTION_KEY (≥32) or NEXTAUTH_SECRET'
  );
}

function getFileKeyCandidates(): Buffer[] {
  const secrets = [process.env.ENCRYPTION_KEY, process.env.NEXTAUTH_SECRET].filter(
    (s): s is string => Boolean(s && s.length > 0)
  );
  const unique = [...new Set(secrets)];
  if (unique.length === 0) {
    throw new Error('No encryption secret for file decrypt');
  }
  return unique.map((secret) =>
    crypto.createHash('sha256').update(`taxdoc-file-v1:${secret}`).digest()
  );
}

export function isEncryptedFileBuffer(buf: Buffer): boolean {
  return (
    buf.length >= FILE_ENC_MAGIC.length + IV_LENGTH + TAG_LENGTH + 1 &&
    buf.subarray(0, FILE_ENC_MAGIC.length).equals(FILE_ENC_MAGIC)
  );
}

export function encryptFileBuffer(plain: Buffer): Buffer {
  const key = getFileKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([FILE_ENC_MAGIC, iv, tag, encrypted]);
}

export function decryptFileBuffer(payload: Buffer): Buffer {
  if (!isEncryptedFileBuffer(payload)) {
    return payload; // legacy plaintext
  }
  const iv = payload.subarray(
    FILE_ENC_MAGIC.length,
    FILE_ENC_MAGIC.length + IV_LENGTH
  );
  const tag = payload.subarray(
    FILE_ENC_MAGIC.length + IV_LENGTH,
    FILE_ENC_MAGIC.length + IV_LENGTH + TAG_LENGTH
  );
  const ciphertext = payload.subarray(
    FILE_ENC_MAGIC.length + IV_LENGTH + TAG_LENGTH
  );

  let lastError: unknown;
  for (const key of getFileKeyCandidates()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to decrypt file');
}

/** Write plaintext or encrypted (depending on env) to disk. */
export async function writeDocumentFile(
  filePath: string,
  plain: Buffer
): Promise<{ encrypted: boolean; bytesWritten: number }> {
  if (!isFileEncryptionEnabled()) {
    await writeFile(filePath, plain);
    return { encrypted: false, bytesWritten: plain.length };
  }
  const enc = encryptFileBuffer(plain);
  await writeFile(filePath, enc);
  return { encrypted: true, bytesWritten: enc.length };
}

/** Read and decrypt if needed. */
export async function readDocumentFile(filePath: string): Promise<Buffer> {
  const raw = await readFile(filePath);
  return decryptFileBuffer(raw);
}

/**
 * Peek magic without full decrypt — for streaming decision.
 * Returns true if file starts with TDENC1.
 */
export async function fileLooksEncrypted(filePath: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const stream = createReadStream(filePath, {
      start: 0,
      end: FILE_ENC_MAGIC.length - 1,
    });
    const chunks: Buffer[] = [];
    stream.on('data', (c) => chunks.push(Buffer.from(c)));
    stream.on('error', reject);
    stream.on('end', () => {
      const head = Buffer.concat(chunks);
      resolve(head.equals(FILE_ENC_MAGIC));
    });
  });
}
