import { imageKeyedLsbTechnique } from './techniques/image-lsb';
import { imageLsbMatchingTechnique } from './techniques/image-lsb-matching';
import { imageAdaptiveLsbTechnique } from './techniques/image-adaptive-lsb';
import { imageSpreadSpectrumTechnique } from './techniques/image-spread-spectrum';
import { imageDwtTechnique } from './techniques/image-dwt';
import { textZeroWidthTechnique } from './techniques/text-zwc';
import { textWhitespaceTechnique } from './techniques/text-whitespace';
import { textHomoglyphTechnique } from './techniques/text-homoglyph';
import { textPunctuationTechnique } from './techniques/text-punctuation';
import { audioWavLsbTechnique } from './techniques/audio-wav-lsb';
import { audioSpreadSpectrumTechnique } from './techniques/audio-spread-spectrum';
import { docPdfCommentTechnique } from './techniques/doc-pdf-comment';
import { docDocxMetadataTechnique } from './techniques/doc-docx-meta';
import type {
  AdvisorGoal,
  ImageCover,
  StegoCover,
  StegoMediaKind,
  StegoTechnique,
} from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const STEGO_REGISTRY: readonly StegoTechnique<any>[] = [
  imageKeyedLsbTechnique,
  imageLsbMatchingTechnique,
  imageAdaptiveLsbTechnique,
  imageSpreadSpectrumTechnique,
  imageDwtTechnique,
  textZeroWidthTechnique,
  textWhitespaceTechnique,
  textHomoglyphTechnique,
  textPunctuationTechnique,
  audioWavLsbTechnique,
  audioSpreadSpectrumTechnique,
  docPdfCommentTechnique,
  docDocxMetadataTechnique,
];

export function getTechnique<TCover extends StegoCover = StegoCover>(
  id: string
): StegoTechnique<TCover> {
  const found = STEGO_REGISTRY.find((t) => t.id === id);
  if (!found) throw new Error(`UNKNOWN_STEGO_TECHNIQUE:${id}`);
  return found as StegoTechnique<TCover>;
}

export function listTechniques(media?: StegoMediaKind) {
  return media ? STEGO_REGISTRY.filter((t) => t.media === media) : [...STEGO_REGISTRY];
}

export interface CoverSuitabilityReport {
  score: number; // 0..100
  rating: 'GOOD' | 'FAIR' | 'POOR';
  warnings: string[];
}

export function scoreImageCoverSuitability(cover: ImageCover): CoverSuitabilityReport {
  const { width, height, data } = cover;
  const pixels = width * height;
  let flatCount = 0;
  let totalGrad = 0;

  const step = Math.max(1, Math.floor(pixels / 10_000));
  let sampled = 0;
  for (let i = 0; i < pixels - 1; i += step) {
    const o = i * 4;
    const n = (i + 1) * 4;
    const diff =
      Math.abs(data[o] - data[n]) +
      Math.abs(data[o + 1] - data[n + 1]) +
      Math.abs(data[o + 2] - data[n + 2]);
    if (diff <= 3) flatCount++;
    totalGrad += diff;
    sampled++;
  }

  const flatRatio = sampled > 0 ? flatCount / sampled : 1;
  const avgGrad = sampled > 0 ? totalGrad / sampled : 0;
  const score = Math.max(0, Math.min(100, Math.round((1 - flatRatio * 0.7) * 60 + Math.min(40, avgGrad * 1.5))));

  const warnings: string[] = [];
  if (flatRatio > 0.5) {
    warnings.push('Image has large flat/uniform regions (like a screenshot or graphic) — LSB changes are easier to detect.');
  }
  if (width * height < 100 * 100) {
    warnings.push('Small image dimensions limit payload capacity.');
  }

  const rating = score >= 70 ? 'GOOD' : score >= 40 ? 'FAIR' : 'POOR';
  return { score, rating, warnings };
}

export interface MethodRecommendation {
  techniqueId: string;
  name: string;
  maturity: string;
  reason: string;
}

export function recommendTechniques(
  goal: AdvisorGoal,
  media: StegoMediaKind
): MethodRecommendation[] {
  const candidates = listTechniques(media);
  const scored = candidates.map((t) => {
    let reason = '';
    let rank = 1;
    if (t.id === 'image-adaptive-lsb') {
      rank = goal === 'capacity' || goal === 'stealth' ? 3 : 2;
      reason =
        goal === 'capacity'
          ? 'Supports up to 2 bits/channel on textured pixels for higher capacity.'
          : 'Prioritizes high-texture edges where LSB modifications are less visible.';
    } else if (t.id === 'image-keyed-lsb') {
      rank = goal === 'stealth' ? 3 : 2;
      reason = 'Stable ChaCha20-scattered 1-LSB embedding with low distortion (PSNR > 50 dB).';
    } else if (t.id === 'text-zero-width') {
      rank = 3;
      reason = 'Invisible Unicode markers preserve visible text verbatim.';
    } else if (t.id === 'audio-wav-lsb') {
      rank = 3;
      reason = 'Sample-exact 16-bit PCM WAV LSB embedding with ChaCha20 scatter.';
    } else if (t.id === 'doc-pdf-comment') {
      rank = 2;
      reason = 'Non-destructive PDF comment trailer; preserves PDF rendering.';
    }
    if (goal === 'compression_robustness' || goal === 'resize_robustness') {
      reason += ' Note: lossless transport is required; lossy recompression/resizing is not survived by spatial LSB.';
    }
    return { techniqueId: t.id, name: t.name, maturity: t.maturity, reason, rank };
  });
  return scored.sort((a, b) => b.rank - a.rank).map(({ rank: _r, ...rest }) => rest);
}

export function getSupportMatrix() {
  return STEGO_REGISTRY.map((t) => ({
    id: t.id,
    name: t.name,
    media: t.media,
    maturity: t.maturity,
    supportedFormats: t.supportedFormats,
    warnings: t.warnings,
  }));
}
