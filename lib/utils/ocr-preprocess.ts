/**
 * Scan / aged-paper image prep for tesseract.js.
 *
 * Calibration (Bescheid Altpapier / typewriter sample):
 * - High-contrast B&W typewriter already OCRs well (~85%+). Heavy CLAHE/normalize
 *   *hurts* (drops to ~30–40%). Use light denoise + mild sharpen only.
 * - Grainy Finanzamt salt-pepper: slightly stronger median, still no CLAHE.
 * - Low-contrast / yellowed paper: normalize + mild CLAHE + denoise.
 * Degrades to the original buffer if sharp fails.
 */

import sharp from 'sharp';
import {
  OCR_MAX_EDGE,
  OCR_MAX_PIXELS,
} from '@/lib/utils/pdf-ocr-limits';

export type OcrPreprocessMeta = {
  width?: number;
  height?: number;
  upscaled: boolean;
  downscaled: boolean;
  usedSharp: boolean;
  mode: 'light' | 'noisy' | 'contrast' | 'passthrough';
  contrast?: number;
  std?: number;
  saltPepper?: number;
};

function envNum(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) ? n : fallback;
}

async function measureGrayStats(
  input: Buffer
): Promise<{ contrast: number; std: number; mean: number; saltPepper: number }> {
  const { data, info } = await sharp(input)
    .grayscale()
    .resize({ width: 400, withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let sum = 0;
  let sum2 = 0;
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    sum += v;
    sum2 += v * v;
    hist[v] += 1;
  }
  const n = Math.max(1, data.length);
  const mean = sum / n;
  const std = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
  let c = 0;
  let p5 = 0;
  let p95 = 255;
  for (let i = 0; i < 256; i++) {
    c += hist[i];
    if (c / n <= 0.05) p5 = i;
    if (c / n <= 0.95) p95 = i;
  }

  // Salt-pepper: isolated extreme pixels vs 4-neighbors (downscaled gray)
  const w = info.width || 400;
  const h = info.height || Math.floor(data.length / w);
  let speckles = 0;
  let samples = 0;
  for (let y = 1; y < h - 1; y += 2) {
    for (let x = 1; x < w - 1; x += 2) {
      const i = y * w + x;
      const v = data[i];
      const n4 =
        (data[i - 1] + data[i + 1] + data[i - w] + data[i + w]) / 4;
      samples += 1;
      // Black speck on lighter neighborhood, or white speck on darker
      if ((v < 40 && n4 > 170) || (v > 220 && n4 < 90)) {
        speckles += 1;
      }
    }
  }
  const saltPepper = speckles / Math.max(1, samples);

  return { contrast: p95 - p5, std, mean, saltPepper };
}

/**
 * Fast nearly-blank / legal-cover check before tesseract (saves ~10–30s/page).
 * Uniform white/near-white pages → skip OCR.
 */
export async function isNearlyBlankImage(input: Buffer): Promise<boolean> {
  try {
    const stats = await measureGrayStats(input);
    // Almost uniform light page (blank scan / separator)
    if (stats.std < 14 && stats.mean > 228) return true;
    if (stats.std < 10 && stats.mean > 210) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Adaptive prep: light path for high-contrast typewriter; noisy path for
 * salt-pepper Finanzamt scans; stronger path for yellowed/low-contrast.
 * Always upscales small pages. Optional hard threshold via OCR_ADAPTIVE_THRESHOLD=true.
 */
export async function preprocessImageForOcr(
  input: Buffer
): Promise<{ buffer: Buffer; meta: OcrPreprocessMeta }> {
  try {
    const minShortSide = envNum('OCR_UPSCALE_MIN_SIDE', 1600);
    const maxUpscale = envNum('OCR_UPSCALE_MAX', 2.2);
    const highContrastSpan = envNum('OCR_HIGH_CONTRAST_SPAN', 140);
    const highContrastStd = envNum('OCR_HIGH_CONTRAST_STD', 45);
    const saltPepperNoisy = envNum('OCR_SALT_PEPPER_NOISY', 0.012);

    const stats = await measureGrayStats(input);
    const highContrast =
      stats.contrast >= highContrastSpan && stats.std >= highContrastStd;
    // Grainy Finanzamt scans: salt-pepper alone is enough (JPEG may soften contrast)
    const noisyGrain =
      stats.saltPepper >= saltPepperNoisy &&
      (highContrast || stats.contrast >= 100 || stats.std >= 35);

    let pipeline = sharp(input, { failOn: 'none' }).rotate(); // EXIF orientation
    const meta = await pipeline.metadata();
    const width = meta.width || 0;
    const height = meta.height || 0;
    let upscaled = false;

    const shortSide = Math.min(width, height);
    if (shortSide > 0 && shortSide < minShortSide) {
      const scale = Math.min(maxUpscale, minShortSide / shortSide);
      if (scale > 1.05) {
        pipeline = pipeline.resize({
          width: Math.round(width * scale),
          height: Math.round(height * scale),
          kernel: 'lanczos3',
          withoutEnlargement: false,
        });
        upscaled = true;
      }
    }

    // RAM-safe downscale: never feed huge rasters into tesseract
    let downscaled = false;
    const metaAfter = await pipeline.metadata();
    const w = metaAfter.width || width;
    const h = metaAfter.height || height;
    const pixels = w * h;
    if (
      (pixels > OCR_MAX_PIXELS || Math.max(w, h) > OCR_MAX_EDGE) &&
      w > 0 &&
      h > 0
    ) {
      const edgeScale = OCR_MAX_EDGE / Math.max(w, h);
      const pixScale = Math.sqrt(OCR_MAX_PIXELS / Math.max(1, pixels));
      const scale = Math.min(1, edgeScale, pixScale);
      if (scale < 0.98) {
        pipeline = pipeline.resize({
          width: Math.max(1, Math.round(w * scale)),
          height: Math.max(1, Math.round(h * scale)),
          kernel: 'lanczos3',
          withoutEnlargement: true,
        });
        downscaled = true;
      }
    }

    pipeline = pipeline.grayscale();

    let mode: OcrPreprocessMeta['mode'] = 'light';
    if (noisyGrain) {
      // Grainy monospaced Finanzamt: stronger median, still avoid CLAHE
      pipeline = pipeline
        .median(5)
        .linear(1.06, -4)
        .sharpen({ sigma: 0.55, m1: 0.7, m2: 0.35 });
      mode = 'noisy';
    } else if (highContrast) {
      // Typewriter / already readable Altpapier: denoise salt-pepper lightly, do NOT CLAHE
      pipeline = pipeline
        .median(3)
        .linear(1.08, -6)
        .sharpen({ sigma: 0.7, m1: 0.8, m2: 0.4 });
      mode = 'light';
    } else {
      pipeline = pipeline
        .normalize({ lower: 3, upper: 97 })
        .clahe({ width: 12, height: 12, maxSlope: 2 })
        .median(3)
        .sharpen({ sigma: 0.85, m1: 0.9, m2: 0.45 });
      mode = 'contrast';
    }

    const threshFlag = process.env.OCR_ADAPTIVE_THRESHOLD?.trim().toLowerCase();
    if (threshFlag === 'true' || threshFlag === '1') {
      pipeline = pipeline.threshold(168);
    }

    const buffer = await pipeline.png({ compressionLevel: 6 }).toBuffer();
    return {
      buffer,
      meta: {
        width,
        height,
        upscaled,
        downscaled,
        usedSharp: true,
        mode,
        contrast: stats.contrast,
        std: stats.std,
        saltPepper: stats.saltPepper,
      },
    };
  } catch (error) {
    console.warn('[ocr-preprocess] sharp failed, using raw image:', error);
    return {
      buffer: input,
      meta: {
        upscaled: false,
        downscaled: false,
        usedSharp: false,
        mode: 'passthrough',
      },
    };
  }
}
