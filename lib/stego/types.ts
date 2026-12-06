import type { EccLevel } from './ecc';
import type { AeadAlgorithm, LayerPasswords } from '@/lib/crypto/v2/types';

export type StegoMaturity = 'STABLE' | 'BETA' | 'EXPERIMENTAL' | 'EDUCATIONAL';
export type StegoMediaKind = 'image' | 'text' | 'audio' | 'video' | 'document';
export type AdvisorGoal =
  | 'capacity'
  | 'stealth'
  | 'compression_robustness'
  | 'resize_robustness';

export interface ImageCover {
  kind: 'image';
  width: number;
  height: number;
  data: Uint8ClampedArray; // RGBA
}

export interface TextCover {
  kind: 'text';
  text: string;
}

export interface AudioCover {
  kind: 'audio';
  wavBytes: Uint8Array;
}

export interface DocumentCover {
  kind: 'document';
  pdfBytes: Uint8Array;
}

export type StegoCover = ImageCover | TextCover | AudioCover | DocumentCover;

export interface StegoEmbedOptions {
  passwords: string | LayerPasswords;
  alg?: AeadAlgorithm;
  ecc?: EccLevel;
  density?: number; // 1 or 2 bits per channel for adaptive LSB
}

export interface StegoExtractOptions {
  passwords: string | LayerPasswords;
  ecc?: EccLevel;
  density?: number;
}

export interface StegoMetrics {
  capacityBytes: number;
  usedBytes: number;
  embeddingRatePercent: number;
  psnr?: number | 'infinity';
  mse?: number;
}

export interface StegoTechnique<TCover extends StegoCover = StegoCover> {
  id: string;
  name: string;
  media: StegoMediaKind;
  maturity: StegoMaturity;
  supportedFormats: string[];
  warnings: string[];
  capacity(cover: TCover, opts?: { density?: number }): number;
  validate(cover: TCover): { ok: boolean; reason?: string };
  embed(
    cover: TCover,
    payload: Uint8Array,
    opts: StegoEmbedOptions
  ): Promise<{ stego: TCover; metrics: StegoMetrics }>;
  extract(stego: TCover, opts: StegoExtractOptions): Promise<Uint8Array>;
}
