export type QuestionType =
  | 'mcq'
  | 'short'
  | 'long'
  | 'fill_blank'
  | 'true_false'
  | 'match'
  | 'numbered'
  | 'multi_part';

export type ContentLanguage = 'en' | 'bn' | 'mixed';

export type OCRLanguage = 'eng' | 'ben' | 'ben+eng';

export type OCRVariantKey = 'original' | 'enhanced' | 'threshold';

export type OCRLayoutMode = 'auto' | 'single' | 'two-column';

export type AppRoute = 'dashboard' | 'ocr' | 'bank' | 'builder';

export interface ColumnDetection {
  detected: boolean;
  modeUsed: 'single' | 'two-column';
  splitX: number; // pixel x on processed image
  splitRatio: number; // 0..1
  gutterWidthPx: number;
  confidence: number; // 0..1
  leftCrop?: { x: number; w: number };
  rightCrop?: { x: number; w: number };
}

export interface BorderTrimInfo {
  trimmed: boolean;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface MCQOption {
  id: string;
  label: string; // e.g., 'A', 'B', 'C', 'D' or 'ক', 'খ', 'গ', 'ঘ'
  text: string;
  isCorrect?: boolean;
}

export interface SubQuestion {
  id: string;
  label: string; // e.g., '(a)', '(b)', '(ক)', '(খ)'
  text: string;
  marks: number;
}

export interface MatchPair {
  id: string;
  left: string;
  right: string;
}

export interface Question {
  id: string;
  originalNumber?: string;
  type: QuestionType;
  language: ContentLanguage;
  text: string;
  options: MCQOption[];
  subQuestions: SubQuestion[];
  matchPairs: MatchPair[];
  marks: number;
  subject?: string;
  chapter?: string;
  tags: string[];
  answerNote?: string;
  sourceDocId?: string;
  sourceDocName?: string;
  confidence?: number;
  createdAt: string;
  updatedAt: string;
}

export interface OCRVariantResult {
  key: OCRVariantKey;
  label: string;
  description: string;
  imageDataUrl: string;
  text: string;
  confidence: number;
  wordCount: number;
  lineCount: number;
  status: 'idle' | 'processing' | 'done' | 'error';
  progress: number;
  statusMessage?: string;
  error?: string;
  durationMs?: number;
  layoutUsed?: 'single' | 'two-column';
}

export interface PreprocessSettings {
  contrast: number; // -50 to 100
  brightness: number; // -50 to 50
  sharpen: boolean;
  adaptiveThreshold: boolean;
  thresholdBias: number; // 0 to 40 (higher = darker threshold / suppresses fainter pencil)
  thresholdWindow: number; // odd window size like 15, 25, 35
  grayscaleBoost: number; // 0 to 2
  autoTrimBorders: boolean;
  suppressPencilMarks: boolean;
  denoise: boolean;
  highDpiUpscale: boolean;
}

export interface OCRDocument {
  id: string;
  fileName: string;
  language: OCRLanguage;
  createdAt: string;
  selectedVariant: OCRVariantKey;
  editedText: string;
  variants: Record<OCRVariantKey, {
    text: string;
    confidence: number;
    wordCount: number;
    durationMs?: number;
  }>;
  detectedCount: number;
  /** Compressed preview thumbnail data URL so restored scans display their image without blowing localStorage quota */
  previewImageDataUrl?: string;
  layoutMode?: OCRLayoutMode;
  detectedQuestions?: Question[];
  unassignedLines?: string[];
}

export interface ExamMetadata {
  institutionName: string;
  institutionAddress: string;
  examName: string;
  className: string;
  subject: string;
  /** @deprecated Legacy field kept optional for backward compatibility with saved papers */
  semester?: string;
  customRightNote?: string;
  duration: string;
  fullMarks: number;
  /** When true (default), Full Marks auto-calculates from the sum of all section/question marks */
  autoFullMarks?: boolean;
  examDate: string;
  paperCode: string;
  footerLeft: string;
  footerRight: string;
  showRunningHeader: boolean;
  showPageNumbers: boolean;
  showEndMarker: boolean;
  endMarkerText: string;
  marginPreset: 'narrow' | 'normal' | 'wide';
  fontStyle: 'serif' | 'sans' | 'bilingual';
  mcqLayout: 'auto' | '1-col' | '2-col' | '4-col';
  numberingMode: 'section' | 'continuous';
  numeralScript: 'latin' | 'bengali';
  showSectionTotals: boolean;
}

export interface PaperQuestion {
  id: string;
  sourceQuestionId?: string;
  type: QuestionType;
  language: ContentLanguage;
  text: string;
  options: MCQOption[];
  subQuestions: SubQuestion[];
  matchPairs: MatchPair[];
  marks: number;
  customNumber?: string;
  /** Teacher-only answer key / marking note (never printed on the student Question Paper) */
  answerNote?: string;
}

export interface PaperSection {
  id: string;
  title: string;
  subtitle: string;
  questions: PaperQuestion[];
}

export interface QuestionPaper {
  id: string;
  title: string;
  metadata: ExamMetadata;
  instructions: string[];
  sections: PaperSection[];
  /** Optional general answer key notes displayed on the Answer Sheet tab/export */
  answerSheetNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, { label: string; short: string; bn: string }> = {
  mcq: { label: 'Multiple Choice (MCQ)', short: 'MCQ', bn: 'বহুনির্বাচনী' },
  short: { label: 'Short Answer', short: 'Short', bn: 'সংক্ষিপ্ত প্রশ্ন' },
  long: { label: 'Long Answer', short: 'Long', bn: 'রচনামূলক প্রশ্ন' },
  fill_blank: { label: 'Fill in the Blanks', short: 'Blanks', bn: 'শূন্যস্থান পূরণ' },
  true_false: { label: 'True or False', short: 'T / F', bn: 'সত্য / মিথ্যা' },
  match: { label: 'Match the Following', short: 'Match', bn: 'মিল করো' },
  numbered: { label: 'Numbered Question', short: 'Numbered', bn: 'নম্বরযুক্ত প্রশ্ন' },
  multi_part: { label: 'Multi-part / Sub-questions', short: 'Multi-part', bn: 'উপ-প্রশ্নসহ' },
};

export const QUESTION_TYPES: QuestionType[] = [
  'mcq',
  'short',
  'long',
  'fill_blank',
  'true_false',
  'match',
  'numbered',
  'multi_part',
];
