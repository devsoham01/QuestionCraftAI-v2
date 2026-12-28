import type { OCRLanguage } from '../types';

export interface SampleDocumentAsset {
  id: string;
  title: string;
  subtitle: string;
  language: OCRLanguage;
  imageUrl: string;
  fileName: string;
}

/**
 * Real educational document PNG images stored under /public/samples/.
 * Clicking one loads the actual image into OCR Studio and runs REAL Tesseract OCR —
 * zero pre-baked or simulated OCR text.
 */
export const SAMPLE_DOCUMENTS: SampleDocumentAsset[] = [
  {
    id: 'sample_en_cs',
    title: 'Computer Science Question Paper (English)',
    subtitle: 'MCQs, Fill in the Blanks, True/False, Match, Short & Long questions',
    language: 'eng',
    imageUrl: '/samples/english-exam-sample.png',
    fileName: 'english-exam-sample.png',
  },
  {
    id: 'sample_bn_mixed',
    title: 'Mixed Bengali & English Sheet (বাংলা + English)',
    subtitle: 'Bilingual science & literature questions with Bengali MCQ options',
    language: 'ben+eng',
    imageUrl: '/samples/bengali-mixed-sample.png',
    fileName: 'bengali-mixed-sample.png',
  },
];

export const INSTRUCTION_PRESETS: Record<'english' | 'bengali' | 'bilingual', string[]> = {
  english: [
    'All questions are compulsory unless stated otherwise.',
    'Figures in the right-hand margin indicate full marks.',
    'Write neat, legible answers and clearly mark question numbers.',
    'For MCQs, write the correct option letter along with the answer.',
  ],
  bengali: [
    'সকল প্রশ্নের উত্তর দেওয়া আবশ্যিক, যদি না অন্যথা নির্দেশিত থাকে।',
    'ডানদিকের মার্জিনে প্রদত্ত সংখ্যা প্রশ্নের পূর্ণমান নির্দেশ করে।',
    'পরিচ্ছন্ন ও স্পষ্ট হস্তাক্ষরে উত্তর লেখো এবং প্রশ্ন নম্বর স্পষ্টভাবে উল্লেখ করো।',
  ],
  bilingual: [
    'All questions are compulsory. (সকল প্রশ্নের উত্তর দেওয়া আবশ্যিক।)',
    'Figures in the margin indicate full marks. (মার্জিনের সংখ্যা পূর্ণমান নির্দেশ করে।)',
    'Write clear answers with proper question numbers.',
  ],
};
