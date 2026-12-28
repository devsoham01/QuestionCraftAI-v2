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

/** Detects whether a line looks like a programming code snippet (Python, JS, C, SQL, etc.) */
export function isCodeLine(rawLine: string): boolean {
  const trimmed = rawLine.trim();
  if (!trimmed) return false;
  // Explicit MCQ markers or numbered prose questions should not be misclassified as code
  if (/^(?:\(?[A-Ea-eক-ঙ]\)|[A-Ea-eক-ঙ][.):।])\s+/.test(trimmed)) return false;
  if (/^(?:[0-9০-৯]{1,3}[.):।]|Q\.)\s+.*[\u0980-\u09FF]/.test(trimmed)) return false;

  const codeStarts = [
    /^(?:def|class|for|while|if|elif|else|return|print|input|import|from|try|except|finally|with|pass|break|continue|lambda)\b/,
    /^(?:#include|int\s+main|void\s+\w+|printf|scanf|cout|cin|System\.out|console\.log|function|const|let|var)\b/,
    /^(?:SELECT|INSERT|UPDATE|DELETE|CREATE\s+TABLE|DROP\s+TABLE)\b/i,
    /^[a-zA-Z_][a-zA-Z0-9_]*\s*(?:\[[^\]]+\])?\s*(?:=|\+=|-=|\*=|\/=)\s*[^=]/,
    /^[a-zA-Z_][a-zA-Z0-9_.]*\([^)]*\)\s*;?$/,
    /^[{}()[\]]+\s*;?$/,
  ];
  if (codeStarts.some((re) => re.test(trimmed))) {
    // Reject normal English prose starting with "for example", "if you", "from the", "with a", "return to"
    if (/^(?:for\s+(?:example|the|a|an|each\s+of|which)|if\s+(?:you|the|a|an|it|not)|from\s+(?:the|a|an)|with\s+(?:a|an|the|one)|return\s+(?:the|to)|class\s+[IVX0-9]+|print\s+(?:the|a))/i.test(trimmed)) {
      if (!/[=:;(){}\[\]]/.test(trimmed)) return false;
    }
    return true;
  }
  return false;
}

/**
 * Splits a question stem into prose/code segments so multi-line code blocks
 * render cleanly in monospace without altering normal question prose.
 */
export interface StemSegment {
  kind: 'prose' | 'code';
  content: string;
}

export function splitStemSegments(stem: string): StemSegment[] {
  const lines = stem.split('\n');
  if (lines.length === 1 && !isCodeLine(lines[0])) {
    return [{ kind: 'prose', content: stem }];
  }

  const segments: StemSegment[] = [];
  let currentKind: 'prose' | 'code' | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (buffer.length > 0 && currentKind) {
      const text = buffer.join('\n').trimEnd();
      if (text.trim()) segments.push({ kind: currentKind, content: text });
    }
    buffer = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (currentKind === 'code') buffer.push('');
      continue;
    }
    const indented = /^\s{2,}\S/.test(line);
    const kind: 'prose' | 'code' =
      isCodeLine(line) || (currentKind === 'code' && indented) ? 'code' : 'prose';

    if (kind !== currentKind) {
      flush();
      currentKind = kind;
    }
    buffer.push(kind === 'code' ? line : trimmed);
  }
  flush();

  return segments.length > 0 ? segments : [{ kind: 'prose', content: stem }];
}

const CIRCLED_MCQ_CLASS = 'Ⓐⓐ🅐🅰Ⓑⓑ🅑🅱Ⓒⓒ🅒Ⓓⓓ🅓Ⓔⓔ®©@';
const POSITIONAL_LABELS = ['(A)', '(B)', '(C)', '(D)', '(E)'];

const LINE_START_CIRCLED_OPT_RE = new RegExp(
  `^(\\s*)(?:\\(([${CIRCLED_MCQ_CLASS}])\\)|([${CIRCLED_MCQ_CLASS}])[.)]?)\\s*(\\S.*)$`
);

const LINE_START_EXPLICIT_OPT_RE =
  /^(\s*)(?:\(([A-E])\)|([A-E])[.)])\s+(\S.*)$/;

const INLINE_ANY_OPT_RE = new RegExp(
  `(^|\\s{1,})(?:\\(([A-E${CIRCLED_MCQ_CLASS}])\\)|([${CIRCLED_MCQ_CLASS}])[.)]?|([A-E])[.)])\\s*(?=\\S)`,
  'g'
);

