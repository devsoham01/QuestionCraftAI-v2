import type { BorderTrimInfo, ColumnDetection, OCRLayoutMode, PreprocessSettings } from '../types';

export const DEFAULT_PREPROCESS_SETTINGS: PreprocessSettings = {
  contrast: 28,
  brightness: 6,
  sharpen: true,
  adaptiveThreshold: true,
  thresholdBias: 16,
  thresholdWindow: 31,
  grayscaleBoost: 1.0,
  autoTrimBorders: true,
  suppressPencilMarks: true,
  denoise: true,
  highDpiUpscale: true,
};

function clamp(v: number, min = 0, max = 255): number {
  return v < min ? min : v > max ? max : v;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for preprocessing.'));
    img.src = src;
  });
}

function rgbaToGray(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
  }
  return gray;
}

/**
 * Computes target dimensions with gentle high-quality bicubic upscaling:
 * - Caps upscaling at 1.5x–1.8x for images narrower than 2000px so small English
 *   technical words inside Bengali text sharpen cleanly without stroke distortion.
 */
function computeTargetDimensions(
  w: number,
  h: number,
  highDpiUpscale: boolean
): { width: number; height: number; scale: number } {
  const maxDim = 3200;
  let scale = 1;

  if (highDpiUpscale && w < 2000) {
    if (w < 1100) {
      scale = 1.8;
    } else {
      scale = Math.max(1.5, Math.min(1.75, 2200 / w));
    }
  } else if (w < 1000) {
    scale = Math.min(1.6, 1200 / w);
  }

  const largestScaled = Math.max(w * scale, h * scale);
  if (largestScaled > maxDim) {
    scale = maxDim / Math.max(w, h);
  }

  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scale,
  };
}

/** High-quality bicubic-like canvas interpolation with white quiet-zone padding */
function drawUpscaled(
  img: HTMLImageElement,
  srcX: number,
  srcY: number,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  quietPad = 0
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = dstW + quietPad * 2;
  canvas.height = dstH + quietPad * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, srcX, srcY, srcW, srcH, quietPad, quietPad, dstW, dstH);
  return canvas;
}

/**
 * Automatically detects ONLY pure solid black/dark scanner margins (>85% dark pixels
 * across the entire row or column) along the outer edges (up to 5% cap).
 * Never trims faint shadows, top-edge question badges, or bold code lines.
 */
function detectBorderTrim(
  gray: Uint8Array,
  width: number,
  height: number
): BorderTrimInfo {
  const maxTrimX = Math.max(4, Math.round(width * 0.05));
  const maxTrimY = Math.max(4, Math.round(height * 0.05));

  // Pure dark scanner margin threshold (solid black/charcoal background, not printed ink on paper)
  const solidDarkPixelThresh = 95;
  const requiredDarkFraction = 0.85;

  const isSolidDarkRow = (y: number): boolean => {
    const rowOff = y * width;
    let dark = 0;
    const step = width > 1200 ? 2 : 1;
    let count = 0;
    for (let x = 0; x < width; x += step) {
      if (gray[rowOff + x] < solidDarkPixelThresh) dark++;
      count++;
    }
    return count > 0 && dark / count > requiredDarkFraction;
  };

  const isSolidDarkCol = (x: number): boolean => {
    let dark = 0;
    const step = height > 1200 ? 2 : 1;
    let count = 0;
    for (let y = 0; y < height; y += step) {
      if (gray[y * width + x] < solidDarkPixelThresh) dark++;
      count++;
    }
    return count > 0 && dark / count > requiredDarkFraction;
  };

  const scanEdge = (limit: number, check: (i: number) => boolean): number => {
    let trim = 0;
    // Stop strictly at the first row/column that is NOT a pure solid dark margin
    for (let i = 0; i < limit; i++) {
      if (check(i)) {
        trim = i + 1;
      } else {
        break;
      }
    }
    return trim;
  };

  let top = scanEdge(maxTrimY, (i) => isSolidDarkRow(i));
  let bottom = scanEdge(maxTrimY, (i) => isSolidDarkRow(height - 1 - i));
  let left = scanEdge(maxTrimX, (i) => isSolidDarkCol(i));
  let right = scanEdge(maxTrimX, (i) => isSolidDarkCol(width - 1 - i));

  // Ignore tiny 1–2px edges to avoid unnecessary crop churn
  if (top < 3) top = 0;
  if (bottom < 3) bottom = 0;
  if (left < 3) left = 0;
  if (right < 3) right = 0;

  const trimmed = top > 0 || right > 0 || bottom > 0 || left > 0;
  return { trimmed, top, right, bottom, left };
}

