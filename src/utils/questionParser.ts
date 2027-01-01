import type {
  MCQOption,
  MatchPair,
  Question,
  QuestionType,
  SubQuestion,
} from '../types';
import {
  bengaliToLatinDigits,
  createId,
  detectLanguage,
  getOptionLabel,
  isCodeLine,
  normalizeCodeBlockIndentation,
  sanitizeOCRText,
} from './textHelpers';

/**
 * Bilingual (English + Bengali) automatic question detector & classifier.
 * Handles:
 *  - Numbered starts: 1., 2), 8., Q1., Q.2, ১., ২), প্রশ্ন ১:
 *  - Badge-cleaned starts: Q. <text>, [5] <text>, [0] <text>, প্রশ্ন: <text>
 *  - Multi-line code blocks (Python def/for/if/else, C/JS/SQL) preserving indentation
 *  - Marks extraction: [2], (5 marks), Marks: 2, 2×5=10, [২], (৫ নম্বর) (skipped on code lines!)
 *  - Inline and multi-line MCQ options: (A)-(D), A.-D., (a)-(d), ক.-ঘ., (ক)-(ঘ)
 *  - Sub-questions: (a), (b), (i), (ii), (ক), (খ)
 *  - Fill in the blanks, True/False, Match the following, Short, Long, Numbered, Multi-part
 */

const QUESTION_START_RE =
  /^\s*(?:(?:Q(?:uestion)?\.?\s*|প্রশ্ন\s*)?([0-9০-৯]{1,3})\s*[.):।\-]\s+|(?:Q(?:uestion)?\s*([0-9০-৯]{1,3}))\s+)(.+)$/i;

// Badge-cleaned or bracketed question starters (e.g. `Q. Which...`, `[5] What...`, `[0] What...`)
const BADGE_START_RE =
  /^\s*(?:(Q)\.\s+|প্রশ্ন\s*[:\-]\s+|\[\s*([0-9০-৯]{1,2})\s*\]\s*)(.+)$/i;

const SECTION_HEADER_RE =
  /^\s*(?:Section\s+[A-Z0-9]+|Part\s+[A-Z0-9IVX]+|Group\s+[A-Z0-9]+|বিভাগ\s*[ক-ঙA-Z০-৯]+|[ক-ঙ]\s*বিভাগ|General\s+Instructions?|Instructions?:|নির্দেশাবলী|সাধারণ\s*নির্দেশ)/i;

const METADATA_SKIP_RE =
  /^\s*(?:Time\s*:|Full\s*Marks\s*:|Total\s*Marks\s*:|Duration\s*:|Subject\s*:|Class\s*:|Semester\s*:|Name\s*:|Roll\s*:|Date\s*:|সময়\s*:|পূর্ণমান\s*:|বিষয়\s*:|শ্রেণি\s*:)/i;

// Single-line option start regex (Latin A-E / a-e or Bengali ক-ঙ)
const OPTION_LINE_RE =
  /^\s*(?:\(([A-Ea-eক-ঙ])\)|([A-Ea-eক-ঙ])[.)।:])\s+(.+)$/;

// Sub-question start regex: (i), (ii), i., ii., (a), (b), (ক), (খ)
const SUB_Q_LINE_RE =
  /^\s*(?:\(([ivxIVX]{1,4}|[a-h]|[ক-ছ])\)|([ivxIVX]{1,4}|[ক-ছ])[.)])\s+(.+)$/;

// Inline MCQ marker regex for splitting lines like: "(A) HTML   (B) Python   (C) CSS   (D) SQL"
const INLINE_LATIN_MARKER_RE = /(?:^|\s{1,})(?:\(([A-Ea-e])\)|([A-Ea-e])[.):])\s+/g;
const INLINE_BN_MARKER_RE = /(?:^|\s{1,})(?:\(([ক-ঙ])\)|([ক-ঙ])[.)।:])\s+/g;