const NUMERIC_QUESTION_RE =
  /^\s*(?:(?:Q(?:uestion)?\.?\s*|প্রশ্ন\s*)?[0-9০-৯]{1,3}\s*[.):।\-]\s+|Q\.\s+|প্রশ্ন\s*[:\-]\s+)/i;

function isShortOptionLineCandidate(rawLine: string): boolean {
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.length > 96) return false;
  // Never treat numbered questions (8., 9., 10., ..., 14.) as option lines
  if (NUMERIC_QUESTION_RE.test(trimmed)) return false;
  // Never treat copyright notices (e.g., `© 2026 School Name`) as MCQ options
  if (/^©\s*(?:19|20)\d{2}\b/.test(trimmed)) return false;
  // Full question sentences ending with `?` are not option lines
  if (/\?\s*$/.test(trimmed)) return false;
  return LINE_START_CIRCLED_OPT_RE.test(rawLine) || LINE_START_EXPLICIT_OPT_RE.test(rawLine);
}

/**
 * Strict, option-grid-aware normalizer for circled MCQ markers:
 * - Only normalizes circled glyphs (Ⓐ, Ⓑ, Ⓒ, Ⓓ, @, ®, ©) into (A)–(D) when they appear
 *   inside an actual option grid:
 *     1. 2 or more option markers on the same line (inline grid), OR
 *     2. 2 or more consecutive short option lines (vertical grid).
 * - Maps circled markers strictly positionally (1st → (A), 2nd → (B), 3rd → (C), 4th → (D))
 *   while preserving any explicit (A)/(B)/(C)/(D) anchor letters already present.
 * - Never touches question numbers (8, 9, 10, 11, 12, 13, 14) or standalone symbols.
 */
