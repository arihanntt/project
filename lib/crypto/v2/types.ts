export const CONTAINER_MAGIC_V2 = new Uint8Array([0x53, 0x44, 0x52, 0x32]); // "SDR2"
export const CONTAINER_VERSION_V2 = 2;

export enum AeadAlgorithm {
  Aes256Gcm = 0x01,
  ChaCha20Poly1305 = 0x02,
  XChaCha20Poly1305 = 0x03,
}

export enum KdfAlgorithm {
  Argon2id = 0x01,
  RawDek = 0x02,
}

export enum CompressionAlgorithm {
  None = 0x00,
  Deflate = 0x01,
}

export interface Argon2idParams {
  memoryKiB: number;
  iterations: number;
  parallelism: number;
  hashLength: number;
}

// OWASP ASVS / RFC 9106 recommended interactive default (64 MiB, 3 iters, p=1)
export const DEFAULT_ARGON2ID_PARAMS: Argon2idParams = {
  memoryKiB: 65_536,
  iterations: 3,
  parallelism: 1,
  hashLength: 32,
};

export const DEFAULT_CHUNK_SIZE = 64 * 1024; // 64 KiB
export const NONCE_BYTES = 12;
export const SALT_BYTES_V2 = 32;
export const KEY_BYTES = 32;
export const TAG_BYTES = 16;

export interface LayerPasswords {
  encryption: string;
  placement?: string;
  header?: string;
}
