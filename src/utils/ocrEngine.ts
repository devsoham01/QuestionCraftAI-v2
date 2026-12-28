import { createWorker, PSM } from 'tesseract.js';
import type { LoggerMessage, Worker } from 'tesseract.js';
import type { OCRLanguage, OCRVariantKey } from '../types';
import { cleanOCRText, countLines, countWords } from './textHelpers';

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
}

let activeWorker: Worker | null = null;
let activeLang: OCRLanguage | null = null;
let currentProgressHandler: ((msg: LoggerMessage) => void) | null = null;

function formatStatus(status: string): string {
  switch (status) {
    case 'loading tesseract core':
      return 'Loading OCR engine…';
    case 'initializing tesseract':
      return 'Initializing engine…';
    case 'loading language traineddata':
      return 'Loading language model…';
    case 'initializing api':
      return 'Preparing recognition…';
    case 'recognizing text':
      return 'Recognizing text…';
    default:
      return status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Processing…';
  }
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
  });

  activeWorker = worker;
  activeLang = language;
  return worker;
}

export async function runOCRVariant(
  imageDataUrl: string,
  language: OCRLanguage,
  variant: OCRVariantKey,
  onProgress: (update: OCRProgressUpdate) => void
): Promise<SingleOCRResult> {
  const start = performance.now();
  onProgress({ variant, progress: 5, statusMessage: 'Preparing OCR worker…' });

  const worker = await getOrCreateWorker(language, (statusMessage, progress) => {
    onProgress({
      variant,
      progress: Math.max(5, Math.min(98, progress)),
      statusMessage,
    });
  });

  const result = await worker.recognize(imageDataUrl);
  const rawText = result.data.text || '';
  const cleaned = cleanOCRText(rawText);
  const confidence = Math.round((result.data.confidence || 0) * 10) / 10;
  const durationMs = Math.round(performance.now() - start);

  onProgress({ variant, progress: 100, statusMessage: 'Complete' });

  return {
    text: cleaned,
    confidence,
    wordCount: countWords(cleaned),
    lineCount: countLines(cleaned),
    durationMs,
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