/**
 * Estimates local paper background brightness using a block-based 85th percentile grid
 * bilinearly interpolated back to full resolution. Dark printed ink never pulls the
 * background estimate down, while uneven shadows and book folds flatten to uniform white.
 */
function normalizeBackground(
  gray: Uint8Array,
  width: number,
  height: number,
  suppressPencilMarks: boolean
): Uint8Array {
  const blockSize = Math.max(32, Math.round(Math.min(width, height) / 18));
  const cols = Math.max(2, Math.ceil(width / blockSize));
  const rows = Math.max(2, Math.ceil(height / blockSize));
  const bgGrid = new Float32Array(cols * rows);
  const hist = new Uint32Array(256);

  for (let by = 0; by < rows; by++) {
    const y0 = by * blockSize;
    const y1 = Math.min(height, y0 + blockSize);
    for (let bx = 0; bx < cols; bx++) {
      const x0 = bx * blockSize;
      const x1 = Math.min(width, x0 + blockSize);
      hist.fill(0);
      let count = 0;
      const step = blockSize > 64 ? 2 : 1;
      for (let y = y0; y < y1; y += step) {
        const rowOff = y * width;
        for (let x = x0; x < x1; x += step) {
          hist[gray[rowOff + x]]++;
          count++;
        }
      }
      // 85th percentile = bright paper background in this tile
      let acc = 0;
      let p85 = 240;
      const target = count * 0.85;
      for (let v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= target) {
          p85 = v;
          break;
        }
      }
      bgGrid[by * cols + bx] = Math.max(60, p85);
    }
  }

  // Smooth the coarse background grid (3x3 box) to prevent tile seams
  const smoothed = new Float32Array(bgGrid.length);
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      let s = 0;
      let c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ny = by + dy;
          const nx = bx + dx;
          if (ny >= 0 && ny < rows && nx >= 0 && nx < cols) {
            s += bgGrid[ny * cols + nx];
            c++;
          }
        }
      }
      smoothed[by * cols + bx] = s / c;
    }
  }

  // Divide out local illumination and lift faint gray pencil marks / bleed-through
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < height; y++) {
    const fy = ((y + 0.5) / blockSize) - 0.5;
    const y0 = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
    const y1 = Math.max(0, Math.min(rows - 1, y0 + 1));
    const ty = Math.max(0, Math.min(1, fy - y0));
    const rowOff = y * width;

    for (let x = 0; x < width; x++) {
      const fx = ((x + 0.5) / blockSize) - 0.5;
      const x0 = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
      const x1 = Math.max(0, Math.min(cols - 1, x0 + 1));
      const tx = Math.max(0, Math.min(1, fx - x0));

      const topBg = smoothed[y0 * cols + x0] * (1 - tx) + smoothed[y0 * cols + x1] * tx;
      const botBg = smoothed[y1 * cols + x0] * (1 - tx) + smoothed[y1 * cols + x1] * tx;
      const bg = topBg * (1 - ty) + botBg * ty;

      // Normalized reflectance scaled to [0, 255] luminance
      let lum = (gray[rowOff + x] / bg) * 255;
      if (suppressPencilMarks) {
        // Light/medium gray graphite ticks & hand-drawn circles (normalized luminance > 145)
        // lift cleanly to pure white (255), leaving only dark printed ink (< 120) crisp.
        if (lum > 145) {
          lum = 255;
        } else if (lum >= 120) {
          const k = (lum - 120) / (145 - 120);
          lum = lum + k * k * (255 - lum);
        }
      }
      out[rowOff + x] = clamp(Math.round(lum));
    }
  }

  return out;
}

/**
 * Fast 3x3 outlier-only median filter:
 * Replaces isolated scanner dust/speck outliers (>48 delta from local median)
 * without eroding thin English character stems (`i`, `l`, `t`, `e`).
 */