const FILL_BLANK_RE = /(?:_{2,}|\.{4,}|…{2,}|fill\s+in\s+the\s+blanks?|শূন্যস্থান)/i;
const TRUE_FALSE_RE =
  /(?:\btrue\s*(?:\/|or)\s*false\b|\[\s*T\s*\/\s*F\s*\]|\(\s*T\s*\/\s*F\s*\)|সত্য\s*(?:\/|ও|অথবা|বা)\s*মিথ্যা|শুদ্ধ\s*(?:\/|বা)\s*অশুদ্ধ)/i;
const MATCH_RE =
  /(?:\bmatch\s+the\s+following\b|\bcolumn\s*[-:]?\s*[ab12]\b|\blist\s+i\b.*\blist\s+ii\b|মিল\s*করো|মিল\s*কর|স্তম্ভ\s*মেলানো|ডান\s*স্তম্ভ|বাম\s*স্তম্ভ)/i;
const LONG_HINT_RE =
  /(?:\bexplain\b|\bdescribe\b|\bdiscuss\b|\bderive\b|\bessay\b|\bwrite\s+(?:a\s+)?(?:note|paragraph|letter|detailed|long|about)\b|\belaborate\b|\bjustify\b|\bcompare\s+and\s+contrast\b|ব্যাখ্যা\s*কর|বর্ণনা\s*কর|আলোচনা\s*কর|প্রমাণ\s*কর|রচনা\s*লেখ|টীকা\s*লেখ|পার্থক্য\s*লেখ|বিশ্লেষণ\s*কর)/i;

/** Extracts marks like [2], (5 marks), 2 marks, [২], (৫ নম্বর) from a line and returns clean line + marks */
function extractMarks(text: string): { clean: string; marks?: number } {
  const patterns: RegExp[] = [
    /[\[(]\s*([0-9০-৯]+(?:\.[0-9০-৯]+)?)\s*(?:marks?|pts?|m|নম্বর|মান)?\s*[\])]\s*$/i,
    /\s*[-—–]\s*([0-9০-৯]+(?:\.[0-9০-৯]+)?)\s*(?:marks?|নম্বর|মান)\s*$/i,
    /\bmarks?\s*[:=-]\s*([0-9০-৯]+(?:\.[0-9০-৯]+)?)\s*$/i,
    /(?:নম্বর|মান)\s*[:=-]\s*([0-9০-৯]+(?:\.[0-9০-৯]+)?)\s*$/i,
    /\s*\[\s*([0-9০-৯]+)\s*[x×*]\s*([0-9০-৯]+)\s*=\s*([0-9০-৯]+)\s*\]\s*$/i,
  ];

  for (let i = 0; i < patterns.length; i++) {
    const match = text.match(patterns[i]);
    if (match) {
      let value: number;
      if (i === 4 && match[3]) {
        value = parseFloat(bengaliToLatinDigits(match[3]));
      } else {
        value = parseFloat(bengaliToLatinDigits(match[1]));
      }
      if (Number.isFinite(value) && value > 0 && value <= 200) {
        return {
          clean: text.slice(0, match.index).trim(),
          marks: value,
        };
      }
    }
  }
  return { clean: text.trim() };
}

