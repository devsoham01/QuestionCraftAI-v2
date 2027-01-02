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

/** Rounds marks to 2 decimal places to avoid float artifacts (e.g., 4.5 + 0.1 + 0.2) */
export function roundMarks(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/** Formats marks cleanly (preserves decimals like 10.5, strips trailing .0 for whole numbers) */
export function formatMarksValue(value: number, script: 'latin' | 'bengali' = 'latin'): string {
  const rounded = roundMarks(value);
  const str = String(rounded);
  return script === 'bengali' ? latinToBengaliDigits(str) : str;
}

/**
 * Formats numeric-only date input dynamically into `DD/MM/YYYY` (max 8 digits).
 * - Strips all non-numeric characters.
 * - Auto-pads single-digit days starting with 4-9 (e.g. `4102027` -> `04/10/2027`).
 * - Avoids trailing slashes so Backspace never gets stuck.
 */
export function formatDateInputValue(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (Number(digits[0]) > 3) {
    digits = `0${digits}`;
  }
  digits = digits.slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/**
 * Normalizes 7-digit shorthand dates on blur (e.g. `3102027` -> `03/10/2027`)
 * when leading zero padding produces a valid day (01-09) and month (01-12).
 */
export function normalizeDateInputOnBlur(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 7) {
    const padded = `0${digits}`;
    const day = Number(padded.slice(0, 2));
    const month = Number(padded.slice(2, 4));
    if (day >= 1 && day <= 9 && month >= 1 && month <= 12) {
      return `${padded.slice(0, 2)}/${padded.slice(2, 4)}/${padded.slice(4, 8)}`;
    }
  }
  return formatDateInputValue(raw);
}

export function formatOptionBadge(label: string): string {
  const clean = label.trim().replace(/^\(|\)$|[.)।:]+$/g, '');
  return `(${clean})`;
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

const SECTION_OR_META_RE =
  /^\s*(?:Section\s+[A-Z0-9]+|Part\s+[A-Z0-9IVX]+|Group\s+[A-Z0-9]+|বিভাগ\s*[ক-ঙA-Z০-৯]+|[ক-ঙ]\s*বিভাগ|General\s+Instructions?|Instructions?:|নির্দেশাবলী|সাধারণ\s*নির্দেশ|Time\s*:|Full\s*Marks\s*:|Total\s*Marks\s*:|Duration\s*:|Subject\s*:|Class\s*:|Semester\s*:|Name\s*:|Roll\s*:|Date\s*:|সময়\s*:|পূর্ণমান\s*:|বিষয়\s*:|শ্রেণি\s*:)/i;

const NUMERIC_QUESTION_RE =
  /^\s*(?:(?:Q(?:uestion)?\.?\s*|প্রশ্ন\s*)?[0-9০-৯]{1,3}\s*[.):।\-]\s+|Q\.\s+|প্রশ্ন\s*[:\-]\s+)/i;

