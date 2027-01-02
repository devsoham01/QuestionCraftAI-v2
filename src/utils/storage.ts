import type { ExamMetadata, OCRDocument, Question, QuestionPaper } from '../types';
import { createId } from './textHelpers';

const STORAGE_KEYS = {
  questions: 'questioncraft_questions_v1',
  papers: 'questioncraft_papers_v1',
  ocrDocs: 'questioncraft_ocr_docs_v1',
  activePaperId: 'questioncraft_active_paper_v1',
};

export const MAX_OCR_HISTORY = 3;
export const MAX_SAVED_PAPERS = 3;
const MAX_THUMB_DATA_URL_LEN = 150_000;

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJSON<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn('localStorage write failed:', err);
    return false;
  }
}

function sanitizeOCRDocForStorage(doc: OCRDocument): OCRDocument {
  // Never store large raw image blobs in localStorage history; keep only lightweight JPEG thumbnails
  const thumb = doc.previewImageDataUrl;
  const keepThumb =
    typeof thumb === 'string' &&
    thumb.startsWith('data:image/jpeg') &&
    thumb.length <= MAX_THUMB_DATA_URL_LEN;
  if (thumb && !keepThumb) {
    return { ...doc, previewImageDataUrl: undefined };
  }
  return doc;
}

function trimOldestOCRHistoryForQuota(): boolean {
  const existing = readJSON<OCRDocument[]>(STORAGE_KEYS.ocrDocs, []);
  if (existing.length === 0) return false;
  // First strip thumbnails, then drop oldest entries from the tail
  const noThumbs = existing.map((d) => ({ ...d, previewImageDataUrl: undefined }));
  if (noThumbs.some((d, i) => d.previewImageDataUrl !== existing[i].previewImageDataUrl)) {
    if (writeJSON(STORAGE_KEYS.ocrDocs, noThumbs.slice(0, Math.max(0, existing.length - 1)))) {
      return true;
    }
  }
  return writeJSON(STORAGE_KEYS.ocrDocs, existing.slice(0, Math.max(0, existing.length - 1)));
}

function writeWithOCRQuotaRetry<T>(key: string, value: T): boolean {
  if (writeJSON(key, value)) return true;
  for (let attempt = 0; attempt < MAX_OCR_HISTORY; attempt++) {
    if (!trimOldestOCRHistoryForQuota()) break;
    if (writeJSON(key, value)) return true;
  }
  return false;
}

export function loadQuestions(): Question[] {
  return readJSON<Question[]>(STORAGE_KEYS.questions, []);
}

export function saveQuestions(questions: Question[]): void {
  writeWithOCRQuotaRetry(STORAGE_KEYS.questions, questions);
}

export function loadOCRDocuments(): OCRDocument[] {
  const loaded = readJSON<OCRDocument[]>(STORAGE_KEYS.ocrDocs, []);
  return Array.isArray(loaded)
    ? loaded.slice(0, MAX_OCR_HISTORY).map(sanitizeOCRDocForStorage)
    : [];
}

export function saveOCRDocuments(docs: OCRDocument[]): void {
  // Keep strictly the 3 most recent OCR extractions and strip any large raw image blobs
  const capped = docs.slice(0, MAX_OCR_HISTORY).map(sanitizeOCRDocForStorage);
  if (writeJSON(STORAGE_KEYS.ocrDocs, capped)) return;

  // Quota fallback 1: progressively drop older entries from the tail while keeping thumbnails on newest
  for (let count = capped.length - 1; count >= 1; count--) {
    if (writeJSON(STORAGE_KEYS.ocrDocs, capped.slice(0, count))) return;
  }

  // Quota fallback 2: drop thumbnails so extracted text & questions still save safely
  const textOnly = capped.map((d) => ({ ...d, previewImageDataUrl: undefined }));
  for (let count = textOnly.length; count >= 0; count--) {
    if (writeJSON(STORAGE_KEYS.ocrDocs, textOnly.slice(0, count))) return;
  }
}

/**
 * Downscales an uploaded image data URL into a lightweight JPEG thumbnail
 * suitable for storing inside localStorage OCR history snapshots.
 */
export function createPreviewThumbnail(
  dataUrl: string,
  maxWidth = 720,
  quality = 0.72
): Promise<string> {
  return new Promise((resolve) => {
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      resolve('');
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}

export function defaultMetadata(): ExamMetadata {
  return {
    institutionName: 'Greenfield Academy',
    institutionAddress: 'Department of Academics · Annual Examination Cell',
    examName: 'First Semester Examination — 2026',
    className: 'Class X',
    subject: 'Science / Computer Applications',
    customRightNote: '',
    duration: '2 Hours 30 Minutes',
    fullMarks: 0,
    autoFullMarks: true,
    examDate: '',
    paperCode: 'QC-101',
    footerLeft: 'Read all instructions carefully before writing.',
    footerRight: 'Best of luck',
    showRunningHeader: true,
    showPageNumbers: true,
    showEndMarker: true,
    endMarkerText: '— End of Question Paper —',
    marginPreset: 'normal',
    fontStyle: 'bilingual',
    mcqLayout: 'auto',
    numberingMode: 'section',
    numeralScript: 'latin',
    showSectionTotals: true,
  };
}

export function createBlankPaper(title = 'New Question Paper'): QuestionPaper {
  const now = new Date().toISOString();
  return {
    id: createId('paper'),
    title,
    metadata: defaultMetadata(),
    instructions: [
      'All questions are compulsory unless stated otherwise.',
      'Figures in the right-hand margin indicate full marks.',
      'Write neat, legible answers and clearly mark question numbers.',
    ],
    sections: [
      {
        id: createId('sec'),
        title: 'Section A',
        subtitle: 'Multiple Choice Questions — Choose the correct answer.',
        questions: [],
      },
      {
        id: createId('sec'),
        title: 'Section B',
        subtitle: 'Short Answer Questions — Answer briefly.',
        questions: [],
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export function loadPapers(): QuestionPaper[] {
  const existing = readJSON<QuestionPaper[]>(STORAGE_KEYS.papers, []);
  if (existing.length === 0) {
    return [createBlankPaper('Semester I Examination Paper')];
  }
  return existing.slice(0, MAX_SAVED_PAPERS).map((p) => ({
    ...p,
    metadata: {
      ...p.metadata,
      autoFullMarks: p.metadata.autoFullMarks ?? true,
    },
  }));
}

export function savePapers(papers: QuestionPaper[]): void {
  writeWithOCRQuotaRetry(STORAGE_KEYS.papers, papers.slice(0, MAX_SAVED_PAPERS));
}

export function loadActivePaperId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.activePaperId);
  } catch {
    return null;
  }
}

export function saveActivePaperId(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.activePaperId, id);
  } catch {
    // ignore
  }
}

export function exportBankAsJSON(questions: Question[]): void {
  const payload = {
    app: 'QuestionCraft AI',
    version: 1,
    exportedAt: new Date().toISOString(),
    questions,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `questioncraft-bank-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