/** Splits an inline line containing >=2 MCQ option markers (e.g. "(A) HTML  (B) Python  (C) CSS  (D) SQL") */
function splitInlineOptions(line: string): { prefix: string; options: MCQOption[] } | null {
  const tryRegex = (re: RegExp, validSeq: string[]): { prefix: string; options: MCQOption[] } | null => {
    re.lastIndex = 0;
    const hits: Array<{ label: string; start: number; contentStart: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) !== null) {
      const label = (m[1] || m[2] || '').trim();
      if (!label) continue;
      const normalized = validSeq.includes(label.toUpperCase())
        ? label.toUpperCase()
        : validSeq.includes(label)
          ? label
          : '';
      if (!normalized) continue;
      hits.push({ label: normalized, start: m.index, contentStart: re.lastIndex });
    }

    if (hits.length < 2) return null;
    const firstIdx = validSeq.indexOf(hits[0].label);
    const secondIdx = validSeq.indexOf(hits[1].label);
    if (firstIdx === -1 || secondIdx <= firstIdx) return null;
    if (hits.length === 2 && !(firstIdx === 0 && secondIdx === 1) && !(firstIdx === 2 && secondIdx === 3)) {
      return null;
    }

    const prefix = line.slice(0, hits[0].start).trim();
    const options: MCQOption[] = hits.map((hit, i) => {
      const end = i + 1 < hits.length ? hits[i + 1].start : line.length;
      return {
        id: createId('opt'),
        label: hit.label,
        text: line.slice(hit.contentStart, end).trim(),
      };
    });

    if (options.some((o) => o.text.length === 0)) return null;
    return { prefix, options };
  };

  const latin = tryRegex(INLINE_LATIN_MARKER_RE, ['A', 'B', 'C', 'D', 'E']);
  if (latin) return latin;
  const bn = tryRegex(INLINE_BN_MARKER_RE, ['ক', 'খ', 'গ', 'ঘ', 'ঙ']);
  if (bn) return bn;
  return null;
}

/** Checks if a section heading gives a strong default type hint */
function detectSectionTypeHint(headerLine: string): QuestionType | null {
  const s = headerLine.toLowerCase();
  if (/mcq|multiple\s*choice|choose\s+the\s+correct|tick\s+the\s+correct|বহুনির্বাচনী|সঠিক\s*উত্তর/.test(s)) {
    return 'mcq';
  }
  const hasFill = /fill\s+in\s+the\s+blank|শূন্যস্থান/.test(s);
  const hasTF = /true\s*(?:\/|or)\s*false|সত্য\s*(?:\/|বা|ও)\s*মিথ্যা/.test(s);
  if (hasFill && hasTF) return null;
  if (hasFill) return 'fill_blank';
  if (hasTF) return 'true_false';
  if (/match\s+the\s+following|column|মিল\s*কর|স্তম্ভ/.test(s)) return 'match';

  const hasLong = /long\s+answer|essay|broad|descriptive|রচনামূলক|বড়\s*প্রশ্ন/.test(s);
  const hasShort = /short\s+answer|briefly|সংক্ষিপ্ত/.test(s);
  // Mixed "Short and Long Answer" sections let marks & keywords decide per question
  if (hasLong && hasShort) return null;
  if (hasLong) return 'long';
  if (hasShort) return 'short';
  return null;
}

interface RawBlock {
  originalNumber?: string;
  lines: string[]; // preserves leading indentation for code blocks!
  sectionHint: QuestionType | null;
  sectionName?: string;
}

function parseMatchPairs(lines: string[]): MatchPair[] {
  const pairs: MatchPair[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    const sepMatch = line.match(/^(.+?)\s+(?:\|{1}|[-—–]{1,2}|=>|→|\t+|\s{3,})\s+(.+)$/);
    if (sepMatch) {
      const left = sepMatch[1].replace(/^(?:\(?[a-zA-Z0-9ক-ঙ]+\)?[.)]\s*)/, '').trim();
      const right = sepMatch[2].replace(/^(?:\(?[ivxIVX0-9a-zA-Zক-ঙ]+\)?[.)]\s*)/, '').trim();
      if (left && right) {
        pairs.push({ id: createId('pair'), left, right });
      }
    }
  }
  return pairs;
}

function classifyQuestion(
  stem: string,
  options: MCQOption[],
  subQuestions: SubQuestion[],
  matchPairs: MatchPair[],
  marks: number,
  sectionHint: QuestionType | null
): QuestionType {
  if (options.length >= 2) return 'mcq';
  if (MATCH_RE.test(stem) || matchPairs.length >= 2) return 'match';
  if (TRUE_FALSE_RE.test(stem) || sectionHint === 'true_false') return 'true_false';
  if (FILL_BLANK_RE.test(stem) || sectionHint === 'fill_blank') return 'fill_blank';
  if (subQuestions.length >= 2) return 'multi_part';
  if (marks >= 5 || LONG_HINT_RE.test(stem)) return 'long';
  if (sectionHint === 'long' && marks > 3) return 'long';
  if (sectionHint === 'short' || (marks > 0 && marks <= 3) || /\?/.test(stem) || /(?:define|what|who|when|where|name|list|state|why|how|কী|কে|কখন|কোথায়|কেন|কাকে\s*বলে|নাম\s*লেখ)/i.test(stem)) {
    return 'short';
  }
  if (sectionHint && sectionHint !== 'mcq') return sectionHint;
  return 'numbered';
}

