import { createWorker, PSM } from 'tesseract.js';
import type { LoggerMessage, Worker } from 'tesseract.js';
import type { ColumnDetection, OCRLanguage, OCRVariantKey } from '../types';
import { splitImageForColumns } from './imagePreprocess';
import { countLines, countWords, sanitizeOCRText } from './textHelpers';

export interface OCRProgressUpdate {
  variant: OCRVariantKey;
  progress: number;
  statusMessage: string;
}

export interface SingleOCRResult {
  text: string;
  confidence: number;
  wordCount: number;
  lineCount: number;
  durationMs: number;
  layoutUsed: 'single' | 'two-column';
}

let activeWorker: Worker | null = null;
let activeLang: OCRLanguage | null = null;
let currentProgressHandler: ((msg: LoggerMessage) => void) | null = null;

function formatStatus(status: string, prefix = ''): string {
  let label: string;
  switch (status) {
    case 'loading tesseract core':
      label = 'Loading OCR engine…';
      break;
    case 'initializing tesseract':
      label = 'Initializing engine…';
      break;
    case 'loading language traineddata':
      label = 'Loading language model…';
      break;
    case 'initializing api':
      label = 'Preparing recognition…';
      break;
    case 'recognizing text':
      label = 'Recognizing text…';
      break;
    default:
      label = status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Processing…';
  }
  return prefix ? `${prefix}: ${label}` : label;
}

async function getOrCreateWorker(
  language: OCRLanguage,
  onStatus: (statusMessage: string, progress: number) => void
): Promise<Worker> {
  if (activeWorker && activeLang === language) {
    currentProgressHandler = (m: LoggerMessage) => {
      onStatus(formatStatus(m.status), Math.round((m.progress || 0) * 100));
    };
    return activeWorker;
  }

  if (activeWorker) {
    try {
      await activeWorker.terminate();
    } catch {
      // ignore termination failure
    }
    activeWorker = null;
    activeLang = null;
  }

  currentProgressHandler = (m: LoggerMessage) => {
    onStatus(formatStatus(m.status), Math.round((m.progress || 0) * 100));
  };

  const baseOrigin = window.location.origin;

  const worker = await createWorker(language, 1, {
    workerPath: `${baseOrigin}/tesseract/worker.min.js`,
    corePath: `${baseOrigin}/tesseract`,
    langPath: `${baseOrigin}/tessdata`,
    gzip: true,
    workerBlobURL: false,
    logger: (m: LoggerMessage) => {
      if (currentProgressHandler) currentProgressHandler(m);
    },
  });

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
    preserve_interword_spaces: '1',
    user_defined_dpi: '300',
  });

  activeWorker = worker;
  activeLang = language;
  return worker;
}

/**
 * Runs Tesseract.js OCR on a processed image variant.
 * When `columnDetection.modeUsed === 'two-column'`, splits the image into Left and Right
 * columns with safe padding, recognizes Left top-to-bottom first then Right top-to-bottom,
 * merges in proper reading order, and applies the smart post-OCR sanitizer automatically.
 */
export async function runOCRVariant(
  imageDataUrl: string,
  language: OCRLanguage,
  variant: OCRVariantKey,
  onProgress: (update: OCRProgressUpdate) => void,
  columnDetection?: ColumnDetection
): Promise<SingleOCRResult> {
  const start = performance.now();
  onProgress({ variant, progress: 5, statusMessage: 'Preparing OCR worker…' });

  const worker = await getOrCreateWorker(language, (statusMessage, progress) => {
    onProgress({
      variant,
      progress: Math.max(5, Math.min(96, progress)),
      statusMessage,
    });
  });

  // Always re-affirm code-indentation-preserving spacing & DPI before recognition
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
    preserve_interword_spaces: '1',
    user_defined_dpi: '300',
  });

  let rawText = '';
  let confidence = 0;
  const layoutUsed: 'single' | 'two-column' =
    columnDetection?.modeUsed === 'two-column' ? 'two-column' : 'single';

  if (layoutUsed === 'two-column' && columnDetection) {
    const { leftUrl, rightUrl } = await splitImageForColumns(imageDataUrl, columnDetection);

    currentProgressHandler = (m: LoggerMessage) => {
      const p = Math.round((m.progress || 0) * 45);
      onProgress({
        variant,
        progress: Math.max(6, Math.min(48, 5 + p)),
        statusMessage: formatStatus(m.status, 'Left col'),
      });
    };
    const leftRes = await worker.recognize(leftUrl);
    const leftText = sanitizeOCRText(leftRes.data.text || '');
    const leftWords = countWords(leftText);
    const leftConf = leftRes.data.confidence || 0;

    currentProgressHandler = (m: LoggerMessage) => {
      const p = Math.round((m.progress || 0) * 45);
      onProgress({
        variant,
        progress: Math.max(50, Math.min(96, 50 + p)),
        statusMessage: formatStatus(m.status, 'Right col'),
      });
    };
    const rightRes = await worker.recognize(rightUrl);
    const rightText = sanitizeOCRText(rightRes.data.text || '');
    const rightWords = countWords(rightText);
    const rightConf = rightRes.data.confidence || 0;

    // Merge left column first, then right column in exact reading order
    rawText = [leftText, rightText].filter(Boolean).join('\n\n');
    const totalWords = leftWords + rightWords;
    confidence =
      totalWords > 0
        ? Math.round(((leftConf * leftWords + rightConf * rightWords) / totalWords) * 10) / 10
        : Math.round(((leftConf + rightConf) / 2) * 10) / 10;
  } else {
    const result = await worker.recognize(imageDataUrl);
    rawText = result.data.text || '';
    confidence = Math.round((result.data.confidence || 0) * 10) / 10;
  }

  // Automatic smart post-OCR sanitizer pass before displaying in comparison cards or editor
  const cleaned = sanitizeOCRText(rawText);
  const durationMs = Math.round(performance.now() - start);

  onProgress({ variant, progress: 100, statusMessage: 'Complete' });

  return {
    text: cleaned,
    confidence,
    wordCount: countWords(cleaned),
    lineCount: countLines(cleaned),
    durationMs,
    layoutUsed,
  };
}

export async function terminateOCRWorker(): Promise<void> {
  if (activeWorker) {
    try {
      await activeWorker.terminate();
    } catch {
      // ignore
    }
    activeWorker = null;
    activeLang = null;
  }
}