const PENCIL_TICK_PREFIX_RE = /^(?:[✓✔√✗✘×•▪▫◦●○◎~_`\\|"'’”]+\s*)+/;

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
    /^[a-zA-Z_][a-zA-Z0-9_.]*\s*\([^)]*\)\s*;?$/,
    /^[{}()[\]]+\s*;?$/,
  ];
  if (codeStarts.some((re) => re.test(trimmed))) {
    // Reject normal English prose starting with "for example", "if you", "from the", "with a", "return to"
    if (
      /^(?:for\s+(?:example|the|a|an|each\s+of|which)|if\s+(?:you|the|a|an|it|not)|from\s+(?:the|a|an)|with\s+(?:a|an|the|one)|return\s+(?:the|to)|class\s+[IVX0-9]+|print\s+(?:the|a))/i.test(
        trimmed
      )
    ) {
      if (!/[=:;(){}\[\]]/.test(trimmed)) return false;
    }
    return true;
  }
  return false;
}

/**
 * Normalizes indentation inside a sequence of Python/code lines to crisp 4-space steps.
 * If OCR flattened body lines after `for ...:` / `def ...:` / `if ...:` to column 0,
 * automatically restores proper 4-space nesting while dedenting trailing calls to defined functions.
 */
export function normalizeCodeBlockIndentation(codeLines: string[]): string[] {
  if (codeLines.length === 0) return [];

  const definedFns = new Set<string>();
  const rawIndents = codeLines.map((l) => {
    const m = l.replace(/\t/g, '    ').match(/^([ ]*)/);
    return m ? m[1].length : 0;
  });
  const hasAnyExistingIndent = rawIndents.some((n, i) => i > 0 && n >= 2);

  // Collect function names defined in this block so top-level calls like `hello()` dedent cleanly
  for (const raw of codeLines) {
    const defMatch = raw.trim().match(/^def\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/);
    if (defMatch) definedFns.add(defMatch[1]);
  }

  // If the image already preserved real indentation, snap each level cleanly to 4-space steps
  if (hasAnyExistingIndent) {
    const uniquePositive = Array.from(new Set(rawIndents.filter((n) => n >= 2))).sort((a, b) => a - b);
    const baseIndent = rawIndents[0] || 0;
    return codeLines.map((raw, idx) => {
      const trimmed = raw.trim();
      const lead = rawIndents[idx];
      if (lead <= baseIndent) return trimmed;
      let level = 1;
      for (let u = 0; u < uniquePositive.length; u++) {
        if (lead <= uniquePositive[u] + 1) {
          level = u + 1;
          break;
        }
        level = u + 2;
      }
      return `${'    '.repeat(level)}${trimmed}`;
    });
  }

  // Otherwise OCR stripped leading spaces — reconstruct clean 4-space Python block nesting
  const out: string[] = [];
  let level = 0;
  for (let i = 0; i < codeLines.length; i++) {
    const trimmed = codeLines[i].trim();
    if (!trimmed) continue;

    // Dedent for `elif` / `else:` / `except` / `finally:`
    if (/^(?:elif\b|else\s*:|except\b|finally\s*:)/.test(trimmed) && level > 0) {
      level -= 1;
    }

    // Dedent back to top level for standalone calls to a `def`-declared function (e.g. `hello()`)
    const callMatch = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*\([^)]*\)$/);
    if (callMatch && definedFns.has(callMatch[1]) && i > 0) {
      level = 0;
    }

    out.push(`${'    '.repeat(level)}${trimmed}`);

    if (/:\s*(?:#.*)?$/.test(trimmed)) {
      level += 1;
    } else if (/^(?:return\b|break\b|continue\b|pass\b)/.test(trimmed) && level > 1) {
      level -= 1;
    }
  }

  return out;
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
      const processed =
        currentKind === 'code'
          ? normalizeCodeBlockIndentation(buffer.filter((l) => l.trim().length > 0))
          : buffer;
      const text = processed.join('\n').trimEnd();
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

function nextNonEmptyLine(lines: string[], fromIdx: number): string | undefined {
  for (let i = fromIdx + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t) return t;
  }
  return undefined;
}

/**
 * Determines if the text after a leading badge genuinely reads like a question stem
 * (so `(C)`/`(D)`/`ie)`/`(13`/`[ 8 J` before a code block or long Bengali sentence
 * is treated as a question badge — never as an MCQ option!).
 */
function looksLikeQuestionLead(rest: string, nextLine?: string): boolean {
  const t = rest.trim();
  if (!t) return false;
  // Classic short Bengali "none/all of the above" MCQ options are NEVER question stems
  if (/(?:উপরের\s*সবকটি|উপরের\s*কোনটিই\s*নয়|কোনটিই\s*নয়|সবকটিই|সবগুলি|none\s+of\s+(?:the\s+)?above|all\s+of\s+(?:the\s+)?above)/i.test(t) && t.length <= 28) {
    return false;
  }
  if (isCodeLine(t)) return true;
  if (nextLine && isCodeLine(nextLine)) return true;
  if (/[?।:]$/.test(t)) return true;

  const bnCharCount = (t.match(/[\u0980-\u09FF]/g) || []).length;
  // Long Bengali question sentence (>25 chars)
  if (bnCharCount > 0 && t.length > 25) return true;
  // Strong Bengali question prompts (only when reasonably sentence-like or clearly interrogative)
  if (t.length >= 16 && /(?:নিচের\s+কোনটি|আউটপুট\s+কী|বলা\s*হয়|ব্যবহার\s*করা\s*হয়|কোডের\s+ফলাফল|কী\s+হবে)/.test(t)) {
    return true;
  }
  // English question lead
  if (t.length > 30 && /^(?:which|what|how|why|when|where|who|in\s+python|the\s+output|find\s+the|state|define|choose|identify|name|if\s+a)/i.test(t)) {
    return true;
  }
  return false;
}

function parseCorruptedBadgeNumber(raw: string): number | null {
  const latin = bengaliToLatinDigits(raw).trim();
  if (/^\d{1,3}$/.test(latin)) {
    const n = Number(latin);
    if (n >= 1 && n <= 200) return n;
  }
  // Common OCR confusion for `(13` / `(i3` / `i2` / `l4`
  const digitLike = latin
    .replace(/[iIl|!]/g, '1')
    .replace(/[oO]/g, '0')
    .replace(/[sS]/g, '5')
    .replace(/[bB]/g, '8');
  if (/^\d{1,2}$/.test(digitLike)) {
    const n = Number(digitLike);
    if (n >= 1 && n <= 99) return n;
  }
  return null;
}

/**
 * Pass 1: Detects and sequentially normalizes leading question number badges
 * (including corrupted `[ 8 J`, `[5]`, `[0]`, `(C)`, `(D)`, `ie)`, `(13`, `(ট্রে`, `●`).
 * Returns updated lines plus a Set of line indices protected from MCQ option normalization.
 */
function normalizeQuestionBadges(lines: string[]): {
  lines: string[];
  protectedQuestionLines: Set<number>;
} {
  const out = [...lines];
  const protectedQuestionLines = new Set<number>();

  interface BadgeEntry {
    lineIdx: number;
    numHint: number | null;
    rest: string;
    wasExplicitClean: boolean;
  }
  const entries: BadgeEntry[] = [];

  for (let i = 0; i < out.length; i++) {
    const trimmed = out[i].trim();
    if (!trimmed || SECTION_OR_META_RE.test(trimmed)) continue;
    const nextLine = nextNonEmptyLine(out, i);

    // 1. Clean numbered question: `8. ...`, `9) ...`, `১. ...`
    const cleanNumMatch = trimmed.match(/^(?:Q(?:uestion)?\.?\s*|প্রশ্ন\s*)?([0-9০-৯]{1,3})\s*[.):।\-]\s+(.+)$/i);
    if (cleanNumMatch) {
      const n = Number(bengaliToLatinDigits(cleanNumMatch[1]));
      if (n >= 1 && n <= 200) {
        entries.push({ lineIdx: i, numHint: n, rest: cleanNumMatch[2].trim(), wasExplicitClean: true });
        protectedQuestionLines.add(i);
        continue;
      }
    }

    // 2. Bracketed numeric badge (including OCR-corrupted closing `J`/`j`/`I`/`l`/`|` or missing `]`):
    //    e.g. `[ 8 J Python-এ...`, `[5] What is...`, `[0] Which...`, `[12 ...`
    const bracketBadge = trimmed.match(/^\[\s*([0-9০-৯iIl|!]{1,3})\s*(?:[\]JjIl|]|\s)\s*[.:–—\-]*\s*(.{4,})$/);
    if (bracketBadge) {
      const rawToken = bracketBadge[1];
      const rest = bracketBadge[2].trim();
      const parsed = bengaliToLatinDigits(rawToken) === '0' ? null : parseCorruptedBadgeNumber(rawToken);
      if (parsed !== null || looksLikeQuestionLead(rest, nextLine)) {
        entries.push({ lineIdx: i, numHint: parsed, rest, wasExplicitClean: false });
        protectedQuestionLines.add(i);
        continue;
      }
    }

    // 3. Unclosed or closed paren numeric/digit-like badge: `(13 নিচের...`, `(i3 ...`, `(12) ...`, `(12 ...`
    const parenNumBadge = trimmed.match(/^\(\s*([0-9০-৯iIl|!]{1,3})\s*\)?\s+(.{4,})$/);
    if (parenNumBadge) {
      const rest = parenNumBadge[2].trim();
      const parsed = parseCorruptedBadgeNumber(parenNumBadge[1]);
      if (parsed !== null && (looksLikeQuestionLead(rest, nextLine) || rest.length >= 14)) {
        entries.push({ lineIdx: i, numHint: parsed, rest, wasExplicitClean: false });
        protectedQuestionLines.add(i);
        continue;
      }
    }

    // 4. Corrupted alpha/circular question badges: `(ie)`, `(ie`, `ie)`, `(C)`, `(D)`, `(A)`, `(B)`, `(ট্রে`, `●`, `◉`, `®`, `©`, `@`
    //    STRICTLY only when followed by a question stem, code block, or long Bengali sentence (>25 chars)!
    const corruptGlyphBadge = trimmed.match(
      /^(?:\(\s*([iIl1]e)\s*\)?|([iIl1]e)\s*\)|\(\s*([A-DⒶⒷⒸⒹ®©@])\s*\)|\[\s*([A-DⒶⒷⒸⒹ®©@])\s*[\]J]|\(\s*ট্রে?|\[\s*ট্রে?|[ⒶⒷⒸⒹ●◉◎■□◆◇►▸▪▫•®@]|©(?!\s*(?:19|20)\d{2}\b))\s*[\])।.:–—\-]*\s*(.{4,})$/i
    );
    if (corruptGlyphBadge) {
      const isExplicitIe = Boolean(corruptGlyphBadge[1] || corruptGlyphBadge[2]);
      const rest = corruptGlyphBadge[5].trim();
      // Guard: ensure it's NOT a multi-option inline line like `(A) 1   (B) 2`
      const hasInlineOptions = /(?:^|\s{2,})(?:\([B-D]\)|[B-D][.)]|[ⒷⒸⒹ®©])\s+\S/.test(rest);
      if (!hasInlineOptions && (looksLikeQuestionLead(rest, nextLine) || (isExplicitIe && rest.length >= 10))) {
        entries.push({ lineIdx: i, numHint: null, rest, wasExplicitClean: false });
        protectedQuestionLines.add(i);
        continue;
      }
    }

    // 5. Empty broken badge `[] What...`
    const emptyBadge = trimmed.match(/^(?:\[\s*\]|\(\s*\)|\{\s*\})\s+(.{6,})$/);
    if (emptyBadge && looksLikeQuestionLead(emptyBadge[1], nextLine)) {
      entries.push({ lineIdx: i, numHint: null, rest: emptyBadge[1].trim(), wasExplicitClean: false });
      protectedQuestionLines.add(i);
      continue;
    }

    // 6. Bare `Q. ...` already present
    const qDot = trimmed.match(/^Q\.\s+(.+)$/i);
    if (qDot) {
      entries.push({ lineIdx: i, numHint: null, rest: qDot[1].trim(), wasExplicitClean: false });
      protectedQuestionLines.add(i);
    }
  }

  // Consensus ascending base number (e.g., if anchors imply startNum = 8, fill `8., 9., 10., 11., 12., 13., 14.`)
  const startVotes = new Map<number, number>();
  entries.forEach((entry, idx) => {
    if (entry.numHint !== null) {
      const candidateStart = entry.numHint - idx;
      if (candidateStart >= 1 && candidateStart <= 200) {
        startVotes.set(candidateStart, (startVotes.get(candidateStart) ?? 0) + (entry.wasExplicitClean ? 2 : 1));
      }
    }
  });

  let bestStart: number | null = null;
  let bestScore = 0;
  for (const [start, score] of startVotes.entries()) {
    if (score > bestScore || (score === bestScore && bestStart !== null && start < bestStart)) {
      bestScore = score;
      bestStart = start;
    }
  }

  // Only rewrite corrupted/missing badges into sequential ascending numbers when we have a reliable anchor
  const canSequence = bestStart !== null && entries.length >= 1;
  entries.forEach((entry, idx) => {
    if (entry.wasExplicitClean) {
      // Preserve clean explicit numeric labels unless there is a multi-anchor consensus and this line matches
      return;
    }
    if (canSequence && bestStart !== null) {
      out[entry.lineIdx] = `${bestStart + idx}. ${entry.rest}`;
    } else if (entry.numHint !== null) {
      out[entry.lineIdx] = `${entry.numHint}. ${entry.rest}`;
    } else {
      out[entry.lineIdx] = `Q. ${entry.rest}`;
    }
  });

  return { lines: out, protectedQuestionLines };
}

/**
 * Pass 2: Merges wrapped Bengali/English question lines that break mid-sentence
 * (e.g. `...order-কে কী বলা` + `হয়?`) while keeping line breaks before/after code blocks
 * and never merging options or headers.
 */
function mergeWrappedQuestionLines(
  lines: string[],
  protectedQuestionLines: Set<number>
): { lines: string[]; protectedQuestionLines: Set<number> } {
  const out: string[] = [];
  const nextProtected = new Set<number>();

  const isOptionLike = (s: string): boolean => {
    const t = s.trim();
    return (
      /^(?:\([A-Ea-eক-ঙ]\)|[A-Ea-eক-ঙ][.)।])\s+/.test(t) ||
      /^[ⒶⓐⒷⓑⒸⓒⒹⓓ®©@]\s*\S/.test(t) ||
      // Side-by-side 2-option pair separated by 2+ spaces or tab (e.g. `1   2`, `selection   Iteration`)
      isUnlabeledOptionPair(t) !== null
    );
  };

  let inQuestionStem = false;
  let inCode = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      out.push('');
      inCode = false;
      continue;
    }

    const isQStart = protectedQuestionLines.has(i) || NUMERIC_QUESTION_RE.test(trimmed);
    const isHeader = SECTION_OR_META_RE.test(trimmed);
    const isCode = isCodeLine(raw) || (inCode && /^\s{2,}\S/.test(raw) && !isOptionLike(trimmed));
    const isOpt = !isQStart && isOptionLike(trimmed);

    if (isHeader) {
      inQuestionStem = false;
      inCode = false;
      out.push(raw);
      continue;
    }

    if (isQStart) {
      inCode = isCodeLine(trimmed.replace(/^(?:[0-9০-৯]{1,3}|Q)\.\s+/, ''));
      inQuestionStem = !inCode;
      nextProtected.add(out.length);
      out.push(raw);
      continue;
    }

    if (isCode) {
      inQuestionStem = false;
      inCode = true;
      out.push(raw);
      continue;
    }

    if (isOpt) {
      inQuestionStem = false;
      inCode = false;
      out.push(raw);
      continue;
    }

    // Merge wrapped continuation line onto the active question stem line if it broke mid-sentence
    if (inQuestionStem && out.length > 0 && out[out.length - 1].trim() !== '') {
      const prevTrimmed = out[out.length - 1].trim();
      const prevFinished = /[?।:;]$/.test(prevTrimmed);
      if (!prevFinished) {
        out[out.length - 1] = `${prevTrimmed} ${trimmed}`.replace(/\s{2,}/g, ' ');
        if (/[?।:]$/.test(trimmed)) {
          inQuestionStem = false;
        }
        continue;
      }
    }

    inQuestionStem = false;
    inCode = false;
    out.push(raw);
  }

  return { lines: out, protectedQuestionLines: nextProtected };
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

/** Strips stray leading pencil tick/junk (`✓`, `~`, `|`, `_`, quotes) from an obscured (A) option choice */
function stripOptionNoisePrefix(text: string): string {
  return text.replace(PENCIL_TICK_PREFIX_RE, '').trim();
}

/**
 * Checks whether a line holds 2 unlabeled side-by-side choices (e.g., `1   2`,
 * `Hello, world   Hello`, `selection   Iteration`), guarding against headers,
 * metadata, code lines, and long prose sentences.
 */
function isUnlabeledOptionPair(line: string): [string, string] | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 90) return null;
  if (SECTION_OR_META_RE.test(trimmed) || NUMERIC_QUESTION_RE.test(trimmed) || isCodeLine(trimmed)) {
    return null;
  }
  if (/^©\s*(?:19|20)\d{2}\b/.test(trimmed)) return null;
  if (/[?।]$/.test(trimmed)) return null;

  const parts = trimmed.split(/\t+|\s{2,}/).map((p) => stripOptionNoisePrefix(p)).filter(Boolean);
  if (parts.length !== 2) return null;
  if (parts[0].length > 42 || parts[1].length > 42) return null;
  // Don't split prose labels with colons like `Time: 1 hr   Marks: 10`
  if (/:\s/.test(parts[0]) || /:\s/.test(parts[1])) return null;
  return [parts[0], parts[1]];
}

/**
 * Splits a single line containing 2 side-by-side options (with any mix of explicit,
 * circled, or obscured/pencil-ticked `(A)` markers) into `[leftText, rightText]`.
 */
function extractTwoColumnChoices(line: string): [string, string] | null {
  const trimmed = line.trim();
  if (!trimmed || SECTION_OR_META_RE.test(trimmed) || NUMERIC_QUESTION_RE.test(trimmed)) {
    return null;
  }

  // Case 1: Explicit or circled markers on the same line (2 items)
  INLINE_ANY_OPT_RE.lastIndex = 0;
  const hits: Array<{ start: number; end: number; lead: string; isCircled: boolean }> = [];
  let m: RegExpExecArray | null;
  while ((m = INLINE_ANY_OPT_RE.exec(trimmed)) !== null) {
    const lead = m[1] || '';
    const parenToken = m[2];
    const bareCircled = m[3];
    const isCircled = Boolean(
      bareCircled || (parenToken && new RegExp(`[${CIRCLED_MCQ_CLASS}]`).test(parenToken))
    );
    if (m.index > 0 && lead.length < 2 && isCircled && !/^[Ⓐⓐ🅐🅰Ⓑⓑ🅑🅱Ⓒⓒ🅒Ⓓⓓ🅓Ⓔⓔ]/.test(bareCircled || parenToken || '')) {
      continue;
    }
    hits.push({ start: m.index, end: INLINE_ANY_OPT_RE.lastIndex, lead, isCircled });
  }

  if (hits.length === 2 && hits[0].start === 0) {
    const left = stripOptionNoisePrefix(trimmed.slice(hits[0].end, hits[1].start));
    const right = stripOptionNoisePrefix(trimmed.slice(hits[1].end));
    if (left && right) return [left, right];
  }

  // Case 2: First option obscured by pencil tick, second option has `(B)` / `(D)` / circled marker!
  //   e.g. `✓ Indentation   (B) Looping` or `1   (B) 2`
  if (hits.length === 1 && hits[0].start > 0) {
    const leftRaw = trimmed.slice(0, hits[0].start).trim();
    const right = stripOptionNoisePrefix(trimmed.slice(hits[0].end));
    const left = stripOptionNoisePrefix(leftRaw);
    if (left && right && left.length <= 42 && right.length <= 42) {
      return [left, right];
    }
  }

  // Case 3: Pure unlabeled 2-column pair (`1   2`, `Hello, world   Hello`, `selection   Iteration`)
  return isUnlabeledOptionPair(trimmed);
}

function isShortOptionLineCandidate(rawLine: string, isProtectedQuestion: boolean): boolean {
  if (isProtectedQuestion) return false;
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.length > 96) return false;
  if (NUMERIC_QUESTION_RE.test(trimmed)) return false;
  if (/^©\s*(?:19|20)\d{2}\b/.test(trimmed)) return false;
  if (/\?\s*$/.test(trimmed)) return false;
  return LINE_START_CIRCLED_OPT_RE.test(rawLine) || LINE_START_EXPLICIT_OPT_RE.test(rawLine);
}

/**
 * Pass 3: Strict option-grid normalizer with 2×2 grid splitting and off-by-one protection:
 *  - Skips protected question stem lines (never turns leading question badges into MCQ options!)
 *  - Detects 2×2 side-by-side option grids (including unlabeled pairs like `1   2`,
 *    `Hello, world   Hello`, `selection   Iteration`) and assigns strictly:
 *      Row 1 Left -> (A), Row 1 Right -> (B)
 *      Row 2 Left -> (C), Row 2 Right -> (D)
 *  - Detects obscured `(A)` option lines (e.g., pencil tick obscuring `Ⓐ`) right before `(B)/(C)/(D)`
 *    so remaining options never shift off-by-one.
 *  - Normalizes inline & vertical circled option grids positionally (A)–(D).
 *  - Leaves copyright lines (`© 2026 ...`), numbers (`8.`–`14.`), and standalone glyphs untouched.
 */
function normalizeCircledMCQMarkers(
  lines: string[],
  protectedQuestionLines: Set<number>
): string[] {
  const out = [...lines];

  // Clean glued line-start explicit markers like `(A)AI` -> `(A) AI` (skip protected question lines)
  for (let i = 0; i < out.length; i++) {
    if (protectedQuestionLines.has(i)) continue;
    out[i] = out[i].replace(/^(\s*\([A-Eক-ঙ]\))(?=[A-Za-z0-9\u0980-\u09FF"'])/, '$1 ');
  }

  const handled = new Set<number>();

  // Pass 3A: Detect 2×2 side-by-side option grids (2 consecutive 2-column rows)
  for (let i = 0; i + 1 < out.length; i++) {
    if (handled.has(i) || handled.has(i + 1)) continue;
    if (protectedQuestionLines.has(i) || protectedQuestionLines.has(i + 1)) continue;
    if (isCodeLine(out[i]) || isCodeLine(out[i + 1])) continue;

    // Ensure preceding context is a question/code/blank (not unrelated document metadata)
    const row1 = extractTwoColumnChoices(out[i]);
    const row2 = extractTwoColumnChoices(out[i + 1]);
    if (row1 && row2) {
      out[i] = `(A) ${row1[0]}   (B) ${row1[1]}`;
      out[i + 1] = `(C) ${row2[0]}   (D) ${row2[1]}`;
      handled.add(i);
      handled.add(i + 1);
      i++;
    }
  }

  // Pass 3B: Single-line inline option grids (including obscured `(A)` prefix before `(B)/(C)/(D)`)
  for (let i = 0; i < out.length; i++) {
    if (handled.has(i) || protectedQuestionLines.has(i)) continue;
    const line = out[i];
    if (!line.trim() || NUMERIC_QUESTION_RE.test(line) || SECTION_OR_META_RE.test(line)) continue;

    // Sub-case: Obscured `(A)` prefix followed by explicit `(B)`, `(C)`, `(D)` on one line
    const obscuredInline = line.match(
      /^(\s*[^(\n]{1,42}?)\s{2,}(?:\(B\)|B[.)])\s+(.+?)\s{1,}(?:\(C\)|C[.)])\s+(.+?)\s{1,}(?:\(D\)|D[.)])\s+(.+)$/
    );
    if (obscuredInline) {
      const aText = stripOptionNoisePrefix(obscuredInline[1]);
      if (aText && !NUMERIC_QUESTION_RE.test(aText)) {
        out[i] = `(A) ${aText}   (B) ${obscuredInline[2].trim()}   (C) ${obscuredInline[3].trim()}   (D) ${obscuredInline[4].trim()}`;
        handled.add(i);
        continue;
      }
    }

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
      const isCircled = Boolean(
        bareCircled || (parenToken && new RegExp(`[${CIRCLED_MCQ_CLASS}]`).test(parenToken))
      );
      const explicitLetter = !isCircled ? parenToken || bareExplicit : undefined;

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

    if (hits.length < 2) continue;

    // Assign strictly sequential (A)–(D) labels from the start (preserving explicit anchors only when aligned)
    let rebuilt = '';
    let cursor = 0;
    hits.forEach((hit, idx) => {
      rebuilt += line.slice(cursor, hit.start);
      const label = POSITIONAL_LABELS[idx] ?? `(${String.fromCharCode(65 + idx)})`;
      rebuilt += `${hit.lead}${label} `;
      cursor = hit.end;
    });
    rebuilt += line.slice(cursor);
    out[i] = rebuilt;
    handled.add(i);
  }

  // Pass 3C: Vertical option grids (including obscured first `(A)` line right above `(B)/(C)/(D)`)
  let i = 0;
  while (i < out.length) {
    if (handled.has(i) || !isShortOptionLineCandidate(out[i], protectedQuestionLines.has(i))) {
      i++;
      continue;
    }

    const groupIndices: number[] = [];
    let j = i;
    while (j < out.length) {
      if (!out[j].trim()) break;
      if (!handled.has(j) && isShortOptionLineCandidate(out[j], protectedQuestionLines.has(j))) {
        groupIndices.push(j);
        j++;
      } else {
        break;
      }
    }

    if (groupIndices.length >= 2) {
      // Check if option `(A)` was obscured by a pencil tick on the line IMMEDIATELY before `(B), (C), (D)`!
      const firstLineExplicit = out[groupIndices[0]].match(LINE_START_EXPLICIT_OPT_RE);
      const firstLetter = firstLineExplicit ? (firstLineExplicit[2] || firstLineExplicit[3]).toUpperCase() : null;

      if (firstLetter === 'B' && groupIndices[0] > 0) {
        const prevIdx = groupIndices[0] - 1;
        const prevTrimmed = out[prevIdx]?.trim() ?? '';
        const prevCanBeObscuredA =
          prevTrimmed.length > 0 &&
          prevTrimmed.length <= 64 &&
          !protectedQuestionLines.has(prevIdx) &&
          !NUMERIC_QUESTION_RE.test(prevTrimmed) &&
          !SECTION_OR_META_RE.test(prevTrimmed) &&
          !isCodeLine(prevTrimmed) &&
          !/[?।:]$/.test(prevTrimmed);

        if (prevCanBeObscuredA) {
          out[prevIdx] = `(A) ${stripOptionNoisePrefix(prevTrimmed)}`;
          handled.add(prevIdx);
          groupIndices.unshift(prevIdx);
        }
      }

      const hasAnyCircled = groupIndices.some((idx) => LINE_START_CIRCLED_OPT_RE.test(out[idx]));
      if (hasAnyCircled) {
        groupIndices.forEach((lineIdx, pos) => {
          const line = out[lineIdx];
          const label = POSITIONAL_LABELS[pos] ?? `(${String.fromCharCode(65 + pos)})`;
          const explicitMatch = line.match(LINE_START_EXPLICIT_OPT_RE);
          if (explicitMatch) {
            // Normalize explicit marker consistently to `(A)` / `(B)` / `(C)` / `(D)`
            out[lineIdx] = `${explicitMatch[1]}${label} ${stripOptionNoisePrefix(explicitMatch[4])}`;
            return;
          }
          const circledMatch = line.match(LINE_START_CIRCLED_OPT_RE);
          if (circledMatch) {
            out[lineIdx] = `${circledMatch[1]}${label} ${stripOptionNoisePrefix(circledMatch[4])}`;
          }
        });
      }
    }

    i = Math.max(j, i + 1);
  }

  return out;
}

/** Removes lone 1–2 char scanner noise lines from very top/bottom margins */
function trimEdgeGarbageLines(lines: string[]): string[] {
  const isGarbage = (l: string): boolean => {
    const t = l.trim();
    if (!t) return true;
    return t.length <= 2 && /^[0-9|!~`'".,;:\-_=\\/*^<>()\[\]{}।©®@]+$/.test(t);
  };

  let start = 0;
  let end = lines.length - 1;
  while (start <= end && isGarbage(lines[start])) start++;
  while (end >= start && isGarbage(lines[end])) end--;
  return lines.slice(start, end + 1);
}

/**
 * Post-OCR Smart Text Sanitizer & Formatter:
 * 1. Removes lone edge-noise lines at top/bottom margins.
 * 2. Distinguishes leading question number badges (`[ 8 J`, `(C)`, `(D)`, `ie)`, `(13`, `(ট্রে`)
 *    from MCQ options and normalizes them sequentially (`8.`, `9.`, `10.`, ...).
 * 3. Merges wrapped Bengali/English question lines mid-sentence while keeping line breaks
 *    around Python code blocks and restoring 4-space code indentation.
 * 4. Splits 2×2 option grids (`1   2`, `Hello, world   Hello`, `selection   Iteration`),
 *    recovers obscured `(A)` options with pencil ticks, and assigns strict sequential
 *    `(A)`, `(B)`, `(C)`, `(D)` labels with zero off-by-one shift.
 */
export function sanitizeOCRText(raw: string): string {
  if (!raw) return '';

  const normalizedNewlines = raw
    .replace(/\r\n/g, '\n')
    .replace(/\u200B|\uFEFF/g, '') // strip zero-width junk (preserve ZWNJ/ZWJ for Bengali)
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");

  let lines = normalizedNewlines.split('\n').map((l) => l.replace(/[ \t]+$/g, ''));

  // Step 1: Trim lone edge-noise lines
  lines = trimEdgeGarbageLines(lines);

  // Step 2: Detect and sequentially normalize question badges (protects stem lines from option rewriting)
  const badgePass = normalizeQuestionBadges(lines);
  lines = badgePass.lines;
  let protectedLines = badgePass.protectedQuestionLines;

  // Step 3: Merge wrapped Bengali/English question lines mid-sentence while preserving code blocks
  const wrapPass = mergeWrappedQuestionLines(lines, protectedLines);
  lines = wrapPass.lines;
  protectedLines = wrapPass.protectedQuestionLines;

  // Step 4: Normalize 2×2 / inline / vertical MCQ option grids (strict sequential (A)–(D))
  lines = normalizeCircledMCQMarkers(lines, protectedLines);

  // Step 5: Auto-spacing & 4-space code block indentation normalization
  let inCode = false;
  let codeBuffer: string[] = [];
  const cleanedLines: string[] = [];

  const flushCodeBuffer = () => {
    if (codeBuffer.length > 0) {
      const normalized = normalizeCodeBlockIndentation(codeBuffer);
      cleanedLines.push(...normalized);
      codeBuffer = [];
    }
    inCode = false;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushCodeBuffer();
      if (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] !== '') {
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
    const leadingMatch = line.match(/^([ \t]+)/);
    const leadLen = leadingMatch ? leadingMatch[1].replace(/\t/g, '    ').length : 0;

    if (!looksLikeOption && (isCodeLine(line) || (inCode && leadLen >= 2))) {
      inCode = true;
      const normalizedLead = leadingMatch ? leadingMatch[1].replace(/\t/g, '    ') : '';
      codeBuffer.push(`${normalizedLead}${trimmed}`);
      continue;
    }

    flushCodeBuffer();
    // Collapse huge OCR horizontal padding (5+ spaces) into a clean 3-space gap so inline MCQ options remain cleanly separated
    const compacted = trimmed.replace(/[ \t]{5,}/g, '   ');
    cleanedLines.push(compacted);
  }
  flushCodeBuffer();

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
  return roundMarks(
    questions.reduce((sum, q) => sum + (Number.isFinite(q.marks) ? q.marks : 0), 0)
  );
}

export function getPaperTotalMarks(sections: Array<{ questions: Array<{ marks: number }> }>): number {
  return roundMarks(sections.reduce((sum, s) => sum + getMarksTotal(s.questions), 0));
}