function defaultMarksForType(type: QuestionType): number {
  switch (type) {
    case 'mcq':
    case 'fill_blank':
    case 'true_false':
      return 1;
    case 'short':
      return 2;
    case 'match':
    case 'multi_part':
      return 4;
    case 'long':
      return 5;
    case 'numbered':
    default:
      return 2;
  }
}

/** Matches a numbered question start (with or without dot/paren before a question/code lead) or a badge-cleaned question start (`Q.`, `[5]`, `[0]`) */
function matchQuestionStart(line: string): { num?: string; rest: string } | null {
  const m1 = line.match(QUESTION_START_RE);
  if (m1) {
    return { num: m1[1] || m1[2], rest: m1[3] };
  }
  const m2 = line.match(BADGE_START_RE);
  if (m2) {
    const rawNum = m2[2] && m2[2] !== '0' ? m2[2] : undefined;
    return { num: rawNum, rest: m2[3] };
  }
  // Handle OCR-corrupted paren badges like `(12 ...`, `(12) ...`, `(ie) ...`, `(ie ...`, `ie) ...`
  const mCorruptParen = line.match(
    /^\s*(?:\(\s*([0-9০-৯iIl|!]{1,3}|[iIl1]e)\s*\)?|([iIl1]e)\s*\))\s+(.{6,})$/i
  );
  if (mCorruptParen) {
    const rawBadge = mCorruptParen[1] || mCorruptParen[2] || '';
    const rest = mCorruptParen[3].trim();
    const isDigitBadge = /^[0-9০-৯iIl|!]{1,3}$/.test(rawBadge);
    const numVal = isDigitBadge
      ? Number(
          bengaliToLatinDigits(rawBadge)
            .replace(/[iIl|!]/g, '1')
        )
      : NaN;
    const validNum = Number.isFinite(numVal) && numVal >= 1 && numVal <= 200 ? String(numVal) : undefined;
    if (isDigitBadge ? Boolean(validNum) : true) {
      return { num: validNum, rest };
    }
  }
  // Handle OCR-dropped dot/paren right after a question number (e.g. `8 for ch in "AI":`, `9 নিচের কোনটি...?`)
  const mBare = line.match(/^\s*([0-9০-৯]{1,2})\s+(.{6,})$/);
  if (mBare) {
    const rest = mBare[2].trim();
    const numVal = Number(bengaliToLatinDigits(mBare[1]));
    const looksLikeStart =
      isCodeLine(rest) ||
      /[?।:]$/.test(rest) ||
      (/[\u0980-\u09FF]/.test(rest) && rest.length >= 16) ||
      /^(?:which|what|how|why|when|where|who|in\s+python|the\s+output|find|state|define|choose|identify|name|if\s+a)/i.test(rest);
    if (numVal >= 1 && numVal <= 200 && looksLikeStart) {
      return { num: mBare[1], rest };
    }
  }
  return null;
}

export interface ParseResult {
  questions: Question[];
  unassignedLines: string[];
  sectionsFound: string[];
}