function medianDenoise3x3(gray: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(gray.length);
  const win = new Uint8Array(9);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        out[idx] = gray[idx];
        continue;
      }
      const center = gray[idx];
      win[0] = gray[idx - width - 1];
      win[1] = gray[idx - width];
      win[2] = gray[idx - width + 1];
      win[3] = gray[idx - 1];
      win[4] = center;
      win[5] = gray[idx + 1];
      win[6] = gray[idx + width - 1];
      win[7] = gray[idx + width];
      win[8] = gray[idx + width + 1];

      for (let i = 1; i < 9; i++) {
        const key = win[i];
        let j = i - 1;
        while (j >= 0 && win[j] > key) {
          win[j + 1] = win[j];
          j--;
        }
        win[j + 1] = key;
      }

      const med = win[4];
      const diff = Math.abs(center - med);
      // Only suppress genuine isolated impulse noise; preserve clean printed glyph strokes untouched
      out[idx] = diff > 48 ? med : center;
    }
  }
  return out;
}

/** Percentile contrast stretching + brightness/contrast adjustment on grayscale buffer */
function enhanceGrayscale(gray: Uint8Array, contrast: number, brightness: number): Uint8Array {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = gray.length;
  const lowCutoff = total * 0.012;
  const highCutoff = total * 0.988;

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
    let v = ((gray[i] - minVal) * 255) / range;
    v = contrastFactor * (v + brightness - 128) + 128;
    out[i] = clamp(Math.round(v));
  }
  return out;
}

/** 3x3 unsharp mask sharpening for crisp printed strokes */
function sharpenGrayscale(gray: Uint8Array, width: number, height: number, amount = 0.65): Uint8Array {
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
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

/** Bradley-Roth integral-image adaptive thresholding tuned to preserve printed ink & drop faint pencil */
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
    const srcOff = (y - 1) * width;
    const dstOff = y * w1;
    const prevOff = (y - 1) * w1;
    for (let x = 1; x <= width; x++) {
      rowSum += gray[srcOff + (x - 1)];
      integral[dstOff + x] = integral[prevOff + x] + rowSum;
    }
  }

  const radius = Math.max(6, Math.floor(windowSize / 2));
  const t = Math.max(0.03, Math.min(0.42, biasPercent / 100));
  const out = new Uint8Array(gray.length);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    const rowOff = y * width;
    const iY1 = (y1 + 1) * w1;
    const iY0 = y0 * w1;
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[iY1 + (x1 + 1)] -
        integral[iY0 + (x1 + 1)] -
        integral[iY1 + x0] +
        integral[iY0 + x0];
      const mean = sum / count;
      const val = gray[rowOff + x];
      // Hard luminance cutoff lifts faint/medium gray graphite (>145) cleanly to pure white (255),
      // keeping only genuine dark printed ink (<120–145)
      out[rowOff + x] = val < mean * (1 - t) && val <= 145 ? 0 : 255;
    }
  }
  return out;
}

/**
 * Lightweight morphological cleanup on binarized mask:
 * Removes isolated 1px speckles / stray pencil dots while preserving real punctuation & glyphs.
 */
function removeIsolatedSpecks(binary: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(binary);
  for (let y = 1; y < height - 1; y++) {
    const rowOff = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = rowOff + x;
      if (binary[idx] !== 0) continue; // already white
      let blackNeighbors = 0;
      if (binary[idx - width - 1] === 0) blackNeighbors++;
      if (binary[idx - width] === 0) blackNeighbors++;
      if (binary[idx - width + 1] === 0) blackNeighbors++;
      if (binary[idx - 1] === 0) blackNeighbors++;
      if (binary[idx + 1] === 0) blackNeighbors++;
      if (binary[idx + width - 1] === 0) blackNeighbors++;
      if (binary[idx + width] === 0) blackNeighbors++;
      if (binary[idx + width + 1] === 0) blackNeighbors++;
      if (blackNeighbors === 0) {
        out[idx] = 255;
      }
    }
  }
  return out;
}

/**
 * White out any lingering 1–2px black specks along the very outer border frame
 * after cropping so Tesseract never emits stray `1` or `|` edge characters.
 */
function cleanOuterRim(binary: Uint8Array, width: number, height: number, rimPx = 4): void {
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      if (y < rimPx || y >= height - rimPx || x < rimPx || x >= width - rimPx) {
        binary[rowOff + x] = 255;
      }
    }
  }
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

/**
 * Vertical whitespace projection profile across the middle region (35%–65% width)
 * to automatically detect true 2-column exam papers vs single-column sheets
 * (even single-column sheets that happen to have 2-column MCQ options).
 */
