import { embedCarrierChain, extractCarrierChain } from '../carrier-chain';
import type { ImageCover, StegoEmbedOptions, StegoExtractOptions } from '../types';

/**
 * Lossless Video Frame-Sequence Pipeline (BETA):
 * Distributes an encrypted payload across an ordered sequence of lossless PNG
 * video frames. Lossy video codecs (H.264/HEVC/VP9) destroy frame-level LSBs
 * on re-encode; this pipeline operates strictly on lossless frame sequences.
 */
export async function embedVideoFrameSequence(
  frames: ImageCover[],
  plaintext: Uint8Array,
  opts: StegoEmbedOptions & { enableParity?: boolean }
): Promise<ImageCover[]> {
  if (frames.length < 2) {
    throw new Error('VIDEO_FRAME_SEQUENCE_MIN: At least 2 lossless PNG frames required.');
  }
  const res = await embedCarrierChain(
    frames.map((cover) => ({ techniqueId: 'image-keyed-lsb', cover })),
    plaintext,
    opts
  );
  return res.map((r) => r.stego as ImageCover);
}

export async function extractVideoFrameSequence(
  frames: ImageCover[],
  opts: StegoExtractOptions
): Promise<Uint8Array> {
  return extractCarrierChain(
    frames.map((cover) => ({ techniqueId: 'image-keyed-lsb', cover })),
    opts
  );
}
