import type { ImageCover } from '@/lib/stego/types';

export interface ChiSquareResult {
  chiSquare: number;
  degreesOfFreedom: number;
  suspiciousPairsRatio: number; // 0..1 (closer to 1 => PoVs equalized => likely sequential LSB)
  risk: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface RsAnalysisResult {
  regularPos: number;
  singularPos: number;
  regularNeg: number;
  singularNeg: number;
  estimatedRate: number; // 0..1
}

export interface ChannelHistograms {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  entropy: { r: number; g: number; b: number };
}

export function extractBitPlane(
  cover: ImageCover,
  channel: 'r' | 'g' | 'b' | 'a' | 'rgb',
  bit: number
): Uint8ClampedArray {
  const b = Math.max(0, Math.min(7, Math.floor(bit)));
  const mask = 1 << b;
  const out = new Uint8ClampedArray(cover.data.length);

  for (let i = 0; i < cover.data.length; i += 4) {
    if (channel === 'rgb') {
      out[i] = cover.data[i] & mask ? 255 : 0;
      out[i + 1] = cover.data[i + 1] & mask ? 255 : 0;
      out[i + 2] = cover.data[i + 2] & mask ? 255 : 0;
      out[i + 3] = 255;
    } else {
      const cIdx = channel === 'r' ? 0 : channel === 'g' ? 1 : channel === 'b' ? 2 : 3;
      const v = cover.data[i + cIdx] & mask ? 255 : 0;
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = 255;
    }
  }
  return out;
}

export function computeChannelHistograms(cover: ImageCover): ChannelHistograms {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const pixels = cover.width * cover.height;

  for (let i = 0; i < cover.data.length; i += 4) {
    r[cover.data[i]]++;
    g[cover.data[i + 1]]++;
    b[cover.data[i + 2]]++;
  }

  const shannon = (hist: Uint32Array) => {
    let h = 0;
    for (let i = 0; i < 256; i++) {
      if (hist[i] === 0) continue;
      const p = hist[i] / pixels;
      h -= p * Math.log2(p);
    }
    return h;
  };

  return {
    r,
    g,
    b,
    entropy: { r: shannon(r), g: shannon(g), b: shannon(b) },
  };
}

export function chiSquareLsbAttack(cover: ImageCover): ChiSquareResult {
  const hist = new Uint32Array(256);
  for (let i = 0; i < cover.data.length; i += 4) {
    hist[cover.data[i]]++;
    hist[cover.data[i + 1]]++;
    hist[cover.data[i + 2]]++;
  }

  let chiSquare = 0;
  let df = 0;
  let equalized = 0;

  for (let k = 0; k < 128; k++) {
    const c2k = hist[2 * k];
    const c2k1 = hist[2 * k + 1];
    const expected = (c2k + c2k1) / 2;
    if (expected >= 5) {
      df++;
      const diff = c2k - expected;
      const stat = (diff * diff) / expected;
      chiSquare += stat;
      if (stat < 0.5) equalized++;
    }
  }

  const suspiciousPairsRatio = df > 0 ? equalized / df : 0;
  const risk: ChiSquareResult['risk'] =
    suspiciousPairsRatio > 0.65 ? 'HIGH' : suspiciousPairsRatio > 0.45 ? 'MEDIUM' : 'LOW';

  return { chiSquare, degreesOfFreedom: df, suspiciousPairsRatio, risk };
}

export function rsAnalysis(cover: ImageCover): RsAnalysisResult {
  // Fridrich RS analysis over 4-pixel horizontal groups on the green channel
  const { width, height, data } = cover;
  const flipPos = (v: number) => v ^ 1;
  const flipNeg = (v: number) => (v & 1 ? v + 1 : v - 1);

  const smoothness = (g: number[]) =>
    Math.abs(g[1] - g[0]) + Math.abs(g[2] - g[1]) + Math.abs(g[3] - g[2]);

  const mask = [0, 1, 1, 0];
  let regularPos = 0;
  let singularPos = 0;
  let regularNeg = 0;
  let singularNeg = 0;
  let groups = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x + 3 < width; x += 4) {
      const g = [0, 1, 2, 3].map((k) => data[(y * width + x + k) * 4 + 1]);
      const f0 = smoothness(g);

      const gPos = g.map((v, k) => (mask[k] ? flipPos(v) : v));
      const fPos = smoothness(gPos);
      if (fPos > f0) regularPos++;
      else if (fPos < f0) singularPos++;

      const gNeg = g.map((v, k) => (mask[k] ? Math.max(0, Math.min(255, flipNeg(v))) : v));
      const fNeg = smoothness(gNeg);
      if (fNeg > f0) regularNeg++;
      else if (fNeg < f0) singularNeg++;

      groups++;
    }
  }

  const diffPos = Math.abs(regularPos - singularPos);
  const diffNeg = Math.abs(regularNeg - singularNeg);
  const estimatedRate =
    groups > 0 && diffNeg > 0
      ? Math.max(0, Math.min(1, 1 - diffPos / diffNeg))
      : 0;

  return { regularPos, singularPos, regularNeg, singularNeg, estimatedRate };
}

export function runStegoSelfTest(cover: ImageCover) {
  const chi = chiSquareLsbAttack(cover);
  const rs = rsAnalysis(cover);
  const hist = computeChannelHistograms(cover);

  let risk: 'LOW' | 'MEDIUM' | 'HIGH' = chi.risk;
  if (rs.estimatedRate > 0.35 || chi.risk === 'HIGH') risk = 'HIGH';
  else if (rs.estimatedRate > 0.15 && risk === 'LOW') risk = 'MEDIUM';

  return {
    risk,
    chiSquare: chi,
    rs,
    entropy: hist.entropy,
  };
}
