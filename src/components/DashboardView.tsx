import {
  ArrowRight,
  Database,
  FileText,
  Languages,
  Plus,
  ScanText,
  Upload,
} from 'lucide-react';
import type { AppRoute, OCRDocument, Question, QuestionPaper } from '../types';
import { QUESTION_TYPE_LABELS } from '../types';
import { SAMPLE_DOCUMENTS } from '../utils/sampleData';
import type { SampleDocumentAsset } from '../utils/sampleData';
import { MAX_OCR_HISTORY } from '../utils/storage';
import { formatMarksValue, formatRelativeDate, getPaperTotalMarks } from '../utils/textHelpers';

interface DashboardViewProps {
  questions: Question[];
  papers: QuestionPaper[];
  ocrDocs: OCRDocument[];
  onNavigate: (route: AppRoute) => void;
  onLoadSample: (sample: SampleDocumentAsset) => void;
  onOpenPaper: (paperId: string) => void;
  onOpenOCRDocument: (doc: OCRDocument) => void;
  onCreatePaper: () => void;
}

export function DashboardView({
  questions,
  papers,
  ocrDocs,
  onNavigate,
  onLoadSample,
  onOpenPaper,
  onOpenOCRDocument,
  onCreatePaper,
}: DashboardViewProps) {
  const mcqCount = questions.filter((q) => q.type === 'mcq').length;
  const bnMixedCount = questions.filter((q) => q.language === 'bn' || q.language === 'mixed').length;

  const typeCounts = Object.entries(QUESTION_TYPE_LABELS).map(([type, meta]) => ({
    type,
    label: meta.short,
    count: questions.filter((q) => q.type === type).length,
  }));

  return (
    <>
      <header className="page-header">
        <div>
          <h1>Welcome to QuestionCraft AI</h1>
          <p className="page-header-subtitle">
            Turn textbook pages and printed sheets into structured Bengali &amp; English examination papers.
          </p>
        </div>
        <div className="header-actions">
          <button
            id="dash-new-paper-btn"
            type="button"
            className="btn"
            onClick={onCreatePaper}
          >
            <Plus size={15} />
            New Paper
          </button>
          <button
            id="dash-start-ocr-btn"
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigate('ocr')}
          >
            <Upload size={15} />
            Upload Image for OCR
          </button>
        </div>
      </header>

      <div className="page-body">
        <div className="stats-row">
          <div className="stat-card">
            <span className="stat-label">OCR Documents</span>
            <span className="stat-value">{ocrDocs.length}</span>
            <span className="stat-meta">Processed locally</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Question Bank</span>
            <span className="stat-value">{questions.length}</span>
            <span className="stat-meta">{mcqCount} MCQ · {questions.length - mcqCount} other</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Bengali &amp; Mixed</span>
            <span className="stat-value">{bnMixedCount}</span>
            <span className="stat-meta">Bilingual ready</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Question Papers</span>
            <span className="stat-value">{papers.length}</span>
            <span className="stat-meta">A4 PDF &amp; print ready</span>
          </div>
        </div>

        <div className="workflow-steps">
          <button
            type="button"
            className="workflow-card"
            onClick={() => onNavigate('ocr')}
          >
            <span className="workflow-num">1</span>
            <h3>Extract &amp; Compare OCR</h3>
            <p>
              Upload English, Bengali, or mixed document images. Compare Original, Enhanced, and Adaptive Threshold OCR results side-by-side.
            </p>
            <span className="workflow-link">
              Open OCR Studio <ArrowRight size={14} />
            </span>
          </button>

          <button
            type="button"
            className="workflow-card"
            onClick={() => onNavigate('bank')}
          >
            <span className="workflow-num">2</span>
            <h3>Curate Question Bank</h3>
            <p>
              Automatically detect MCQs with separated options, fill in the blanks, true/false, match tables, short, long, and multi-part questions.
            </p>
            <span className="workflow-link">
              Manage Questions <ArrowRight size={14} />
            </span>
          </button>

          <button
            type="button"
            className="workflow-card"
            onClick={() => onNavigate('builder')}
          >
            <span className="workflow-num">3</span>
            <h3>Build &amp; Export A4 Paper</h3>
            <p>
              Arrange sections, instructions, institution letterhead, and marks with live A4 pagination, direct printing, and Bengali-safe PDF export.
            </p>
            <span className="workflow-link">
              Open Paper Builder <ArrowRight size={14} />
            </span>
          </button>
        </div>

        <div className="dashboard-grid">
          <section className="surface">
            <div className="surface-header">
              <div className="surface-title">
                <Languages size={16} />
                Try a Real Sample Sheet (Runs Live OCR)
              </div>
              <span className="badge badge-accent">Tesseract LSTM</span>
            </div>
            <div className="surface-padded">
              <p style={{ fontSize: 13, color: 'var(--ink-secondary)', marginBottom: 14 }}>
                No image handy? Load one of these real printed exam sheet PNGs into OCR Studio to test live extraction, 3-way preprocessing comparison, and automatic question detection.
              </p>
              <div className="sample-cards">
                {SAMPLE_DOCUMENTS.map((sample) => (
                  <div key={sample.id} className="sample-card">
                    <img
                      src={sample.imageUrl}
                      alt={sample.title}
                      className="sample-thumb"
                    />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{sample.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
                        {sample.subtitle}
                      </div>
                    </div>
                    <button
                      id={`load-${sample.id}`}
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onLoadSample(sample)}
                    >
                      <ScanText size={14} />
                      Load &amp; Run OCR
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <section className="surface">
              <div className="surface-header">
                <div className="surface-title">
                  <FileText size={16} />
                  Recent Question Papers
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onNavigate('builder')}
                >
                  Open Builder
                </button>
              </div>
              <div className="recent-list">
                {papers.slice(0, 4).map((p) => {
                  const totalQ = p.sections.reduce((acc, s) => acc + s.questions.length, 0);
                  const totalMarks = getPaperTotalMarks(p.sections);
                  const effectiveFullMarks = p.metadata.autoFullMarks !== false ? totalMarks : p.metadata.fullMarks;
                  return (
                    <div key={p.id} className="recent-item">
                      <div>
                        <div className="recent-item-title">{p.metadata.examName || p.title}</div>
                        <div className="recent-item-meta">
                          {p.metadata.subject || 'Untitled subject'} · {totalQ} questions · {formatMarksValue(totalMarks)}/{formatMarksValue(effectiveFullMarks)} marks
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onOpenPaper(p.id)}
                      >
                        Edit
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="surface">
              <div className="surface-header">
                <div className="surface-title">
                  <Database size={16} />
                  Bank Breakdown by Format
                </div>
              </div>
              <div className="surface-padded" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {typeCounts.map((item) => (
                  <span
                    key={item.type}
                    className={`badge ${item.count > 0 ? 'badge-accent' : ''}`}
                    style={{ padding: '4px 10px', fontSize: 12 }}
                  >
                    {item.label}: <strong>{item.count}</strong>
                  </span>
                ))}
              </div>
            </section>

            {ocrDocs.length > 0 && (
              <section className="surface">
                <div className="surface-header">
                  <div className="surface-title">
                    <ScanText size={16} />
                    Recent OCR Extractions
                  </div>
                </div>
                <div className="recent-list">
                  {ocrDocs.slice(0, MAX_OCR_HISTORY).map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      className="recent-item recent-item-clickable"
                      onClick={() => onOpenOCRDocument(doc)}
                      title={`Restore "${doc.fileName}" in OCR Studio`}
                    >
                      <div className="recent-item-left">
                        {doc.previewImageDataUrl && (
                          <img
                            src={doc.previewImageDataUrl}
                            alt=""
                            className="recent-thumb"
                          />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div className="recent-item-title">{doc.fileName}</div>
                          <div className="recent-item-meta">
                            {doc.language} · Best: {doc.selectedVariant} · {doc.detectedCount} detected · {formatRelativeDate(doc.createdAt)}
                          </div>
                        </div>
                      </div>
                      <div className="recent-item-right">
                        <span className="badge badge-success">
                          {doc.variants[doc.selectedVariant]?.confidence ?? 0}% conf.
                        </span>
                        <span className="recent-open-link">
                          Open <ArrowRight size={12} />
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