export function detectColumnsFromBinary(
  binary: Uint8Array,
  width: number,
  height: number,
  layoutMode: OCRLayoutMode = 'auto'
): ColumnDetection {
  if (layoutMode === 'single') {
    return {
      detected: false,
      modeUsed: 'single',
      splitX: Math.round(width / 2),
      splitRatio: 0.5,
      gutterWidthPx: 0,
      confidence: 0,
    };
  }

  // Analyze body rows (skip top/bottom 6% margins and ignore solid-dark border/desk bands or horizontal rules)
  const y0 = Math.round(height * 0.08);
  const y1 = Math.round(height * 0.94);

  const validRows: number[] = [];
  for (let y = y0; y < y1; y++) {
    const rowOff = y * width;
    let rowDark = 0;
    let sampled = 0;
    for (let x = Math.round(width * 0.05); x < Math.round(width * 0.95); x += 4) {
      sampled++;
      if (binary[rowOff + x] < 128) rowDark++;
    }
    const frac = sampled > 0 ? rowDark / sampled : 0;
    // Skip completely blank rows and dark full-width scanner/desk bands or horizontal divider rules
    if (frac > 0.002 && frac < 0.45) {
      validRows.push(y);
    }
  }

  const effectiveRows = validRows.length > 20 ? validRows : Array.from({ length: Math.max(1, y1 - y0) }, (_, i) => y0 + i);
  const bodyH = Math.max(1, effectiveRows.length);

  // Sample vertical ink density for every x column across valid text-bearing rows
  const colDensity = new Float32Array(width);
  let activeColSum = 0;
  let activeColCount = 0;

  for (let x = 0; x < width; x++) {
    let ink = 0;
    for (let ri = 0; ri < effectiveRows.length; ri++) {
      if (binary[effectiveRows[ri] * width + x] < 128) ink++;
    }
    const d = ink / bodyH;
    colDensity[x] = d;
    if (d > 0.01) {
      activeColSum += d;
      activeColCount++;
    }
  }

  const avgActive = activeColCount > 0 ? activeColSum / activeColCount : 0.05;

  // Verify both left half and right half have real text content
  const calcRegionAvg = (ax: number, bx: number): number => {
    let s = 0;
    for (let x = ax; x < bx; x++) s += colDensity[x];
    return s / Math.max(1, bx - ax);
  };

  const searchX0 = Math.round(width * 0.35);
  const searchX1 = Math.round(width * 0.65);

  const leftAvg = calcRegionAvg(Math.round(width * 0.06), searchX0);
  const rightAvg = calcRegionAvg(searchX1, Math.round(width * 0.94));

  // Ignore pure vertical divider rule (1–3px solid black line inside gutter!)
  // Smooth minimally & allow a thin 1–4px divider rule inside a gutter if surrounding cols are empty
  const emptyThresh = Math.max(0.012, avgActive * 0.15);
  let bestStart = -1;
  let bestEnd = -1;
  let bestLen = 0;

  let curStart = -1;
  let darkRun = 0;
  for (let x = searchX0; x <= searchX1; x++) {
    const isEmpty = colDensity[x] <= emptyThresh;
    // Allow up to 4px wide vertical divider rule inside an otherwise white gutter
    const isThinDivider = !isEmpty && curStart !== -1 && darkRun < 4 && colDensity[x] > 0.35;
    if (isEmpty || isThinDivider) {
      if (curStart === -1) curStart = x;
      darkRun = isThinDivider ? darkRun + 1 : 0;
    } else if (curStart !== -1) {
      const end = x - 1 - darkRun;
      const len = end - curStart + 1;
      if (len > bestLen) {
        bestLen = len;
        bestStart = curStart;
        bestEnd = end;
      }
      curStart = -1;
      darkRun = 0;
    }
  }
  if (curStart !== -1) {
    const end = searchX1 - darkRun;
    const len = end - curStart + 1;
    if (len > bestLen) {
      bestLen = len;
      bestStart = curStart;
      bestEnd = end;
    }
  }

  // Row-level crossing check: count what % of text-bearing rows actually stay empty in the best gutter
  let splitX = Math.round(width / 2);
  let rowClearRatio = 0;
  if (bestLen > 0) {
    splitX = Math.round((bestStart + bestEnd) / 2);
    const bandHalf = Math.max(2, Math.min(12, Math.floor(bestLen * 0.35)));
    let textRows = 0;
    let clearRows = 0;

    for (let ri = 0; ri < effectiveRows.length; ri += 2) {
      const y = effectiveRows[ri];
      const rowOff = y * width;
      textRows++;

      let gutterInk = 0;
      let gutterPx = 0;
      for (let x = splitX - bandHalf; x <= splitX + bandHalf; x++) {
        if (x >= 0 && x < width) {
          gutterPx++;
          if (binary[rowOff + x] < 128) gutterInk++;
        }
      }
      // Allow a thin vertical divider rule (<= 4px wide) while still treating row as clear
      const effectiveInk = gutterInk <= 4 && bestLen > 12 ? 0 : gutterInk;
      if (gutterPx > 0 && effectiveInk / gutterPx <= 0.04) {
        clearRows++;
      }
    }
    rowClearRatio = textRows > 0 ? clearRows / textRows : 0;
  }

  const minGutterWidth = Math.max(14, Math.round(width * 0.016));
  const bothSidesHaveText = leftAvg > 0.012 && rightAvg > 0.012;
  const autoDetected =
    bestLen >= minGutterWidth && bothSidesHaveText && rowClearRatio >= 0.86;

  // Manual override to 2-column always splits cleanly (using best gutter if reasonable, else 50%)
  if (layoutMode === 'two-column') {
    const chosenSplit = bestLen >= 8 ? splitX : Math.round(width / 2);
    const pad = Math.round(Math.min(width * 0.008, Math.max(6, bestLen * 0.25)));
    return {
      detected: autoDetected,
      modeUsed: 'two-column',
      splitX: chosenSplit,
      splitRatio: chosenSplit / width,
      gutterWidthPx: bestLen,
      confidence: autoDetected ? Math.min(1, rowClearRatio) : 0.5,
      leftCrop: { x: 0, w: Math.min(width, chosenSplit + pad) },
      rightCrop: { x: Math.max(0, chosenSplit - pad), w: width - Math.max(0, chosenSplit - pad) },
    };
  }

  if (autoDetected) {
    // Safe slight overlap inside the clean gutter so edge punctuation/marks are never clipped
    const pad = Math.round(Math.min(bestLen * 0.25, width * 0.009));
    return {
      detected: true,
      modeUsed: 'two-column',
      splitX,
      splitRatio: splitX / width,
      gutterWidthPx: bestLen,
      confidence: Math.min(1, rowClearRatio),
      leftCrop: { x: 0, w: Math.min(width, splitX + pad) },
      rightCrop: { x: Math.max(0, splitX - pad), w: width - Math.max(0, splitX - pad) },
    };
  }

  return {
    detected: false,
    modeUsed: 'single',
    splitX,
    splitRatio: splitX / width,
    gutterWidthPx: bestLen,
    confidence: rowClearRatio,
  };
}

