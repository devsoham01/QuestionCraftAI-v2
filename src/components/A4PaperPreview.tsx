import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ExamMetadata, PaperQuestion, PaperSection, QuestionPaper } from '../types';
import {
  formatMarksValue,
  formatNumberForScript,
  formatOptionBadge,
  getMarksTotal,
  getPaperTotalMarks,
} from '../utils/textHelpers';
import { QuestionStem } from './QuestionStem';

interface A4PaperPreviewProps {
  paper: QuestionPaper;
  mode?: 'question_paper' | 'answer_sheet';
  zoom?: number;
  exportContainerRef?: React.RefObject<HTMLDivElement | null>;
  onPageCountChange?: (count: number) => void;
}

type LayoutBlock =
  | { id: string; kind: 'header' }
  | { id: string; kind: 'section'; section: PaperSection; sectionMarks: number }
  | { id: string; kind: 'question'; question: PaperQuestion; displayNum: string }
  | { id: string; kind: 'answer'; question: PaperQuestion; displayNum: string }
  | { id: string; kind: 'general_notes'; notes: string }
  | { id: string; kind: 'end_marker' };

function chooseMcqGridClass(question: PaperQuestion, pref: ExamMetadata['mcqLayout']): string {
  if (pref === '1-col') return 'paper-mcq-1col';
  if (pref === '2-col') return 'paper-mcq-2col';
  if (pref === '4-col') return 'paper-mcq-4col';
  const maxLen = question.options.reduce((max, o) => Math.max(max, o.text.length), 0);
  if (question.options.length === 4 && maxLen <= 14) return 'paper-mcq-4col';
  if (maxLen <= 44) return 'paper-mcq-2col';
  return 'paper-mcq-1col';
}

function formatMarks(marks: number, script: 'latin' | 'bengali'): string {
  return `[${formatMarksValue(marks, script)}]`;
}

