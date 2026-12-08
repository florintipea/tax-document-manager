/**
 * Scan / aged-paper image prep for tesseract.js.
 *
 * Calibration (Bescheid Altpapier / typewriter sample):
 * - High-contrast B&W typewriter already OCRs well (~85%+). Heavy CLAHE/normalize
 *   *hurts* (drops to ~30–40%). Use light denoise + mild sharpen only.
 * - Low-contrast / yellowed paper: normalize + mild CLAHE + denoise.
 * Degrades to the original buffer if sharp fails.
 */

export type OcrPreprocessMeta = {
  width?: number;
  height?: number;
  upscaled: boolean;
  usedSharp: boolean;
  mode: 'light' | 'contrast' | 'passthrough';
  contrast?: number;
  std?: number;
};

const MIN_SHORT_SIDE = Number(process.env.OCR_UPSCALE_MIN_SIDE || 1600);
const MAX_UPSCALE = Number(process.env.OCR_UPSCALE_MAX || 2.2);
/** Short-side / std thresholds for “already readable B&W typewriter”. */
const HIGH_CONTRAST_SPAN = Number(process.env.OCR_HIGH_CONTRAST_SPAN || 140);
const HIGH_CONTRAST_STD = Number(process.env.OCR_HIGH_CONTRAST_STD || 45);

async function measureGrayStats(
  sharp: typeof import('sharp').default,
  input: Buffer
): Promise<{ contrast: number; std: number; mean: number }> {
  const { data } = await sharp(input)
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
  return { contrast: p95 - p5, std, mean };
}

/**
 * Adaptive prep: light path for high-contrast typewriter; stronger path for yellowed/low-contrast.
 * Always upscales small pages. Optional hard threshold via OCR_ADAPTIVE_THRESHOLD=true.
 */
export async function preprocessImageForOcr(
  input: Buffer
): Promise<{ buffer: Buffer; meta: OcrPreprocessMeta }> {
  try {
    const sharpMod = await import('sharp');
    const sharp = sharpMod.default;

    const stats = await measureGrayStats(sharp, input);
    const highContrast =
      stats.contrast >= HIGH_CONTRAST_SPAN && stats.std >= HIGH_CONTRAST_STD;

    let pipeline = sharp(input, { failOn: 'none' }).rotate(); // EXIF orientation
    const meta = await pipeline.metadata();
    const width = meta.width || 0;
    const height = meta.height || 0;
    let upscaled = false;

    const shortSide = Math.min(width, height);
    if (shortSide > 0 && shortSide < MIN_SHORT_SIDE) {
      const scale = Math.min(MAX_UPSCALE, MIN_SHORT_SIDE / shortSide);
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

    pipeline = pipeline.grayscale();

    let mode: OcrPreprocessMeta['mode'] = 'light';
    if (highContrast) {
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
        usedSharp: true,
        mode,
        contrast: stats.contrast,
        std: stats.std,
      },
    };
  } catch (error) {
    console.warn('[ocr-preprocess] sharp failed, using raw image:', error);
    return {
      buffer: input,
      meta: { upscaled: false, usedSharp: false, mode: 'passthrough' },
    };
  }
}