/** Crops an image data URL into left/right canvases with clean white quiet-zone padding */
export async function splitImageForColumns(
  imageDataUrl: string,
  columnDetection: ColumnDetection
): Promise<{ leftUrl: string; rightUrl: string }> {
  const img = await loadImage(imageDataUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;

  const leftRect = columnDetection.leftCrop ?? { x: 0, w: Math.round(w / 2) };
  const rightRect = columnDetection.rightCrop ?? { x: Math.round(w / 2), w: w - Math.round(w / 2) };

  const pad = 20;
  const cropRegion = (sx: number, sw: number): string => {
    const safeX = Math.max(0, Math.min(w - 1, Math.round(sx)));
    const safeW = Math.max(1, Math.min(w - safeX, Math.round(sw)));
    const canvas = document.createElement('canvas');
    canvas.width = safeW + pad * 2;
    canvas.height = h + pad * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, safeX, 0, safeW, h, pad, pad, safeW, h);
    return canvas.toDataURL('image/png');
  };

  return {
    leftUrl: cropRegion(leftRect.x, leftRect.w),
    rightUrl: cropRegion(rightRect.x, rightRect.w),
  };
}

export interface GeneratedVariants {
  original: string;
  enhanced: string;
  threshold: string;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  upscaleFactor: number;
  trimInfo: BorderTrimInfo;
  columnDetection: ColumnDetection;
  binaryMask: Uint8Array;
}

