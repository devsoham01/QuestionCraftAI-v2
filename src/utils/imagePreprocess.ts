import type { PreprocessSettings } from '../types';

export const DEFAULT_PREPROCESS_SETTINGS: PreprocessSettings = {
  contrast: 28,
  brightness: 8,
  sharpen: true,
  adaptiveThreshold: true,
  thresholdBias: 14,
  thresholdWindow: 25,
  grayscaleBoost: 1.0,
};

function clamp(v: number, min = 0, max = 255): number {
  return v < min ? min : v > max ? max : v;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for preprocessing.'));
    img.src = src;
  });
}

function computeTargetDimensions(w: number, h: number): { width: number; height: number } {
  // Upscale very small images so Tesseract gets crisp glyph resolution; cap huge images to keep processing snappy.
  const maxDim = 2200;
  const minDim = 1000;
  const largest = Math.max(w, h);
  let scale = 1;
  if (largest < minDim) {
    scale = Math.min(2.2, minDim / largest);
  } else if (largest > maxDim) {
    scale = maxDim / largest;
  }
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** Percentile contrast stretching + brightness/contrast adjustment on grayscale buffer */
function enhanceGrayscale(gray: Uint8Array, contrast: number, brightness: number): Uint8Array {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = gray.length;
  const lowCutoff = total * 0.015;
  const highCutoff = total * 0.985;

  let acc = 0;
  let minVal = 0;
  let maxVal = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowCutoff) {
      minVal = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= highCutoff) {
      maxVal = v;
      break;
    }
  }

  const range = Math.max(24, maxVal - minVal);
  const contrastFactor = (259 * (contrast + 255)) / (255 * (259 - contrast));
  const out = new Uint8Array(gray.length);

  for (let i = 0; i < gray.length; i++) {
    // Percentile stretch to [0, 255]
    let v = ((gray[i] - minVal) * 255) / range;
    // Apply user brightness + contrast
    v = contrastFactor * (v + brightness - 128) + 128;
    out[i] = clamp(Math.round(v));
  }
  return out;
}

/** 3x3 unsharp mask sharpening for crisp printed strokes */
function sharpenGrayscale(gray: Uint8Array, width: number, height: number, amount = 0.65): Uint8Array {
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        out[idx] = gray[idx];
        continue;
      }
      const center = gray[idx];
      const blur =
        (gray[idx - width - 1] +
          gray[idx - width] * 2 +
          gray[idx - width + 1] +
          gray[idx - 1] * 2 +
          center * 4 +
          gray[idx + 1] * 2 +
          gray[idx + width - 1] +
          gray[idx + width] * 2 +
          gray[idx + width + 1]) /
        16;
      out[idx] = clamp(Math.round(center + amount * (center - blur)));
    }
  }
  return out;
}

/** Otsu global threshold calculation */
function computeOtsuThreshold(gray: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxVariance = 0;
  let threshold = 140;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVariance) {
      maxVariance = between;
      threshold = t;
    }
  }
  return threshold;
}

/** Bradley-Roth integral-image adaptive thresholding — handles uneven lighting & shadows on textbook photos */
function adaptiveBinarize(
  gray: Uint8Array,
  width: number,
  height: number,
  windowSize: number,
  biasPercent: number
): Uint8Array {
  const w1 = width + 1;
  const integral = new Float64Array(w1 * (height + 1));

  for (let y = 1; y <= height; y++) {
    let rowSum = 0;
    for (let x = 1; x <= width; x++) {
      rowSum += gray[(y - 1) * width + (x - 1)];
      integral[y * w1 + x] = integral[(y - 1) * w1 + x] + rowSum;
    }
  }

  const radius = Math.max(5, Math.floor(windowSize / 2));
  const t = Math.max(0.02, Math.min(0.4, biasPercent / 100));
  const out = new Uint8Array(gray.length);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * w1 + (x1 + 1)] -
        integral[y0 * w1 + (x1 + 1)] -
        integral[(y1 + 1) * w1 + x0] +
        integral[y0 * w1 + x0];
      const mean = sum / count;
      const val = gray[y * width + x];
      // Ensure uniform bright paper stays pure white even if mean is high
      out[y * width + x] = val < mean * (1 - t) && val < 225 ? 0 : 255;
    }
  }
  return out;
}

function grayToDataUrl(gray: Uint8Array, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  const imgData = ctx.createImageData(width, height);
  const d = imgData.data;
  for (let i = 0; i < gray.length; i++) {
    const v = gray[i];
    const p = i * 4;
    d[p] = v;
    d[p + 1] = v;
    d[p + 2] = v;
    d[p + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

export interface GeneratedVariants {
  original: string;
  enhanced: string;
  threshold: string;
  width: number;
  height: number;
}

export async function generateOCRVariants(
  sourceDataUrl: string,
  settings: PreprocessSettings = DEFAULT_PREPROCESS_SETTINGS
): Promise<GeneratedVariants> {
  const img = await loadImage(sourceDataUrl);
  const { width, height } = computeTargetDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Draw on solid white background so transparent PNGs render cleanly
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const original = canvas.toDataURL('image/png');
  const rgba = ctx.getImageData(0, 0, width, height).data;

  // Luminance grayscale conversion
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
  }

  // Enhanced variant: percentile stretch + brightness/contrast + optional sharpen
  let enhanced = enhanceGrayscale(gray, settings.contrast, settings.brightness);
  if (settings.sharpen) {
    enhanced = sharpenGrayscale(enhanced, width, height, 0.72);
  }
  const enhancedUrl = grayToDataUrl(enhanced, width, height);

  // Threshold variant: adaptive Bradley-Roth or global Otsu binarization
  let binary: Uint8Array;
  if (settings.adaptiveThreshold) {
    binary = adaptiveBinarize(enhanced, width, height, settings.thresholdWindow, settings.thresholdBias);
  } else {
    const otsu = computeOtsuThreshold(enhanced);
    const adjusted = clamp(otsu + (settings.thresholdBias - 14) * 2);
    binary = new Uint8Array(enhanced.length);
    for (let i = 0; i < enhanced.length; i++) {
      binary[i] = enhanced[i] < adjusted ? 0 : 255;
    }
  }
  const thresholdUrl = grayToDataUrl(binary, width, height);

  return {
    original,
    enhanced: enhancedUrl,
    threshold: thresholdUrl,
    width,
    height,
  };
}
