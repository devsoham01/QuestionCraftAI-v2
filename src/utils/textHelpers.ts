import { diffWords } from 'diff';
import type { ContentLanguage } from '../types';

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BENGALI_DIGIT_MAP: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

export function bengaliToLatinDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => BENGALI_DIGIT_MAP[ch] ?? ch);
}

export function latinToBengaliDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => BENGALI_DIGITS[Number(d)] ?? d);
}

export function formatNumberForScript(n: number, script: 'latin' | 'bengali'): string {
  return script === 'bengali' ? latinToBengaliDigits(n) : String(n);
}

export function detectLanguage(text: string): ContentLanguage {
  const bnChars = (text.match(/[\u0980-\u09FF]/g) || []).length;
  const enChars = (text.match(/[A-Za-z]/g) || []).length;
  const total = bnChars + enChars;
  if (total === 0) return 'en';
  const bnRatio = bnChars / total;
  if (bnRatio >= 0.72) return 'bn';
  if (bnRatio <= 0.15) return 'en';
  return 'mixed';
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function countLines(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
}

/** Light cleanup of common OCR whitespace artifacts without altering real words */
export function cleanOCRText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\u200B|\uFEFF/g, '') // zero-width junk
    .replace(/[ \t]+\n/g, '\n') // trailing spaces
    .replace(/\n{3,}/g, '\n\n') // excessive blank lines
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim();
}

export function createId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface DiffSegment {
  value: string;
  added?: boolean;
  removed?: boolean;
}

export function computeWordDiff(baseline: string, target: string): DiffSegment[] {
  return diffWords(baseline, target).map((part) => ({
    value: part.value,
    added: part.added,
    removed: part.removed,
  }));
}

export function getOptionLabel(index: number, script: 'latin' | 'bengali' = 'latin'): string {
  const latinLabels = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const bnLabels = ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ', 'ছ', 'জ'];
  const arr = script === 'bengali' ? bnLabels : latinLabels;
  return arr[index] ?? String(index + 1);
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function escapeCsvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export function getMarksTotal(questions: Array<{ marks: number }>): number {
  return questions.reduce((sum, q) => sum + (Number.isFinite(q.marks) ? q.marks : 0), 0);
}