export function parseQuestionsFromText(rawText: string, sourceDocId?: string, sourceDocName?: string): ParseResult {
  // Always normalize badges, circled MCQ markers, and spacing before parsing
  const sanitized = sanitizeOCRText(rawText);
  const lines = sanitized
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd());

  const blocks: RawBlock[] = [];
  const unassignedLines: string[] = [];
  const sectionsFound: string[] = [];

  let currentBlock: RawBlock | null = null;
  let currentSectionHint: QuestionType | null = null;
  let currentSectionName: string | undefined;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    // Check section header
    if (SECTION_HEADER_RE.test(trimmed)) {
      if (currentBlock) {
        blocks.push(currentBlock);
        currentBlock = null;
      }
      const hint = detectSectionTypeHint(trimmed);
      if (hint) currentSectionHint = hint;
      if (!/instruction|নির্দেশ/i.test(trimmed)) {
        currentSectionName = trimmed.slice(0, 60);
        sectionsFound.push(trimmed);
      }
      continue;
    }

    // Skip top-level metadata headers if before first question
    if (!currentBlock && METADATA_SKIP_RE.test(trimmed)) {
      unassignedLines.push(trimmed);
      continue;
    }

    // Detect start of a new numbered or badge-cleaned question
    let qStart = matchQuestionStart(trimmed);
    if (!qStart && currentBlock) {
      const seenOptionD = currentBlock.lines.some((l) =>
        /(?:^|\s{1,})(?:\([Dঘ]\)|[Dঘ][.)।:])\s+\S/i.test(l)
      );
      if (seenOptionD) {
        const fakeE = trimmed.match(/^(?:\(\s*([Eeঙ]|1e|ie)\s*\)?|\[([Eeঙ])\])\s+(.{6,})$/i);
        if (fakeE) {
          const rest = fakeE[3].trim();
          const readsLikeStem =
            isCodeLine(rest) ||
            /[?।:]$/.test(rest) ||
            (/[\u0980-\u09FF]/.test(rest) && rest.length >= 16) ||
            rest.length >= 28;
          if (readsLikeStem) {
            qStart = { rest };
          }
        }
      }
    }
    if (qStart) {
      // Guard: inside an active code snippet, don't split on accidental line like `1. x` if indented heavily
      const leadingSpaces = (rawLine.match(/^([ \t]+)/)?.[1] || '').replace(/\t/g, '    ').length;
      const prevLine = currentBlock?.lines[currentBlock.lines.length - 1] ?? '';
      const insideIndentedCode = leadingSpaces >= 2 && isCodeLine(prevLine);

      if (!insideIndentedCode) {
        if (currentBlock) {
          blocks.push(currentBlock);
        }
        currentBlock = {
          originalNumber: qStart.num,
          lines: [qStart.rest],
          sectionHint: currentSectionHint,
          sectionName: currentSectionName,
        };
        continue;
      }
    }

    if (currentBlock) {
      // Preserve rawLine (with indentation!) so multi-line code blocks stay properly indented
      currentBlock.lines.push(rawLine);
    } else {
      if (trimmed.includes('?') || FILL_BLANK_RE.test(trimmed) || splitInlineOptions(trimmed) || isCodeLine(trimmed)) {
        currentBlock = {
          lines: [rawLine],
          sectionHint: currentSectionHint,
          sectionName: currentSectionName,
        };
      } else {
        unassignedLines.push(trimmed);
      }
    }
  }

  if (currentBlock) blocks.push(currentBlock);

  const now = new Date().toISOString();
  const questions: Question[] = [];

  for (const block of blocks) {
    // Store stem chunks as { text, isCode } so prose flows smoothly while code preserves newlines & indentation
    const stemChunks: Array<{ text: string; isCode: boolean }> = [];
    const options: MCQOption[] = [];
    const subQuestions: SubQuestion[] = [];
    const bodyForMatch: string[] = [];
    let marksFound: number | undefined;
    let inOptions = false;
    let inCode = false;
    let isMatchBlock = block.sectionHint === 'match' || MATCH_RE.test(block.lines[0] || '');

    for (let li = 0; li < block.lines.length; li++) {
      const rawLine = block.lines[li];
      const trimmed = rawLine.trim();
      if (!trimmed) continue;

      const leadSpaces = (rawLine.match(/^([ \t]+)/)?.[1] || '').replace(/\t/g, '    ').length;
      const lineIsOptionCandidate =
        Boolean(splitInlineOptions(trimmed)) || OPTION_LINE_RE.test(trimmed);

      // Recognize code lines before option/marks stripping so `arr[0]` or `a = 1` are never corrupted!
      const detectedCode =
        li > 0 &&
        !inOptions &&
        !isMatchBlock &&
        !lineIsOptionCandidate &&
        (isCodeLine(rawLine) || (inCode && leadSpaces >= 2));

      // Also handle a single line starting with a code snippet on line 0 (`def foo():`)
      if (detectedCode || (li === 0 && isCodeLine(rawLine))) {
        inCode = true;
        // Preserve normalized indentation for code lines
        const cleanCodeLine = rawLine.replace(/\t/g, '    ').replace(/[ \t]+$/g, '');
        stemChunks.push({ text: cleanCodeLine, isCode: true });
        continue;
      }

      // If exiting a code block, ensure we aren't mistaking an unindented short code statement right before options
      if (inCode && !lineIsOptionCandidate && !trimmed.includes('?') && !/[\u0980-\u09FF]/.test(trimmed)) {
        const looksLikeMoreCode = /[=:;(){}\[\]<>]|print|return|break|continue/.test(trimmed);
        if (looksLikeMoreCode) {
          stemChunks.push({ text: rawLine.replace(/\t/g, '    ').replace(/[ \t]+$/g, ''), isCode: true });
          continue;
        }
      }

      inCode = false;

      // Safe marks extraction (only on prose lines, never on code lines)
      const { clean: lineWithoutMarks, marks: m } = extractMarks(trimmed);
      if (m !== undefined && marksFound === undefined && li === 0) {
        marksFound = m;
      }

      // Check inline MCQ options on this line (e.g., "(A) HTML   (B) Python   (C) CSS   (D) SQL")
      const inline = splitInlineOptions(lineWithoutMarks);
      if (inline) {
        if (inline.prefix) {
          if (stemChunks.length === 0 || !inOptions) {
            stemChunks.push({ text: inline.prefix, isCode: false });
          }
        }
        options.push(...inline.options);
        inOptions = true;
        continue;
      }

      // Check single-line option or sub-question (skip line 0 because line 0 is stem)
      if (li > 0 && !isMatchBlock) {
        const optMatch = lineWithoutMarks.match(OPTION_LINE_RE);
        if (optMatch) {
          const rawLabel = (optMatch[1] || optMatch[2] || '').trim();
          const optText = optMatch[3].trim();
          const hasSubMarks = m !== undefined;
          const looksLikeLowerSubQ =
            optMatch[1] !== undefined &&
            /[a-z]/.test(rawLabel) &&
            (hasSubMarks || optText.endsWith('?') || optText.length > 52) &&
            block.sectionHint !== 'mcq' &&
            options.length === 0;

          if (looksLikeLowerSubQ) {
            subQuestions.push({
              id: createId('sub'),
              label: `(${rawLabel})`,
              text: optText,
              marks: m ?? 1,
            });
            continue;
          }

          const label = /[a-z]/.test(rawLabel) ? rawLabel.toUpperCase() : rawLabel;
          options.push({
            id: createId('opt'),
            label,
            text: optText,
          });
          inOptions = true;
          continue;
        }

        const subMatch = lineWithoutMarks.match(SUB_Q_LINE_RE);
        if (subMatch) {
          const rawLabel = (subMatch[1] || subMatch[2] || '').trim();
          const subText = subMatch[3].trim();
          subQuestions.push({
            id: createId('sub'),
            label: `(${rawLabel})`,
            text: subText,
            marks: m ?? 1,
          });
          continue;
        }
      }

      if (m !== undefined && marksFound === undefined && li === block.lines.length - 1 && !inOptions) {
        marksFound = m;
      }

      if (li > 0 && isMatchBlock) {
        bodyForMatch.push(lineWithoutMarks);
        continue;
      }

      if (inOptions && options.length > 0 && !lineWithoutMarks.includes('?')) {
        // Never glue a new question-like/code/badge line after 4 complete options (A)-(D)
        const afterFourOptions = options.length >= 4;
        const looksLikeNewItem =
          afterFourOptions &&
          (isCodeLine(lineWithoutMarks) ||
            /^[(\[]/.test(lineWithoutMarks) ||
            lineWithoutMarks.length > 35 ||
            /[।:]$/.test(lineWithoutMarks));
        if (!looksLikeNewItem) {
          options[options.length - 1].text = `${options[options.length - 1].text} ${lineWithoutMarks}`.trim();
        }
      } else {
        stemChunks.push({ text: lineWithoutMarks, isCode: false });
        if (MATCH_RE.test(lineWithoutMarks)) isMatchBlock = true;
      }
    }

    // Assemble stem: merge wrapped prose lines cleanly while keeping line breaks around code blocks
    // and enforcing clean 4-space indentation inside every code block!
    const stemLines: string[] = [];
    let codeGroup: string[] = [];

    const flushCodeGroup = () => {
      if (codeGroup.length > 0) {
        stemLines.push(...normalizeCodeBlockIndentation(codeGroup));
        codeGroup = [];
      }
    };

    for (let ci = 0; ci < stemChunks.length; ci++) {
      const chunk = stemChunks[ci];
      const prev = ci > 0 ? stemChunks[ci - 1] : null;
      if (chunk.isCode) {
        codeGroup.push(chunk.text);
      } else {
        flushCodeGroup();
        if (prev && !prev.isCode) {
          const lastIdx = stemLines.length - 1;
          stemLines[lastIdx] = `${stemLines[lastIdx]} ${chunk.text}`.replace(/\s{2,}/g, ' ').trim();
        } else {
          stemLines.push(chunk.text);
        }
      }
    }
    flushCodeGroup();

    const stem = stemLines.join('\n').trim();
    if (!stem && options.length === 0) continue;

    // Fallback check: sometimes a single-line stem itself still holds "Question? (A) ... (B) ... (C) ... (D) ..."
    let finalStem = stem;
    if (options.length === 0 && !stem.includes('\n')) {
      const splitStem = splitInlineOptions(stem);
      if (splitStem && splitStem.prefix) {
        finalStem = splitStem.prefix;
        options.push(...splitStem.options);
      }
    }

    // Standardize MCQ option labels sequentially so there is never an off-by-one shift (A->B->C->D or ক->খ->গ->ঘ)
    const finalOptions: MCQOption[] = options.length >= 2
      ? options.map((opt, idx) => {
          const isBnOpt = /[ক-জ]/.test(options[0].label);
          return {
            ...opt,
            label: getOptionLabel(idx, isBnOpt ? 'bengali' : 'latin'),
          };
        })
      : options;

    const matchPairs = isMatchBlock ? parseMatchPairs(bodyForMatch) : [];
    const tentativeType = classifyQuestion(
      finalStem,
      finalOptions,
      subQuestions,
      matchPairs,
      marksFound ?? 0,
      block.sectionHint
    );

    const subSum = subQuestions.reduce((acc, s) => acc + s.marks, 0);
    const marks =
      marksFound ??
      (tentativeType === 'multi_part' && subSum > 0 ? subSum : defaultMarksForType(tentativeType));

    const combinedText = [
      finalStem,
      ...finalOptions.map((o) => o.text),
      ...subQuestions.map((s) => s.text),
    ].join(' ');

    questions.push({
      id: createId('q'),
      originalNumber: block.originalNumber,
      type: tentativeType,
      language: detectLanguage(combinedText),
      text: finalStem,
      options: finalOptions,
      subQuestions,
      matchPairs,
      marks,
      subject: undefined,
      chapter: block.sectionName,
      tags: [],
      sourceDocId,
      sourceDocName,
      createdAt: now,
      updatedAt: now,
    });
  }

  return { questions, unassignedLines, sectionsFound };
}