export async function generateOCRVariants(
  sourceDataUrl: string,
  settings: PreprocessSettings = DEFAULT_PREPROCESS_SETTINGS,
  layoutMode: OCRLayoutMode = 'auto'
): Promise<GeneratedVariants> {
  const img = await loadImage(sourceDataUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  // Step 1: Analyze outer margins on a lightweight working copy for border/shadow detection
  const probeScale = Math.min(1, 1400 / Math.max(srcW, srcH));
  const probeW = Math.max(1, Math.round(srcW * probeScale));
  const probeH = Math.max(1, Math.round(srcH * probeScale));
  const probeCanvas = drawUpscaled(img, 0, 0, srcW, srcH, probeW, probeH, 0);
  const probeCtx = probeCanvas.getContext('2d')!;
  const probeGray = rgbaToGray(probeCtx.getImageData(0, 0, probeW, probeH).data, probeW, probeH);

  let trimInfo: BorderTrimInfo = { trimmed: false, top: 0, right: 0, bottom: 0, left: 0 };
  if (settings.autoTrimBorders) {
    const rawTrim = detectBorderTrim(probeGray, probeW, probeH);
    trimInfo = {
      trimmed: rawTrim.trimmed,
      top: Math.round(rawTrim.top / probeScale),
      right: Math.round(rawTrim.right / probeScale),
      bottom: Math.round(rawTrim.bottom / probeScale),
      left: Math.round(rawTrim.left / probeScale),
    };
  }

  const cropX = trimInfo.left;
  const cropY = trimInfo.top;
  const cropW = Math.max(20, srcW - trimInfo.left - trimInfo.right);
  const cropH = Math.max(20, srcH - trimInfo.top - trimInfo.bottom);

  // Step 2: High-DPI upscaling (2x–2.5x if narrower than 2000px) with white quiet-zone padding
  const { width: scaledW, height: scaledH, scale } = computeTargetDimensions(
    cropW,
    cropH,
    settings.highDpiUpscale
  );
  const quietPad = 24;
  const baseCanvas = drawUpscaled(img, cropX, cropY, cropW, cropH, scaledW, scaledH, quietPad);
  const width = baseCanvas.width;
  const height = baseCanvas.height;
  const ctx = baseCanvas.getContext('2d')!;

  const original = baseCanvas.toDataURL('image/png');
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const rawGray = rgbaToGray(rgba, width, height);

  // Step 3: Enhanced pipeline — background normalization + pencil-mark suppression + outlier denoise + gentle contrast + mild sharpen
  let enhanced = normalizeBackground(rawGray, width, height, settings.suppressPencilMarks);
  if (settings.denoise) {
    enhanced = medianDenoise3x3(enhanced, width, height);
  }
  enhanced = enhanceGrayscale(enhanced, settings.contrast, settings.brightness);
  if (settings.sharpen) {
    // Mild unsharp mask (50% reduced from 0.58) keeps thin English strokes clean without ringing halos
    enhanced = sharpenGrayscale(enhanced, width, height, 0.29);
  }
  const enhancedUrl = grayToDataUrl(enhanced, width, height);

  // Step 4: Threshold pipeline — adaptive Bradley-Roth or global Otsu + isolated speck cleanup
  let binary: Uint8Array;
  if (settings.adaptiveThreshold) {
    binary = adaptiveBinarize(enhanced, width, height, settings.thresholdWindow, settings.thresholdBias);
  } else {
    const otsu = computeOtsuThreshold(enhanced);
    const baseThresh = clamp(otsu + (settings.thresholdBias - 16) * 2);
    const adjusted = settings.suppressPencilMarks ? Math.min(145, baseThresh) : baseThresh;
    binary = new Uint8Array(enhanced.length);
    for (let i = 0; i < enhanced.length; i++) {
      binary[i] = enhanced[i] < adjusted ? 0 : 255;
    }
  }
  if (settings.denoise) {
    binary = removeIsolatedSpecks(binary, width, height);
  }
  cleanOuterRim(binary, width, height, 6);
  const thresholdUrl = grayToDataUrl(binary, width, height);

  // Step 5: Smart 2-column whitespace gutter detection on the clean binary ink mask
  const columnDetection = detectColumnsFromBinary(binary, width, height, layoutMode);

  return {
    original,
    enhanced: enhancedUrl,
    threshold: thresholdUrl,
    width,
    height,
    sourceWidth: srcW,
    sourceHeight: srcH,
    upscaleFactor: Math.round(scale * 100) / 100,
    trimInfo,
    columnDetection,
    binaryMask: binary,
  };
}