function normalizeCircledMCQMarkers(lines: string[]): string[] {
  const out = [...lines];

  // Pass 1: Normalize line-start glued markers ONLY when part of a valid explicit option sequence
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i].replace(/^(\s*\([A-Eক-ঙ]\))(?=[A-Za-z0-9\u0980-\u09FF"'])/, '$1 ');
  }

  // Pass 2: Inline option grids (2 or more option markers on the same line)
  const handledInline = new Set<number>();
  for (let i = 0; i < out.length; i++) {
    const line = out[i];
    if (!line.trim() || NUMERIC_QUESTION_RE.test(line)) continue;

    // Require at least one circled glyph to consider rewriting
    const hasCircled = new RegExp(`[${CIRCLED_MCQ_CLASS}]`).test(line);
    if (!hasCircled) continue;

    INLINE_ANY_OPT_RE.lastIndex = 0;
    const hits: Array<{
      start: number;
      end: number;
      lead: string;
      explicitLetter?: string;
      isCircled: boolean;
    }> = [];

    let m: RegExpExecArray | null;
    while ((m = INLINE_ANY_OPT_RE.exec(line)) !== null) {
      const lead = m[1] || '';
      const parenToken = m[2];
      const bareCircled = m[3];
      const bareExplicit = m[4];
      const isCircled = Boolean(bareCircled || (parenToken && new RegExp(`[${CIRCLED_MCQ_CLASS}]`).test(parenToken)));
      const explicitLetter = !isCircled ? (parenToken || bareExplicit) : undefined;

      // Require >=2 spaces before non-start inline markers so mid-word `@` (e.g., emails) is never split
      if (m.index > 0 && lead.length < 2 && isCircled && !/^[Ⓐⓐ🅐🅰Ⓑⓑ🅑🅱Ⓒⓒ🅒Ⓓⓓ🅓Ⓔⓔ]/.test(bareCircled || parenToken || '')) {
        continue;
      }

      hits.push({
        start: m.index,
        end: INLINE_ANY_OPT_RE.lastIndex,
        lead,
        explicitLetter,
        isCircled,
      });
    }

    // Strictly require 2+ option markers on the same line
    if (hits.length < 2) continue;

    let rebuilt = '';
    let cursor = 0;
    hits.forEach((hit, idx) => {
      rebuilt += line.slice(cursor, hit.start);
      const label = hit.explicitLetter
        ? `(${hit.explicitLetter})`
        : (POSITIONAL_LABELS[idx] ?? `(${String.fromCharCode(65 + idx)})`);
      rebuilt += `${hit.lead}${label} `;
      cursor = hit.end;
    });
    rebuilt += line.slice(cursor);
    out[i] = rebuilt;
    handledInline.add(i);
  }

  // Pass 3: Vertical option grids (2 or more consecutive short option lines)
  let i = 0;
  while (i < out.length) {
    if (handledInline.has(i) || !isShortOptionLineCandidate(out[i])) {
      i++;
      continue;
    }

    // Gather strictly consecutive short option lines (do not merge separate blocks across blank lines)
    const groupIndices: number[] = [];
    let j = i;
    while (j < out.length) {
      if (!out[j].trim()) {
        break;
      }
      if (!handledInline.has(j) && isShortOptionLineCandidate(out[j])) {
        groupIndices.push(j);
        j++;
      } else {
        break;
      }
    }

    // Strictly require 2+ consecutive short option lines before normalizing any circled glyph
    if (groupIndices.length >= 2) {
      const hasAnyCircled = groupIndices.some((idx) => LINE_START_CIRCLED_OPT_RE.test(out[idx]));
      if (hasAnyCircled) {
        groupIndices.forEach((lineIdx, pos) => {
          const line = out[lineIdx];
          const explicitMatch = line.match(LINE_START_EXPLICIT_OPT_RE);
          if (explicitMatch) {
            // Preserve explicit (A)/(B)/(C)/(D) label cleanly
            return;
          }
          const circledMatch = line.match(LINE_START_CIRCLED_OPT_RE);
          if (circledMatch) {
            const lead = circledMatch[1];
            const rest = circledMatch[4].trim();
            const label = POSITIONAL_LABELS[pos] ?? `(${String.fromCharCode(65 + pos)})`;
            out[lineIdx] = `${lead}${label} ${rest}`;
          }
        });
      }
    }

    i = Math.max(j, i + 1);
  }

  return out;
}

/**
 * Repairs corrupted circular/solid question number badges at the start of a line
 * when followed by question text or code blocks (e.g. `[5]`, `[0]`, `(ট্রে`, `●`, `◉`).
 */
function repairQuestionBadges(line: string, nextLine?: string): string {
  const trimmed = line.trim();
  if (!trimmed) return line;

  // Case 1: Bracketed numeric badge like `[5] What is Python?` or `[12] নিচের কোনটি...`
  // Only treat as question badge when followed by actual question/code text (not trailing marks)
  const numericBadge = trimmed.match(/^\[\s*([0-9০-৯]{1,2})\s*\][\s.:–—\-]*(.{4,})$/);
  if (numericBadge) {
    const rawNum = bengaliToLatinDigits(numericBadge[1]);
    const rest = numericBadge[2].trim();
    const numVal = Number(rawNum);
    // `[0]` is a classic OCR misread of a solid circular question badge or `Q` icon
    if (numVal === 0) {
      return `Q. ${rest}`;
    }
    if (numVal >= 1 && numVal <= 99) {
      return `${numericBadge[1]}. ${rest}`;
    }
  }

  // Case 2: Known corrupted Bengali/solid badge glyphs like `(ট্রে`, `(ট্র`, `[ট্র`, `●`, `◉`, `■`, `◆`, `►`, `◎`
  const garbageBadge = trimmed.match(
    /^(?:\(\s*ট্রে?|\[\s*ট্রে?|[●◉◎■□◆◇►▸▪▫•])\s*[\])।.:–—\-]*\s*(.{4,})$/
  );
  if (garbageBadge) {
    const rest = garbageBadge[1].trim();
    const looksLikeQuestionOrCode =
      /[?।:]$/.test(rest) ||
      /[\u0980-\u09FF]{3,}/.test(rest) ||
      isCodeLine(rest) ||
      (nextLine ? isCodeLine(nextLine) || /^(?:\([A-D]\)|[A-D][.)]|[ক-ঘ][.)])/.test(nextLine.trim()) : false);
    if (looksLikeQuestionOrCode) {
      return `Q. ${rest}`;
    }
  }

  // Case 3: Empty broken square/round badge `[]`, `()`, `O)` at start followed by question/code
  const emptyBadge = trimmed.match(/^(?:\[\s*\]|\(\s*\)|\{\s*\})\s+(.{6,})$/);
  if (emptyBadge) {
    return `Q. ${emptyBadge[1].trim()}`;
  }

  return line;
}

