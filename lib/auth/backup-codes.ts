import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// Unambiguous 32-character alphabet (no 0/O, 1/I/L) => 5 bits per character.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const GROUP_LEN = 4;
const GROUPS = 3;
const CODE_LEN = GROUP_LEN * GROUPS; // 12 chars = 60 bits entropy per code

export function generateBackupCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(CODE_LEN);
    let raw = '';
    for (let j = 0; j < CODE_LEN; j++) {
      // 256 is an exact multiple of 32 (ALPHABET.length), so % 32 has zero modulo bias.
      raw += ALPHABET[bytes[j] % ALPHABET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`);
  }
  return codes;
}

export function normalizeBackupCode(code: string): string {
  return code.replace(/[\s-]+/g, '').toUpperCase();
}

export function hashBackupCode(
  code: string,
  salt: Buffer = randomBytes(16)
): { hash: Buffer; salt: Buffer } {
  const normalized = normalizeBackupCode(code);
  const hash = createHash('sha256')
    .update(salt)
    .update(Buffer.from(normalized, 'utf8'))
    .digest();
  return { hash, salt };
}

export function verifyBackupCodeHash(
  candidateCode: string,
  salt: Buffer,
  expectedHash: Buffer
): boolean {
  const { hash } = hashBackupCode(candidateCode, salt);
  if (hash.length !== expectedHash.length) return false;
  return timingSafeEqual(hash, expectedHash);
}

