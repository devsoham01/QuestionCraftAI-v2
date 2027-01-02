import { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  FileText,
  KeyRound,
  Layers,
  ListChecks,
  Loader2,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Printer,
  Settings2,
  Trash2,
} from 'lucide-react';
import type {
  ExamMetadata,
  PaperQuestion,
  PaperSection,
  Question,
  QuestionPaper,
} from '../types';
import { QUESTION_TYPE_LABELS } from '../types';
import { exportA4PagesToPDF } from '../utils/pdfExport';
import { INSTRUCTION_PRESETS } from '../utils/sampleData';
import { createBlankPaper } from '../utils/storage';
import {
  createId,
  formatDateInputValue,
  formatMarksValue,
  formatNumberForScript,
  formatOptionBadge,
  getMarksTotal,
  getPaperTotalMarks,
  normalizeDateInputOnBlur,
  roundMarks,
} from '../utils/textHelpers';
import { A4PaperPreview } from './A4PaperPreview';
import { BankPickerModal } from './BankPickerModal';
import { QuestionEditorModal } from './QuestionEditorModal';
import { QuestionStem } from './QuestionStem';

interface PaperBuilderViewProps {
  papers: QuestionPaper[];
  activePaperId: string;
  questionBank: Question[];
  onSelectPaper: (id: string) => void;
  onUpdatePaper: (updated: QuestionPaper) => void;
  onCreatePaper: (paper: QuestionPaper) => void;
  onDeletePaper: (id: string) => void;
  notify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type BuilderTab = 'details' | 'instructions' | 'sections' | 'layout' | 'answers';

function toPaperQuestion(q: Question): PaperQuestion {
  return {
    id: createId('pq'),
    sourceQuestionId: q.id,
    type: q.type,
    language: q.language,
    text: q.text,
    options: q.options.map((o) => ({ ...o, id: createId('opt') })),
    subQuestions: q.subQuestions.map((s) => ({ ...s, id: createId('sub') })),
    matchPairs: q.matchPairs.map((p) => ({ ...p, id: createId('pair') })),
    marks: q.marks,
    answerNote: q.answerNote,
  };
}

export function PaperBuilderView({
  papers,
  activePaperId,
  questionBank,
  onSelectPaper,
  onUpdatePaper,
  onCreatePaper,
  onDeletePaper,
  notify,
}: PaperBuilderViewProps) {
  const exportContainerRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<BuilderTab>('sections');
  const [previewOnly, setPreviewOnly] = useState(false);
  const [zoom, setZoom] = useState(0.76);
  const [pageCount, setPageCount] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState('');

  const [pickerSectionId, setPickerSectionId] = useState<string | null>(null);
  const [manualSectionId, setManualSectionId] = useState<string | null>(null);
  const [editingPQ, setEditingPQ] = useState<{ sectionId: string; pq: PaperQuestion } | null>(null);

  const paper = papers.find((p) => p.id === activePaperId) ?? papers[0];
  if (!paper) return null;

  const isAutoFullMarks = paper.metadata.autoFullMarks !== false;
  const totalQuestionMarks = getPaperTotalMarks(paper.sections);
  const effectiveFullMarks = isAutoFullMarks ? totalQuestionMarks : paper.metadata.fullMarks;
  const totalQuestions = paper.sections.reduce((sum, s) => sum + s.questions.length, 0);
  const marksDiff = roundMarks(totalQuestionMarks - effectiveFullMarks);

  const patchMeta = <K extends keyof ExamMetadata>(key: K, value: ExamMetadata[K]) => {
    onUpdatePaper({
      ...paper,
      title: key === 'examName' ? String(value) || paper.title : paper.title,
      metadata: { ...paper.metadata, [key]: value },
      updatedAt: new Date().toISOString(),
    });
  };

  const patchSections = (sections: PaperSection[]) => {
    const nextTotal = getPaperTotalMarks(sections);
    onUpdatePaper({
      ...paper,
      sections,
      metadata: isAutoFullMarks ? { ...paper.metadata, fullMarks: nextTotal } : paper.metadata,
      updatedAt: new Date().toISOString(),
    });
  };

  const addSection = () => {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const label = letters[paper.sections.length] ?? String(paper.sections.length + 1);
    patchSections([
      ...paper.sections,
      {
        id: createId('sec'),
        title: `Section ${label}`,
        subtitle: 'Answer the following questions.',
        questions: [],
      },
    ]);
  };

  const moveSection = (secId: string, dir: -1 | 1) => {
    const idx = paper.sections.findIndex((s) => s.id === secId);
    const target = idx + dir;
    if (idx === -1 || target < 0 || target >= paper.sections.length) return;
    const copy = [...paper.sections];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    patchSections(copy);
  };

  const removeSection = (secId: string) => {
    if (paper.sections.length <= 1) {
      notify('Keep at least one section in your paper.', 'info');
      return;
    }
    patchSections(paper.sections.filter((s) => s.id !== secId));
  };

  const moveQuestion = (secId: string, pqId: string, dir: -1 | 1) => {
    patchSections(
      paper.sections.map((s) => {
        if (s.id !== secId) return s;
        const idx = s.questions.findIndex((q) => q.id === pqId);
        const target = idx + dir;
        if (idx === -1 || target < 0 || target >= s.questions.length) return s;
        const qs = [...s.questions];
        [qs[idx], qs[target]] = [qs[target], qs[idx]];
        return { ...s, questions: qs };
      })
    );
  };

  const moveQuestionToSection = (fromSecId: string, pq: PaperQuestion, toSecId: string) => {
    if (fromSecId === toSecId) return;
    patchSections(
      paper.sections.map((s) => {
        if (s.id === fromSecId) return { ...s, questions: s.questions.filter((q) => q.id !== pq.id) };
        if (s.id === toSecId) return { ...s, questions: [...s.questions, pq] };
        return s;
      })
    );
  };

  const handleExportPDF = async () => {
    if (!exportContainerRef.current || isExporting) return;
    const isAnswerSheet = tab === 'answers';
    setIsExporting(true);
    setExportStatus('Preparing fonts…');
    try {
      const baseName = `${paper.metadata.subject || 'QuestionPaper'}-${paper.metadata.examName || 'Exam'}`;
      await exportA4PagesToPDF(exportContainerRef.current, {
        fileName: isAnswerSheet ? `${baseName}-Answer_Sheet` : baseName,
        onProgress: (cur, total) => setExportStatus(`Rendering page ${cur}/${total}…`),
      });
      notify(
        isAnswerSheet
          ? 'Answer Sheet PDF exported successfully with A4 pagination.'
          : 'PDF exported successfully with A4 pagination.',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'PDF export failed.', 'error');
    } finally {
      setIsExporting(false);
      setExportStatus('');
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDuplicatePaper = () => {
    const now = new Date().toISOString();
    const copy: QuestionPaper = {
      ...paper,
      id: createId('paper'),
      title: `${paper.title} (Copy)`,
      sections: paper.sections.map((s) => ({
        ...s,
        id: createId('sec'),
        questions: s.questions.map((q) => ({ ...q, id: createId('pq') })),
      })),
      createdAt: now,
      updatedAt: now,
    };
    onCreatePaper(copy);
  };

  const pickerSection = paper.sections.find((s) => s.id === pickerSectionId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <header className="page-header no-print" style={{ paddingTop: 14, paddingBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ fontSize: 18 }}>Question Paper Builder</h1>
            <p className="page-header-subtitle" style={{ fontSize: 12.5 }}>
              {totalQuestions} questions · {pageCount} A4 {pageCount === 1 ? 'page' : 'pages'}
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <select
                aria-label="Select question paper"
                className="select"
                style={{ width: 220, height: 34, padding: '4px 10px', fontSize: 13 }}
                value={paper.id}
                onChange={(e) => onSelectPaper(e.target.value)}
              >
                {papers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.metadata.examName || p.title}
                  </option>
                ))}
              </select>

              <button
                id="builder-new-paper-btn"
                type="button"
                className="btn btn-sm"
                onClick={() => onCreatePaper(createBlankPaper('New Examination Paper'))}
                title="Create new paper"
              >
                <Plus size={14} /> New
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleDuplicatePaper}
                title="Duplicate paper"
              >
                <Copy size={14} />
              </button>
              {papers.length > 1 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  title="Delete paper"
                  onClick={() => onDeletePaper(paper.id)}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
            <p
              id="builder-max-papers-warning"
              style={{
                color: '#dc2626',
                fontSize: 11,
                fontWeight: 500,
                marginTop: 4,
                lineHeight: 1.3,
              }}
            >
              Max 3 saved papers. Download older ones before creating a new one.
            </p>
          </div>
        </div>

        <div className="header-actions">
          <span
            className={`badge ${
              marksDiff === 0 ? 'badge-success' : totalQuestions === 0 ? '' : 'badge-warning'
            }`}
            style={{ padding: '5px 10px', fontSize: 12 }}
            title="Sum of assigned question marks vs configured Full Marks"
          >
            {marksDiff === 0 && totalQuestions > 0 ? (
              <CheckCircle2 size={13} />
            ) : marksDiff !== 0 && totalQuestions > 0 ? (
              <AlertTriangle size={13} />
            ) : null}
            Marks: {formatMarksValue(totalQuestionMarks)} / {formatMarksValue(effectiveFullMarks)}
          </span>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setPreviewOnly((p) => !p)}
          >
            {previewOnly ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            {previewOnly ? 'Show Editor' : 'Full A4 Preview'}
          </button>

          <button
            id="builder-print-btn"
            type="button"
            className="btn"
            onClick={handlePrint}
            title={tab === 'answers' ? 'Print Answer Sheet' : 'Print Question Paper'}
          >
            <Printer size={15} />
            Print
          </button>

          <button
            id="builder-export-pdf-btn"
            type="button"
            className="btn btn-primary"
            disabled={isExporting}
            onClick={() => void handleExportPDF()}
            title={tab === 'answers' ? 'Export Answer Sheet as PDF' : 'Export Question Paper as PDF'}
          >
            {isExporting ? (
              <>
                <Loader2 size={15} className="spinner" />
                {exportStatus || 'Exporting…'}
              </>
            ) : (
              <>
                <Download size={15} />
                Export PDF
              </>
            )}
          </button>
        </div>
      </header>

      <div className={`builder-layout ${previewOnly ? 'preview-only' : ''}`}>
        {!previewOnly && (
          <div className="builder-editor-pane no-print">
            <div className="builder-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'sections'}
                className={`builder-tab ${tab === 'sections' ? 'active' : ''}`}
                onClick={() => setTab('sections')}
              >
                <Layers size={14} /> Sections &amp; Questions
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'details'}
                className={`builder-tab ${tab === 'details' ? 'active' : ''}`}
                onClick={() => setTab('details')}
              >
                <FileText size={14} /> Exam Info
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'instructions'}
                className={`builder-tab ${tab === 'instructions' ? 'active' : ''}`}
                onClick={() => setTab('instructions')}
              >
                <ListChecks size={14} /> Instructions
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'layout'}
                className={`builder-tab ${tab === 'layout' ? 'active' : ''}`}
                onClick={() => setTab('layout')}
              >
                <Settings2 size={14} /> Layout
              </button>
              <button
                id="builder-tab-answers"
                type="button"
                role="tab"
                aria-selected={tab === 'answers'}
                className={`builder-tab ${tab === 'answers' ? 'active' : ''}`}
                onClick={() => setTab('answers')}
              >
                <KeyRound size={14} /> Answer Sheet
              </button>
            </div>

