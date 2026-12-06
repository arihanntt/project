export interface MagicIdResult {
  format: string;
  mime: string;
  extension: string;
}

export interface PngChunkInfo {
  type: string;
  length: number;
  offset: number;
  ancillary: boolean;
  preview?: string;
}

export interface EmbeddedSignatureHit {
  signature: string;
  offset: number;
  note: string;
}

export interface ForensicsReport {
  sizeBytes: number;
  magic: MagicIdResult;
  trailingBytesAfterEof: number;
  embeddedSignatures: EmbeddedSignatureHit[];
  pngChunks: PngChunkInfo[];
  toolPatternHints: string[];
}

function startsWith(bytes: Uint8Array, offset: number, sig: number[]): boolean {
  if (offset + sig.length > bytes.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

export function identifyMagicBytes(bytes: Uint8Array): MagicIdResult {
  if (startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { format: 'PNG', mime: 'image/png', extension: 'png' };
  }
  if (startsWith(bytes, 0, [0xff, 0xd8, 0xff])) {
    return { format: 'JPEG', mime: 'image/jpeg', extension: 'jpg' };
  }
  if (startsWith(bytes, 0, [0x47, 0x49, 0x46, 0x38])) {
    return { format: 'GIF', mime: 'image/gif', extension: 'gif' };
  }
  if (startsWith(bytes, 0, [0x42, 0x4d])) {
    return { format: 'BMP', mime: 'image/bmp', extension: 'bmp' };
  }
  if (startsWith(bytes, 0, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, 8, [0x57, 0x41, 0x56, 0x45])) {
    return { format: 'WAV', mime: 'audio/wav', extension: 'wav' };
  }
  if (startsWith(bytes, 0, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, 8, [0x57, 0x45, 0x42, 0x50])) {
    return { format: 'WebP', mime: 'image/webp', extension: 'webp' };
  }
  if (startsWith(bytes, 0, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { format: 'PDF', mime: 'application/pdf', extension: 'pdf' };
  }
  if (startsWith(bytes, 0, [0x50, 0x4b, 0x03, 0x04])) {
    return { format: 'ZIP / Office Open XML (DOCX/XLSX)', mime: 'application/zip', extension: 'zip' };
  }
  if (startsWith(bytes, 0, [0x7f, 0x45, 0x4c, 0x46])) {
    return { format: 'ELF executable', mime: 'application/octet-stream', extension: 'elf' };
  }
  return { format: 'Unknown / Binary', mime: 'application/octet-stream', extension: 'bin' };
}

export function inspectPngChunks(bytes: Uint8Array): {
  chunks: PngChunkInfo[];
  iendEndOffset: number | null;
} {
  if (!startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { chunks: [], iendEndOffset: null };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngChunkInfo[] = [];
  let pos = 8;
  let iendEndOffset: number | null = null;
  const maxChunks = 4096;

  while (pos + 12 <= bytes.length && chunks.length < maxChunks) {
    const length = view.getUint32(pos, false);
    const type = String.fromCharCode(
      bytes[pos + 4],
      bytes[pos + 5],
      bytes[pos + 6],
      bytes[pos + 7]
    );
    const dataStart = pos + 8;
    const nextPos = dataStart + length + 4; // +4 CRC
    if (nextPos > bytes.length || length > 64 * 1024 * 1024) break;

    const ancillary = (bytes[pos + 4] & 0x20) !== 0;
    let preview: string | undefined;
    if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
      preview = new TextDecoder('utf-8', { fatal: false })
        .decode(bytes.subarray(dataStart, Math.min(dataStart + length, dataStart + 120)))
        .replace(/[^\x20-\x7E]+/g, ' ');
    }

    chunks.push({ type, length, offset: pos, ancillary, preview });
    pos = nextPos;
    if (type === 'IEND') {
      iendEndOffset = pos;
      break;
    }
  }

  return { chunks, iendEndOffset };
}

const SCAN_SIGNATURES: Array<{ name: string; sig: number[] }> = [
  { name: 'ZIP / DOCX archive', sig: [0x50, 0x4b, 0x03, 0x04] },
  { name: 'PNG image', sig: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { name: 'PDF document', sig: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { name: 'JPEG image', sig: [0xff, 0xd8, 0xff] },
];

/**
 * Bounded, read-only signature scan for appended archives or embedded files.
 * Never executes or renders embedded payloads.
 */
export function runForensicsInspection(bytes: Uint8Array): ForensicsReport {
  const magic = identifyMagicBytes(bytes);
  const { chunks, iendEndOffset } = inspectPngChunks(bytes);
  const embeddedSignatures: EmbeddedSignatureHit[] = [];
  const toolPatternHints: string[] = [];

  let trailingBytesAfterEof = 0;
  if (iendEndOffset !== null && iendEndOffset < bytes.length) {
    trailingBytesAfterEof = bytes.length - iendEndOffset;
    toolPatternHints.push(
      `Trailing data detected: ${trailingBytesAfterEof} byte(s) appended after PNG IEND.`
    );
  }

  if (magic.format === 'JPEG') {
    // Find last FFD9 EOI marker
    for (let i = bytes.length - 2; i >= 2; i--) {
      if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) {
        if (i + 2 < bytes.length) {
          trailingBytesAfterEof = bytes.length - (i + 2);
          toolPatternHints.push(
            `Trailing data detected: ${trailingBytesAfterEof} byte(s) appended after JPEG EOI.`
          );
        }
        break;
      }
    }
  }

  // Cap scan to first 16 MiB to bound time/memory on hostile inputs
  const scanLimit = Math.min(bytes.length, 16 * 1024 * 1024);
  for (let i = 8; i < scanLimit && embeddedSignatures.length < 32; i++) {
    for (const s of SCAN_SIGNATURES) {
      if (startsWith(bytes, i, s.sig)) {
        embeddedSignatures.push({
          signature: s.name,
          offset: i,
          note: iendEndOffset !== null && i >= iendEndOffset
            ? 'Appended after PNG IEND'
            : 'Found inside byte stream',
        });
      }
    }
  }

  // Flag ancillary metadata chunks in PNG
  for (const c of chunks) {
    if (c.type === 'eXIf' || c.type === 'tEXt' || c.type === 'iTXt' || c.type === 'zTXt') {
      toolPatternHints.push(`PNG metadata chunk ${c.type} (${c.length} bytes) at offset ${c.offset}.`);
    }
  }

  // Check for plaintext StealthDrop v1 magic "SDRP" in raw bytes (e.g. raw payload files)
  for (let i = 0; i + 4 <= Math.min(bytes.length, 4096); i++) {
    if (startsWith(bytes, i, [0x53, 0x44, 0x52, 0x50])) {
      toolPatternHints.push(`StealthDrop v1 ("SDRP") header signature found at offset ${i}.`);
      break;
    }
  }

  return {
    sizeBytes: bytes.length,
    magic,
    trailingBytesAfterEof,
    embeddedSignatures,
    pngChunks: chunks,
    toolPatternHints,
  };
}