/** Removes lone 1–2 char scanner noise lines from very top/bottom margins */
function trimEdgeGarbageLines(lines: string[]): string[] {
  const isGarbage = (l: string): boolean => {
    const t = l.trim();
    if (!t) return true;
    // Lone digit/pipe/punctuation/symbol artifact from border shadow or binding fold
    return t.length <= 2 && /^[0-9|!~`'".,;:\-_=\\/*^<>()\[\]{}।©®@]+$/.test(t);
  };

  let start = 0;
  let end = lines.length - 1;
  while (start <= end && isGarbage(lines[start])) start++;
  while (end >= start && isGarbage(lines[end])) end--;
  return lines.slice(start, end + 1);
}

/**
 * Post-OCR Smart Text Sanitizer & Auto-Spacing.
 * - Normalizes corrupted circled MCQ markers (®, ©, @, ৫), Ⓐ-Ⓓ) -> (A)-(D)
 * - Repairs corrupted circular/solid question number badges ([5], [0], (ট্রে)
 * - Collapses excessive blank lines and stray whitespace while preserving code indentation
 *   and inline MCQ option separation.
 */
export function sanitizeOCRText(raw: string): string {
  if (!raw) return '';

  const normalizedNewlines = raw
    .replace(/\r\n/g, '\n')
    .replace(/\u200B|\uFEFF/g, '') // zero-width junk (preserve ZWNJ/ZWJ for Bengali)
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");

  let lines = normalizedNewlines.split('\n').map((l) => l.replace(/[ \t]+$/g, ''));

  // Remove stray 1–2 char edge noise lines at top/bottom
  lines = trimEdgeGarbageLines(lines);

  // Repair corrupted question number badges
  lines = lines.map((line, i) => repairQuestionBadges(line, lines[i + 1]));

  // Normalize corrupted circled MCQ markers into standardized (A), (B), (C), (D)
  lines = normalizeCircledMCQMarkers(lines);

  // Auto-spacing pass: preserve code indentation & inline MCQ separation, clean excessive gaps
  let inCode = false;
  const cleanedLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      // Collapse consecutive blank lines to a single blank line
      if (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] !== '') {
        // Avoid blank gap right between two consecutive MCQ options
        const prevLine = cleanedLines[cleanedLines.length - 1] || '';
        const nextNonEmpty = lines.slice(i + 1).find((l) => l.trim().length > 0)?.trim() || '';
        const betweenOptions =
          /^(?:\([A-Ea-eক-ঙ]\)|[A-Ea-eক-ঙ][.)।])\s+/.test(prevLine.trim()) &&
          /^(?:\([A-Ea-eক-ঙ]\)|[A-Ea-eক-ঙ][.)।])\s+/.test(nextNonEmpty);
        if (!betweenOptions) {
          cleanedLines.push('');
        }
      }
      continue;
    }

    const looksLikeOption = /^(?:\([A-Ea-eক-ঙ]\)|[A-Ea-eক-ঙ][.)।])\s+/.test(trimmed);
    if (looksLikeOption) {
      inCode = false;
    }

    const leadingMatch = line.match(/^([ \t]+)/);
    const leadLen = leadingMatch ? leadingMatch[1].replace(/\t/g, '    ').length : 0;

    if (isCodeLine(line) || (inCode && leadLen >= 2 && !looksLikeOption)) {
      inCode = true;
      // Preserve clean normalized indentation for Python/C/JS code blocks
      const normalizedLead = leadingMatch ? leadingMatch[1].replace(/\t/g, '    ') : '';
      cleanedLines.push(`${normalizedLead}${trimmed}`);
      continue;
    }

    inCode = false;
    // Collapse massive OCR horizontal padding (5+ spaces) into a clean 3-space gap so inline MCQ columns remain detectable
    const compacted = trimmed.replace(/[ \t]{5,}/g, '   ');
    cleanedLines.push(compacted);
  }

  return cleanedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Light cleanup alias (delegates to full smart sanitizer so manual & auto cleanup stay aligned) */
export function cleanOCRText(raw: string): string {
  return sanitizeOCRText(raw);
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