            <div className="builder-pane-content">
              {tab === 'details' && (
                <>
                  <div className="field">
                    <label className="field-label" htmlFor="pb-inst">School / Institution Name</label>
                    <input
                      id="pb-inst"
                      className="input"
                      value={paper.metadata.institutionName}
                      onChange={(e) => patchMeta('institutionName', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="pb-addr">Department / Subtitle / Address</label>
                    <input
                      id="pb-addr"
                      className="input"
                      value={paper.metadata.institutionAddress}
                      onChange={(e) => patchMeta('institutionAddress', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="pb-exam">Examination Name</label>
                    <input
                      id="pb-exam"
                      className="input"
                      value={paper.metadata.examName}
                      onChange={(e) => patchMeta('examName', e.target.value)}
                    />
                  </div>
                  <div className="form-grid-2">
                    <div className="field">
                      <label className="field-label" htmlFor="pb-class">Class</label>
                      <input
                        id="pb-class"
                        className="input"
                        value={paper.metadata.className}
                        onChange={(e) => patchMeta('className', e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="pb-subject">Subject</label>
                      <input
                        id="pb-subject"
                        className="input"
                        value={paper.metadata.subject}
                        onChange={(e) => patchMeta('subject', e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="form-grid-2">
                    <div className="field">
                      <label className="field-label" htmlFor="pb-duration">Examination Duration</label>
                      <input
                        id="pb-duration"
                        className="input"
                        placeholder="e.g. 2 Hours 30 Minutes"
                        value={paper.metadata.duration}
                        onChange={(e) => patchMeta('duration', e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="pb-date">Date (Top-Right Cell)</label>
                      <input
                        id="pb-date"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        className="input"
                        placeholder="DD/MM/YYYY (e.g. 03/10/2027)"
                        value={paper.metadata.examDate}
                        onChange={(e) => patchMeta('examDate', formatDateInputValue(e.target.value))}
                        onBlur={(e) => {
                          const normalized = normalizeDateInputOnBlur(e.target.value);
                          if (normalized !== paper.metadata.examDate) {
                            patchMeta('examDate', normalized);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== 'Backspace') return;
                          const el = e.currentTarget;
                          const start = el.selectionStart;
                          const end = el.selectionEnd;
                          if (start === null || end === null || start !== end || start <= 1) return;
                          // If cursor sits right after a slash, remove the digit before that slash cleanly
                          if (el.value[start - 1] === '/') {
                            e.preventDefault();
                            const stripped = el.value.slice(0, start - 2) + el.value.slice(start);
                            const nextVal = formatDateInputValue(stripped);
                            patchMeta('examDate', nextVal);
                            const nextPos = Math.max(0, start - 2);
                            requestAnimationFrame(() => {
                              el.setSelectionRange(nextPos, nextPos);
                            });
                          }
                        }}
                      />
                    </div>
                  </div>
                  <div className="form-grid-2">
                    <div className="field">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <label className="field-label" htmlFor="pb-marks" style={{ marginBottom: 0 }}>
                          Full Marks
                        </label>
                        <label
                          htmlFor="pb-auto-marks-toggle"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: 12,
                            fontWeight: 600,
                            color: isAutoFullMarks ? 'var(--accent)' : 'var(--ink-secondary)',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                        >
                          <input
                            id="pb-auto-marks-toggle"
                            type="checkbox"
                            checked={isAutoFullMarks}
                            onChange={(e) => {
                              const nextAuto = e.target.checked;
                              onUpdatePaper({
                                ...paper,
                                metadata: {
                                  ...paper.metadata,
                                  autoFullMarks: nextAuto,
                                  // Seed manual input with the current sum when switching off Auto
                                  fullMarks: nextAuto ? totalQuestionMarks : (totalQuestionMarks || paper.metadata.fullMarks),
                                },
                                updatedAt: new Date().toISOString(),
                              });
                            }}
                            style={{ accentColor: 'var(--accent)', cursor: 'pointer' }}
                          />
                          Auto
                        </label>
                      </div>
                      <input
                        id="pb-marks"
                        type="number"
                        step="0.5"
                        min="0"
                        className="input"
                        readOnly={isAutoFullMarks}
                        disabled={isAutoFullMarks}
                        style={
                          isAutoFullMarks
                            ? { background: 'var(--bg-subtle)', color: 'var(--ink-primary)', fontWeight: 600, cursor: 'default' }
                            : undefined
                        }
                        value={isAutoFullMarks ? formatMarksValue(totalQuestionMarks) : paper.metadata.fullMarks}
                        onChange={(e) => patchMeta('fullMarks', parseFloat(e.target.value) || 0)}
                      />
                      {isAutoFullMarks ? (
                        <span style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
                          Auto-calculated from sections
                        </span>
                      ) : totalQuestionMarks > 0 && marksDiff !== 0 ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ alignSelf: 'flex-start', padding: '2px 0', height: 'auto', fontSize: 11.5, color: 'var(--accent)', marginTop: 2 }}
                          onClick={() => patchMeta('fullMarks', totalQuestionMarks)}
                        >
                          Match section sum ({formatMarksValue(totalQuestionMarks)})
                        </button>
                      ) : null}
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="pb-code">Paper Code</label>
                      <input
                        id="pb-code"
                        className="input"
                        value={paper.metadata.paperCode}
                        onChange={(e) => patchMeta('paperCode', e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="pb-custom-right">
                      Bottom-Right Cell (No Label Prefix)
                    </label>
                    <input
                      id="pb-custom-right"
                      className="input"
                      placeholder="Custom Note / Teacher or Guardian Signature (Optional)"
                      value={paper.metadata.customRightNote ?? ''}
                      onChange={(e) => patchMeta('customRightNote', e.target.value)}
                    />
                  </div>

                  <div className="form-grid-2">
                    <div className="field">
                      <label className="field-label" htmlFor="pb-fl">Footer Left Text</label>
                      <input
                        id="pb-fl"
                        className="input"
                        value={paper.metadata.footerLeft}
                        onChange={(e) => patchMeta('footerLeft', e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="pb-fr">Footer Right Text (last page)</label>
                      <input
                        id="pb-fr"
                        className="input"
                        value={paper.metadata.footerRight}
                        onChange={(e) => patchMeta('footerRight', e.target.value)}
                      />
                    </div>
                  </div>
                </>
              )}

              {tab === 'instructions' && (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <span className="field-label">Quick Instruction Presets</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          onUpdatePaper({
                            ...paper,
                            instructions: [...INSTRUCTION_PRESETS.english],
                            updatedAt: new Date().toISOString(),
                          })
                        }
                      >
                        English
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          onUpdatePaper({
                            ...paper,
                            instructions: [...INSTRUCTION_PRESETS.bengali],
                            updatedAt: new Date().toISOString(),
                          })
                        }
                      >
                        বাংলা
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          onUpdatePaper({
                            ...paper,
                            instructions: [...INSTRUCTION_PRESETS.bilingual],
                            updatedAt: new Date().toISOString(),
                          })
                        }
                      >
                        Bilingual
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {paper.instructions.map((line, i) => (
                      <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <span style={{ fontWeight: 700, width: 20, color: 'var(--ink-muted)', fontSize: 12.5 }}>
                          {i + 1}.
                        </span>
                        <input
                          className="input"
                          value={line}
                          onChange={(e) => {
                            const next = [...paper.instructions];
                            next[i] = e.target.value;
                            onUpdatePaper({ ...paper, instructions: next, updatedAt: new Date().toISOString() });
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() =>
                            onUpdatePaper({
                              ...paper,
                              instructions: paper.instructions.filter((_, idx) => idx !== i),
                              updatedAt: new Date().toISOString(),
                            })
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() =>
                      onUpdatePaper({
                        ...paper,
                        instructions: [...paper.instructions, ''],
                        updatedAt: new Date().toISOString(),
                      })
                    }
                  >
                    <Plus size={14} /> Add Instruction
                  </button>
                </>
              )}

              {tab === 'layout' && (
                <>
                  <div className="form-grid-2">
                    <div className="field">
                      <label className="field-label">Page Margins</label>
                      <select
                        className="select"
                        value={paper.metadata.marginPreset}
                        onChange={(e) =>
                          patchMeta('marginPreset', e.target.value as ExamMetadata['marginPreset'])
                        }
                      >
                        <option value="narrow">Narrow (12mm)</option>
                        <option value="normal">Normal (16mm)</option>
                        <option value="wide">Wide (20mm)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label className="field-label">Typography Style</label>
                      <select
                        className="select"
                        value={paper.metadata.fontStyle}
                        onChange={(e) =>
                          patchMeta('fontStyle', e.target.value as ExamMetadata['fontStyle'])
                        }
                      >
                        <option value="bilingual">Balanced Bilingual (Serif)</option>
                        <option value="serif">Academic Serif</option>
                        <option value="sans">Clean Sans-Serif</option>
                      </select>
                    </div>
                  </div>

                  <div className="form-grid-2">
                    <div className="field">
                      <label className="field-label">MCQ Options Layout</label>
                      <select
                        className="select"
                        value={paper.metadata.mcqLayout}
                        onChange={(e) =>
                          patchMeta('mcqLayout', e.target.value as ExamMetadata['mcqLayout'])
                        }
                      >
                        <option value="auto">Auto (Smart Fit)</option>
                        <option value="1-col">1 Column (Vertical)</option>
                        <option value="2-col">2 Columns</option>
                        <option value="4-col">4 Columns (Compact)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label className="field-label">Question Numbering</label>
                      <select
                        className="select"
                        value={paper.metadata.numberingMode}
                        onChange={(e) =>
                          patchMeta('numberingMode', e.target.value as ExamMetadata['numberingMode'])
                        }
                      >
                        <option value="section">Restart per section</option>
                        <option value="continuous">Continuous (1, 2, 3…)</option>
                      </select>
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label">Numeral Script (Numbers &amp; Marks)</label>
                    <div className="segmented" style={{ alignSelf: 'flex-start' }}>
                      <button
                        type="button"
                        className={`segmented-btn ${paper.metadata.numeralScript === 'latin' ? 'active' : ''}`}
                        onClick={() => patchMeta('numeralScript', 'latin')}
                      >
                        1, 2, 3 (English)
                      </button>
                      <button
                        type="button"
                        className={`segmented-btn ${paper.metadata.numeralScript === 'bengali' ? 'active' : ''}`}
                        onClick={() => patchMeta('numeralScript', 'bengali')}
                      >
                        ১, ২, ৩ (বাংলা)
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 6 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={paper.metadata.showRunningHeader}
                        onChange={(e) => patchMeta('showRunningHeader', e.target.checked)}
                        style={{ accentColor: 'var(--accent)' }}
                      />
                      Show running header on pages 2+
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={paper.metadata.showPageNumbers}
                        onChange={(e) => patchMeta('showPageNumbers', e.target.checked)}
                        style={{ accentColor: 'var(--accent)' }}
                      />
                      Show page numbers (Page X of Y)
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={paper.metadata.showSectionTotals}
                        onChange={(e) => patchMeta('showSectionTotals', e.target.checked)}
                        style={{ accentColor: 'var(--accent)' }}
                      />
                      Show section total marks in headings
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={paper.metadata.showEndMarker}
                        onChange={(e) => patchMeta('showEndMarker', e.target.checked)}
                        style={{ accentColor: 'var(--accent)' }}
                      />
                      Show end-of-paper marker
                    </label>
                  </div>

                  {paper.metadata.showEndMarker && (
                    <div className="field">
                      <label className="field-label">End Marker Text</label>
                      <input
                        className="input"
                        value={paper.metadata.endMarkerText}
                        onChange={(e) => patchMeta('endMarkerText', e.target.value)}
                      />
                    </div>
                  )}
                </>
              )}

              {tab === 'answers' && (() => {
                const nonEmptySections = paper.sections.filter((s) => s.questions.length > 0);
                const answeredCount = nonEmptySections.reduce(
                  (sum, sec) =>
                    sum +
                    sec.questions.filter(
                      (q) =>
                        Boolean(q.answerNote?.trim()) ||
                        (q.type === 'mcq' && q.options.some((o) => o.isCorrect))
                    ).length,
                  0
                );
                let continuousCounter = 0;

                return (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--accent-soft)',
                        border: '1px solid var(--accent-border)',
                        fontSize: 12.5,
                        color: 'var(--ink-primary)',
                      }}
                    >
                      <span>
                        <strong>Teacher Answer Key</strong> — never printed on the student Question Paper.
                      </span>
                      <span className="badge badge-accent">
                        {answeredCount} / {totalQuestions} recorded
                      </span>
                    </div>

                    {nonEmptySections.length === 0 ? (
                      <div className="empty-state" style={{ padding: '24px 12px' }}>
                        <h3>No questions added yet</h3>
                        <p>Add questions under Sections &amp; Questions to record their answer key here.</p>
                      </div>
                    ) : (
                      nonEmptySections.map((section) => {
                        let sectionCounter = 0;
                        return (
                          <div key={section.id} className="section-card">
                            <div className="section-card-header">
                              <strong style={{ fontSize: 13.5 }}>{section.title}</strong>
                              <span className="badge">
                                {section.questions.length} {section.questions.length === 1 ? 'question' : 'questions'}
                              </span>
                            </div>
                            <div className="section-card-body">
                              {section.questions.map((pq) => {
                                continuousCounter += 1;
                                sectionCounter += 1;
                                const n =
                                  paper.metadata.numberingMode === 'continuous'
                                    ? continuousCounter
                                    : sectionCounter;
                                const displayNum =
                                  pq.customNumber || formatNumberForScript(n, paper.metadata.numeralScript);
                                const correctOpts =
                                  pq.type === 'mcq' ? pq.options.filter((o) => o.isCorrect) : [];

                                return (
                                  <div key={pq.id} className="paper-q-row">
                                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                                      <div style={{ display: 'flex', gap: 6, flex: 1, minWidth: 0 }}>
                                        <span className="paper-q-num">{displayNum}.</span>
                                        <div
                                          style={{
                                            fontSize: 12.5,
                                            color: 'var(--ink-secondary)',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            display: '-webkit-box',
                                            WebkitLineClamp: 2,
                                            WebkitBoxOrient: 'vertical',
                                            lineHeight: 1.4,
                                          }}
                                        >
                                          {pq.text}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-icon"
                                        style={{ width: 26, height: 26, flexShrink: 0 }}
                                        title="Edit question & answer key"
                                        onClick={() => setEditingPQ({ sectionId: section.id, pq })}
                                      >
                                        <Pencil size={13} />
                                      </button>
                                    </div>

                                    {correctOpts.length > 0 && (
                                      <div style={{ fontSize: 11.5, color: 'var(--success)', fontWeight: 600 }}>
                                        Marked correct:{' '}
                                        {correctOpts.map((o) => `${formatOptionBadge(o.label)} ${o.text}`).join(', ')}
                                      </div>
                                    )}

                                    <textarea
                                      className="textarea"
                                      rows={2}
                                      data-answer-input={pq.id}
                                      style={{
                                        fontSize: 12.5,
                                        lineHeight: 1.45,
                                        fontFamily: 'var(--font-sans-bn)',
                                        padding: '7px 9px',
                                      }}
                                      placeholder="Write answer / teacher note for this question…"
                                      value={pq.answerNote ?? ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        patchSections(
                                          paper.sections.map((s) =>
                                            s.id === section.id
                                              ? {
                                                  ...s,
                                                  questions: s.questions.map((item) =>
                                                    item.id === pq.id ? { ...item, answerNote: val } : item
                                                  ),
                                                }
                                              : s
                                          )
                                        );
                                      }}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })
                    )}

                    <div className="field">
                      <label className="field-label" htmlFor="pb-answer-sheet-notes">
                        General Answer Key Notes (Optional)
                      </label>
                      <textarea
                        id="pb-answer-sheet-notes"
                        className="textarea"
                        rows={3}
                        style={{ fontFamily: 'var(--font-sans-bn)', lineHeight: 1.48 }}
                        placeholder="Optional marking scheme notes, rubric, or extra instructions for evaluators…"
                        value={paper.answerSheetNotes ?? ''}
                        onChange={(e) =>
                          onUpdatePaper({
                            ...paper,
                            answerSheetNotes: e.target.value,
                            updatedAt: new Date().toISOString(),
                          })
                        }
                      />
                    </div>
                  </>
                );
              })()}

              {tab === 'sections' && (
                <>
                  {paper.sections.map((section, sIdx) => {
                    const secMarks = getMarksTotal(section.questions);
                    return (
                      <div key={section.id} className="section-card">
                        <div className="section-card-header">
                          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
                            <input
                              className="input"
                              style={{ fontWeight: 700, padding: '5px 8px', fontSize: 13.5 }}
                              value={section.title}
                              placeholder="Section heading"
                              onChange={(e) =>
                                patchSections(
                                  paper.sections.map((s) =>
                                    s.id === section.id ? { ...s, title: e.target.value } : s
                                  )
                                )
                              }
                            />
                            <input
                              className="input"
                              style={{ padding: '4px 8px', fontSize: 12 }}
                              value={section.subtitle}
                              placeholder="Section subtitle / instruction (optional)"
                              onChange={(e) =>
                                patchSections(
                                  paper.sections.map((s) =>
                                    s.id === section.id ? { ...s, subtitle: e.target.value } : s
                                  )
                                )
                              }
                            />
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 5 }}>
                            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                              {section.questions.length === 0 && (
                                <span className="badge" title="Empty sections are automatically hidden from the Live A4 Preview and Exported PDF">
                                  Hidden
                                </span>
                              )}
                              <span className="badge badge-accent">{secMarks} m</span>
                            </div>
                            <div style={{ display: 'flex', gap: 2 }}>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                disabled={sIdx === 0}
                                onClick={() => moveSection(section.id, -1)}
                                title="Move section up"
                              >
                                <ArrowUp size={13} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                disabled={sIdx === paper.sections.length - 1}
                                onClick={() => moveSection(section.id, 1)}
                                title="Move section down"
                              >
                                <ArrowDown size={13} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-icon"
                                onClick={() => removeSection(section.id)}
                                title="Delete section"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="section-card-body">
                          {section.questions.length === 0 ? (
                            <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', padding: '6px 2px', textAlign: 'center' }}>
                              No questions in this section yet.
                            </div>
                          ) : (
                            section.questions.map((pq, qIdx) => (
                              <div key={pq.id} className="paper-q-row">
                                <div className="paper-q-row-top">
                                  <div style={{ display: 'flex', gap: 6, flex: 1, minWidth: 0 }}>
                                    <span className="paper-q-num">{qIdx + 1}.</span>
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                      <QuestionStem text={pq.text} variant="card" />
                                      {pq.options.length > 0 && (
                                        <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                                          {pq.options.map((o) => `${formatOptionBadge(o.label)} ${o.text}`).join('  ·  ')}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                  <span className="badge" style={{ flexShrink: 0 }}>
                                    {pq.marks}m
                                  </span>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                                    <span className="badge">{QUESTION_TYPE_LABELS[pq.type].short}</span>
                                    {paper.sections.length > 1 && (
                                      <select
                                        aria-label="Move to section"
                                        className="select"
                                        style={{ width: 'auto', height: 24, padding: '1px 6px', fontSize: 11.5 }}
                                        value={section.id}
                                        onChange={(e) => moveQuestionToSection(section.id, pq, e.target.value)}
                                      >
                                        {paper.sections.map((target) => (
                                          <option key={target.id} value={target.id}>
                                            → {target.title}
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                  </div>
                                  <div style={{ display: 'flex', gap: 2 }}>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon"
                                      style={{ width: 26, height: 26 }}
                                      disabled={qIdx === 0}
                                      onClick={() => moveQuestion(section.id, pq.id, -1)}
                                    >
                                      <ArrowUp size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon"
                                      style={{ width: 26, height: 26 }}
                                      disabled={qIdx === section.questions.length - 1}
                                      onClick={() => moveQuestion(section.id, pq.id, 1)}
                                    >
                                      <ArrowDown size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon"
                                      style={{ width: 26, height: 26 }}
                                      onClick={() => setEditingPQ({ sectionId: section.id, pq })}
                                    >
                                      <Pencil size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon"
                                      style={{ width: 26, height: 26 }}
                                      onClick={() =>
                                        patchSections(
                                          paper.sections.map((s) =>
                                            s.id === section.id
                                              ? { ...s, questions: s.questions.filter((q) => q.id !== pq.id) }
                                              : s
                                          )
                                        )
                                      }
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))
                          )}

                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 2 }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() => setPickerSectionId(section.id)}
                            >
                              <Database size={13} /> From Question Bank ({questionBank.length})
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setManualSectionId(section.id)}
                            >
                              <Plus size={13} /> Add Manual Question
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <button
                    id="add-section-btn"
                    type="button"
                    className="btn"
                    onClick={addSection}
                  >
                    <Plus size={15} /> Add Section
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Right Pane — Live A4 Paginated Preview */}
        <div className="builder-preview-pane">
          <div className="preview-toolbar no-print">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
              <Eye size={15} />
              {tab === 'answers' ? 'Live A4 Answer Sheet' : 'Live A4 Preview'} · {pageCount}{' '}
              {pageCount === 1 ? 'Page' : 'Pages'} (210 × 297 mm)
            </div>
            <div className="segmented">
              {[0.58, 0.76, 0.92, 1].map((z) => (
                <button
                  key={z}
                  type="button"
                  className={`segmented-btn ${Math.abs(zoom - z) < 0.02 ? 'active' : ''}`}
                  onClick={() => setZoom(z)}
                >
                  {Math.round(z * 100)}%
                </button>
              ))}
            </div>
          </div>

          <div className="preview-scroll">
            <A4PaperPreview
              paper={paper}
              mode={tab === 'answers' ? 'answer_sheet' : 'question_paper'}
              zoom={zoom}
              exportContainerRef={exportContainerRef}
              onPageCountChange={setPageCount}
            />
          </div>
        </div>
      </div>

      {pickerSection && (
        <BankPickerModal
          questions={questionBank}
          sectionTitle={pickerSection.title}
          onImport={(selected) => {
            const added = selected.map(toPaperQuestion);
            patchSections(
              paper.sections.map((s) =>
                s.id === pickerSection.id ? { ...s, questions: [...s.questions, ...added] } : s
              )
            );
            setPickerSectionId(null);
            notify(`Added ${added.length} question${added.length === 1 ? '' : 's'} to ${pickerSection.title}.`, 'success');
          }}
          onClose={() => setPickerSectionId(null)}
        />
      )}

      {manualSectionId && (
        <QuestionEditorModal
          title="Add Question Directly to Paper"
          onSave={(q) => {
            const pq = toPaperQuestion(q);
            patchSections(
              paper.sections.map((s) =>
                s.id === manualSectionId ? { ...s, questions: [...s.questions, pq] } : s
              )
            );
            setManualSectionId(null);
            notify('Added manual question to paper.', 'success');
          }}
          onClose={() => setManualSectionId(null)}
        />
      )}

      {editingPQ && (
        <QuestionEditorModal
          title="Edit Paper Question"
          initial={{
            id: editingPQ.pq.id,
            type: editingPQ.pq.type,
            language: editingPQ.pq.language,
            text: editingPQ.pq.text,
            options: editingPQ.pq.options,
            subQuestions: editingPQ.pq.subQuestions,
            matchPairs: editingPQ.pq.matchPairs,
            marks: editingPQ.pq.marks,
            answerNote: editingPQ.pq.answerNote,
            tags: [],
          }}
          onSave={(q) => {
            const updatedPQ: PaperQuestion = {
              ...editingPQ.pq,
              type: q.type,
              language: q.language,
              text: q.text,
              options: q.options,
              subQuestions: q.subQuestions,
              matchPairs: q.matchPairs,
              marks: q.marks,
              answerNote: q.answerNote,
            };
            patchSections(
              paper.sections.map((s) =>
                s.id === editingPQ.sectionId
                  ? { ...s, questions: s.questions.map((item) => (item.id === updatedPQ.id ? updatedPQ : item)) }
                  : s
              )
            );
            setEditingPQ(null);
            notify('Updated question in paper.', 'info');
          }}
          onClose={() => setEditingPQ(null)}
        />
      )}
    </div>
  );
}