function BlockRenderer({
  block,
  paper,
  mode,
}: {
  block: LayoutBlock;
  paper: QuestionPaper;
  mode: 'question_paper' | 'answer_sheet';
}) {
  const { metadata, instructions } = paper;

  if (block.kind === 'header') {
    const calculatedTotal = getPaperTotalMarks(paper.sections);
    const effectiveFullMarks =
      metadata.autoFullMarks !== false ? calculatedTotal : metadata.fullMarks;
    const formattedFullMarks = formatMarksValue(effectiveFullMarks, metadata.numeralScript);

    if (mode === 'answer_sheet') {
      return (
        <div>
          <div className="paper-letterhead">
            {metadata.paperCode && <div className="paper-code-badge">Code: {metadata.paperCode}</div>}
            <div className="paper-institution">{metadata.institutionName || 'Institution Name'}</div>
            {metadata.institutionAddress && (
              <div className="paper-address">{metadata.institutionAddress}</div>
            )}
            <div className="paper-exam-title">{metadata.examName || 'Examination Name'}</div>
            <div className="answer-sheet-banner">ANSWER SHEET / ANSWER KEY</div>
          </div>

          <table className="paper-meta-grid">
            <colgroup>
              <col className="paper-meta-col-left" />
              <col className="paper-meta-col-mid" />
              <col className="paper-meta-col-right" />
            </colgroup>
            <tbody>
              <tr>
                <td>
                  <span className="paper-meta-label">Class: </span>
                  {metadata.className || '—'}
                </td>
                <td>
                  <span className="paper-meta-label">Subject: </span>
                  {metadata.subject || '—'}
                </td>
                <td>
                  <span className="paper-meta-label">Date: </span>
                  {metadata.examDate || '____________'}
                </td>
              </tr>
              <tr>
                <td>
                  <span className="paper-meta-label">Time: </span>
                  {metadata.duration || '—'}
                </td>
                <td>
                  <span className="paper-meta-label">Full Marks: </span>
                  {formattedFullMarks}
                </td>
                <td className="paper-meta-custom-cell">
                  {metadata.customRightNote?.trim() ? metadata.customRightNote : ''}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      );
    }

    return (
      <div>
        <div className="paper-letterhead">
          {metadata.paperCode && <div className="paper-code-badge">Code: {metadata.paperCode}</div>}
          <div className="paper-institution">{metadata.institutionName || 'Institution Name'}</div>
          {metadata.institutionAddress && (
            <div className="paper-address">{metadata.institutionAddress}</div>
          )}
          <div className="paper-exam-title">{metadata.examName || 'Examination Name'}</div>
        </div>

        <table className="paper-meta-grid">
          <colgroup>
            <col className="paper-meta-col-left" />
            <col className="paper-meta-col-mid" />
            <col className="paper-meta-col-right" />
          </colgroup>
          <tbody>
            <tr>
              <td>
                <span className="paper-meta-label">Class: </span>
                {metadata.className || '—'}
              </td>
              <td>
                <span className="paper-meta-label">Subject: </span>
                {metadata.subject || '—'}
              </td>
              <td>
                <span className="paper-meta-label">Date: </span>
                {metadata.examDate || '____________'}
              </td>
            </tr>
            <tr>
              <td>
                <span className="paper-meta-label">Time: </span>
                {metadata.duration || '—'}
              </td>
              <td>
                <span className="paper-meta-label">Full Marks: </span>
                {formattedFullMarks}
              </td>
              <td className="paper-meta-custom-cell">
                {metadata.customRightNote?.trim() ? metadata.customRightNote : ''}
              </td>
            </tr>
          </tbody>
        </table>

        {instructions.filter((l) => l.trim()).length > 0 && (
          <div className="paper-instructions">
            <div className="paper-instructions-title">General Instructions:</div>
            <ol>
              {instructions
                .filter((l) => l.trim())
                .map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
            </ol>
          </div>
        )}
      </div>
    );
  }

  if (block.kind === 'section') {
    const marksLabel = formatMarksValue(block.sectionMarks, metadata.numeralScript);
    return (
      <div className="paper-section-heading">
        <div>
          <div className="paper-section-title">{block.section.title}</div>
          {mode === 'question_paper' && block.section.subtitle && (
            <div className="paper-section-subtitle">{block.section.subtitle}</div>
          )}
        </div>
        {metadata.showSectionTotals && block.sectionMarks > 0 && (
          <div className="paper-section-total">({marksLabel} Marks)</div>
        )}
      </div>
    );
  }

  if (block.kind === 'answer') {
    const q = block.question;
    const correctOpts = q.type === 'mcq' ? q.options.filter((o) => o.isCorrect) : [];
    const note = q.answerNote?.trim() ?? '';
    const hasContent = correctOpts.length > 0 || note.length > 0;
    return (
      <div className="answer-sheet-row">
        <div className="answer-sheet-num">{block.displayNum}.</div>
        <div className="answer-sheet-body">
          {correctOpts.length > 0 && (
            <span className="answer-sheet-correct-opt">
              {correctOpts.map((o) => `${formatOptionBadge(o.label)} ${o.text}`).join(', ')}
            </span>
          )}
          {note ? (
            <span className="answer-sheet-text">{note}</span>
          ) : !hasContent ? (
            <span className="answer-sheet-empty">— No answer recorded —</span>
          ) : null}
        </div>
      </div>
    );
  }

  if (block.kind === 'general_notes') {
    return (
      <div className="answer-sheet-general-notes">
        <div className="answer-sheet-general-title">General Answer Notes:</div>
        <div className="answer-sheet-text">{block.notes}</div>
      </div>
    );
  }

  if (block.kind === 'end_marker') {
    return (
      <div className="paper-end-marker">
        {mode === 'answer_sheet' ? '— End of Answer Sheet —' : (metadata.endMarkerText || '— End of Question Paper —')}
      </div>
    );
  }

  const q = block.question;
  return (
    <div className="paper-q-item">
      <div className="paper-q-number">{block.displayNum}.</div>
      <div className="paper-q-body">
        <QuestionStem
          text={q.text}
          variant="paper"
          suffix={
            q.type === 'true_false' ? (
              <span className="paper-tf-hint">[True / False]</span>
            ) : null
          }
        />

        {q.type === 'mcq' && q.options.length > 0 && (
          <div className={`paper-mcq-options ${chooseMcqGridClass(q, metadata.mcqLayout)}`}>
            {q.options.map((opt) => (
              <div key={opt.id} className="paper-mcq-opt">
                <span className="paper-mcq-label">{formatOptionBadge(opt.label)}</span>
                <span>{opt.text}</span>
              </div>
            ))}
          </div>
        )}

        {q.type === 'multi_part' && q.subQuestions.length > 0 && (
          <div className="paper-sub-list">
            {q.subQuestions.map((sub) => (
              <div key={sub.id} className="paper-sub-row">
                <span className="paper-sub-label">{sub.label}</span>
                <span className="paper-sub-text">{sub.text}</span>
                {sub.marks > 0 && (
                  <span className="paper-sub-marks">
                    {formatMarks(sub.marks, metadata.numeralScript)}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {q.type === 'match' && q.matchPairs.length > 0 && (
          <table className="paper-match-table">
            <thead>
              <tr>
                <th style={{ width: '50%' }}>Column A</th>
                <th style={{ width: '50%' }}>Column B</th>
              </tr>
            </thead>
            <tbody>
              {q.matchPairs.map((pair, idx) => (
                <tr key={pair.id}>
                  <td>
                    <strong>{formatNumberForScript(idx + 1, metadata.numeralScript)}.</strong> {pair.left}
                  </td>
                  <td>{pair.right}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="paper-q-marks">
        {q.marks > 0 ? formatMarks(q.marks, metadata.numeralScript) : ''}
      </div>
    </div>
  );
}

export function A4PaperPreview({
  paper,
  mode = 'question_paper',
  zoom = 0.82,
  exportContainerRef,
  onPageCountChange,
}: A4PaperPreviewProps) {
  const measureRef = useRef<HTMLDivElement>(null);
  const [fontVersion, setFontVersion] = useState(0);

  const { metadata } = paper;
  const marginClass = `a4-margin-${metadata.marginPreset}`;
  const fontClass = `a4-font-${metadata.fontStyle}`;

  // Wait for bundled Bengali/English fonts before measuring block heights
  useEffect(() => {
    let active = true;
    if ('fonts' in document) {
      document.fonts.ready.then(() => {
        if (active) setFontVersion((v) => v + 1);
      });
    }
    return () => {
      active = false;
    };
  }, []);

  const blocks = useMemo<LayoutBlock[]>(() => {
    const list: LayoutBlock[] = [{ id: '__header__', kind: 'header' }];
    let continuousCounter = 0;

    // Automatically hide empty sections (0 questions) from Live Preview & Exported PDF
    const nonEmptySections = paper.sections.filter((s) => s.questions.length > 0);

    for (const section of nonEmptySections) {
      list.push({
        id: `sec_${section.id}`,
        kind: 'section',
        section,
        sectionMarks: getMarksTotal(section.questions),
      });

      let sectionCounter = 0;
      for (const q of section.questions) {
        continuousCounter += 1;
        sectionCounter += 1;
        const n = metadata.numberingMode === 'continuous' ? continuousCounter : sectionCounter;
        const displayNum = q.customNumber || formatNumberForScript(n, metadata.numeralScript);
        list.push({
          id: `${mode === 'answer_sheet' ? 'ans' : 'q'}_${q.id}`,
          kind: mode === 'answer_sheet' ? 'answer' : 'question',
          question: q,
          displayNum,
        });
      }
    }

    if (mode === 'answer_sheet' && paper.answerSheetNotes?.trim()) {
      list.push({
        id: '__general_notes__',
        kind: 'general_notes',
        notes: paper.answerSheetNotes.trim(),
      });
    }

    if (metadata.showEndMarker && (nonEmptySections.length > 0 || (mode === 'answer_sheet' && paper.answerSheetNotes?.trim()))) {
      list.push({ id: '__end__', kind: 'end_marker' });
    }
    return list;
  }, [paper.sections, paper.answerSheetNotes, mode, metadata.numberingMode, metadata.numeralScript, metadata.showEndMarker]);

  const [pages, setPages] = useState<LayoutBlock[][]>(() => [blocks]);

  // Real DOM-based continuous A4 pagination:
  // - Flows questions immediately below the Exam Info / Instructions header on Page 1.
  // - Splits cleanly between individual questions when remaining height runs out.
  // - Never pushes an entire section off Page 1 leaving massive blank space.
  useLayoutEffect(() => {
    const host = measureRef.current;
    if (!host) {
      setPages([blocks]);
      return;
    }

    const pageSample = host.querySelector<HTMLElement>('[data-measure-page]');
    const headerSample = host.querySelector<HTMLElement>('[data-measure-running-header]');
    const footerSample = host.querySelector<HTMLElement>('[data-measure-footer]');
    const blockEls = host.querySelectorAll<HTMLElement>('[data-block-idx]');

    if (!pageSample) {
      setPages([blocks]);
      return;
    }

    const style = window.getComputedStyle(pageSample);
    const padTop = parseFloat(style.paddingTop) || 0;
    const padBottom = parseFloat(style.paddingBottom) || 0;
    const pageOuterH = pageSample.offsetHeight || 1123;
    const innerHeight = Math.max(400, pageOuterH - padTop - padBottom);
    const footerHeight = footerSample ? footerSample.offsetHeight + 16 : 32;
    const runningHeaderHeight =
      metadata.showRunningHeader && headerSample ? headerSample.offsetHeight + 18 : 0;

    const firstPageMax = Math.max(200, innerHeight - footerHeight);
    const nextPageMax = Math.max(200, innerHeight - footerHeight - runningHeaderHeight);

    const heights: number[] = [];
    blockEls.forEach((el) => {
      const rect = el.getBoundingClientRect();
      heights.push(rect.height);
    });

    const packed: LayoutBlock[][] = [];
    let current: LayoutBlock[] = [];
    let used = 0;

    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      const h = heights[i] ?? 24;
      const maxH = packed.length === 0 ? firstPageMax : nextPageMax;
      const remaining = maxH - used;

      // Only avoid a truly orphaned section heading when there is very little space left
      // (less than heading + ~120px) AND the first question actually fits on a fresh page.
      // Never kick a whole section off Page 1 when Page 1 still has plenty of room!
      let forceNewPage = false;
      if (
        block.kind === 'section' &&
        i + 1 < blocks.length &&
        (blocks[i + 1].kind === 'question' || blocks[i + 1].kind === 'answer')
      ) {
        const nextQH = heights[i + 1] ?? 0;
        const headingPlusNext = h + nextQH;
        const nextFitsOnFreshPage = headingPlusNext <= nextPageMax;
        if (current.length > 0 && headingPlusNext > remaining && nextFitsOnFreshPage) {
          // Push section + first question together only when Page 1 doesn't have >45% blank space left
          // OR when the first question is genuinely compact enough that pushing feels cleaner.
          const isMostlyEmptyFirstPage = packed.length === 0 && remaining > firstPageMax * 0.45;
          if (!isMostlyEmptyFirstPage) {
            forceNewPage = true;
          }
        }
      } else if (current.length > 0 && used + h > maxH) {
        // Individual question or end marker doesn't fit — push ONLY this item to next page
        // (unless we're right below the header on a mostly-empty Page 1 and this single item is huge)
        const onlyHeaderSoFar = packed.length === 0 && current.length === 1 && current[0].kind === 'header';
        if (!onlyHeaderSoFar) {
          forceNewPage = true;
        }
      }

      if (forceNewPage) {
        packed.push(current);
        current = [block];
        used = h;
      } else {
        current.push(block);
        used += h;
      }
    }
    if (current.length > 0) packed.push(current);
    if (packed.length === 0) packed.push([]);

    setPages(packed);
    onPageCountChange?.(packed.length);
  }, [blocks, marginClass, fontClass, fontVersion, metadata.showRunningHeader, metadata.showPageNumbers, paper, mode, onPageCountChange]);

  const totalPages = pages.length;
  const hasAnyQuestions = paper.sections.some((s) => s.questions.length > 0);
  const hasAnyContent = hasAnyQuestions || (mode === 'answer_sheet' && Boolean(paper.answerSheetNotes?.trim()));

  return (
    <>
      {/* Hidden exact-dimension A4 measurement host */}
      <div className="a4-measure-host no-print" ref={measureRef} aria-hidden="true">
        <div
          data-measure-page="true"
          className={`a4-page ${marginClass} ${fontClass}`}
        >
          <div data-measure-running-header="true" className="a4-running-header">
            <span>{metadata.examName || 'Examination'}{mode === 'answer_sheet' ? ' — Answer Key' : ''}</span>
            <span>{metadata.subject || ''}</span>
          </div>
          <div className="a4-content">
            {blocks.map((block, idx) => (
              <div key={block.id} data-block-idx={idx} style={{ display: 'flow-root' }}>
                <BlockRenderer block={block} paper={paper} mode={mode} />
              </div>
            ))}
          </div>
          <div data-measure-footer="true" className="a4-footer">
            <span>{metadata.footerLeft || ' '}</span>
            <span className="a4-footer-center">Page 1 of 1</span>
            <span>{metadata.footerRight || ' '}</span>
          </div>
        </div>
      </div>

      {/* Visible Paginated A4 Sheets */}
      <div
        ref={exportContainerRef}
        className="a4-pages-stack"
        style={{
          transform: zoom === 1 ? undefined : `scale(${zoom})`,
          marginBottom: zoom < 1 ? `${-(1 - zoom) * totalPages * 180}px` : undefined,
        }}
      >
        {pages.map((pageBlocks, pIdx) => {
          const isFirst = pIdx === 0;
          const isLast = pIdx === totalPages - 1;
          const pageNum = formatNumberForScript(pIdx + 1, metadata.numeralScript);
          const totalNum = formatNumberForScript(totalPages, metadata.numeralScript);

          return (
            <article
              key={`page-${pIdx}`}
              data-export-page={pIdx}
              className={`a4-page a4-page-export ${marginClass} ${fontClass}`}
            >
              {!isFirst && metadata.showRunningHeader && (
                <div className="a4-running-header">
                  <span>
                    {metadata.institutionName} — {metadata.examName}
                    {mode === 'answer_sheet' ? ' (Answer Sheet)' : ''}
                  </span>
                  <span>{metadata.subject}</span>
                </div>
              )}

              <div className="a4-content">
                {pageBlocks.map((block) => (
                  <BlockRenderer key={block.id} block={block} paper={paper} mode={mode} />
                ))}
                {isFirst && !hasAnyContent && (
                  <div className="paper-empty-hint no-print">
                    {mode === 'answer_sheet'
                      ? 'Add questions and record answers in the left panel to populate this Answer Sheet.'
                      : 'Add questions to any section in the left editor to populate this examination paper.'}
                  </div>
                )}
              </div>

              <div className="a4-footer">
                <span style={{ flex: 1 }}>
                  {metadata.footerLeft}
                </span>
                {metadata.showPageNumbers && (
                  <span className="a4-footer-center">
                    Page {pageNum} of {totalNum}
                  </span>
                )}
                <span style={{ flex: 1, textAlign: 'right' }}>
                  {!isLast ? 'P.T.O. →' : metadata.footerRight}
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
