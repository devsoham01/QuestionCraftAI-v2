import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Info, AlertCircle } from 'lucide-react';
import type { AppRoute, OCRDocument, Question, QuestionPaper } from './types';
import {
  MAX_OCR_HISTORY,
  MAX_SAVED_PAPERS,
  createBlankPaper,
  loadActivePaperId,
  loadOCRDocuments,
  loadPapers,
  loadQuestions,
  saveActivePaperId,
  saveOCRDocuments,
  savePapers,
  saveQuestions,
} from './utils/storage';
import type { SampleDocumentAsset } from './utils/sampleData';
import { createId } from './utils/textHelpers';
import { DashboardView } from './components/DashboardView';
import { OCRStudioView } from './components/OCRStudioView';
import { PaperBuilderView } from './components/PaperBuilderView';
import { QuestionBankView } from './components/QuestionBankView';
import { Sidebar } from './components/Sidebar';

interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}

export function App() {
  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [questions, setQuestions] = useState<Question[]>(() => loadQuestions());
  const [ocrDocs, setOcrDocs] = useState<OCRDocument[]>(() => loadOCRDocuments());
  const [papers, setPapers] = useState<QuestionPaper[]>(() => loadPapers());
  const [activePaperId, setActivePaperId] = useState<string>(() => {
    const saved = loadActivePaperId();
    if (saved) return saved;
    return '';
  });

  // Keep activePaperId synchronized with an actual paper in `papers`
  const resolvedActivePaperId =
    papers.some((p) => p.id === activePaperId) ? activePaperId : papers[0]?.id ?? '';

  const [pendingSample, setPendingSample] = useState<SampleDocumentAsset | null>(null);
  const [pendingOCRDoc, setPendingOCRDoc] = useState<OCRDocument | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Persist to localStorage automatically
  useEffect(() => saveQuestions(questions), [questions]);
  useEffect(() => saveOCRDocuments(ocrDocs), [ocrDocs]);
  useEffect(() => savePapers(papers), [papers]);
  useEffect(() => {
    if (resolvedActivePaperId) saveActivePaperId(resolvedActivePaperId);
  }, [resolvedActivePaperId]);

  const notify = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = createId('toast');
    setToasts((prev) => [...prev.slice(-1), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  const handleSaveOCRDocument = useCallback((doc: OCRDocument) => {
    setOcrDocs((prev) => {
      const rest = prev.filter((d) => d.id !== doc.id);
      return [doc, ...rest].slice(0, MAX_OCR_HISTORY);
    });
  }, []);

  const handleUpdateOCRDocument = useCallback((docId: string, patch: Partial<OCRDocument>) => {
    setOcrDocs((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, ...patch } : d))
    );
  }, []);

  const handleAddQuestionsToBank = useCallback(
    (incoming: Question[]) => {
      setQuestions((prev) => [...incoming, ...prev]);
      notify(`Saved ${incoming.length} question${incoming.length === 1 ? '' : 's'} to Question Bank.`, 'success');
      setRoute('bank');
    },
    [notify]
  );

  const handleAddQuestionsToActivePaper = useCallback(
    (incoming: Question[], navigateToBuilder = true, targetSectionId?: string, savedToBank = false) => {
      if (incoming.length === 0) return;
      setPapers((prev) =>
        prev.map((paper) => {
          if (paper.id !== resolvedActivePaperId) return paper;
          const sections = paper.sections.map((s) => ({ ...s, questions: [...s.questions] }));
          if (sections.length === 0) {
            sections.push({
              id: createId('sec'),
              title: 'Section A',
              subtitle: 'Answer the following questions.',
              questions: [],
            });
          }

          const explicitIdx =
            targetSectionId && targetSectionId !== 'auto'
              ? sections.findIndex((s) => s.id === targetSectionId)
              : -1;

          // Smart section placement when auto-sorting: MCQs go into first MCQ-titled section
          const mcqIdx = sections.findIndex((s) => /mcq|multiple|choice|বহুনির্বাচনী/i.test(`${s.title} ${s.subtitle}`));
          const nonMcqIdx = sections.findIndex((s) => !/mcq|multiple|choice|বহুনির্বাচনী/i.test(`${s.title} ${s.subtitle}`));
          const longIdx = sections.findIndex((s) => /long|broad|essay|রচনামূলক/i.test(`${s.title} ${s.subtitle}`));

          for (const q of incoming) {
            let targetIdx = 0;
            if (explicitIdx >= 0) {
              targetIdx = explicitIdx;
            } else if (q.type === 'mcq') {
              targetIdx = mcqIdx >= 0 ? mcqIdx : 0;
            } else if (q.type === 'long' && longIdx >= 0) {
              targetIdx = longIdx;
            } else if (nonMcqIdx >= 0) {
              targetIdx = nonMcqIdx;
            } else if (sections.length > 1) {
              targetIdx = 1;
            }
            const sec = sections[targetIdx];
            sec.questions.push({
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
            });
          }

          return {
            ...paper,
            sections,
            updatedAt: new Date().toISOString(),
          };
        })
      );

      const activePaperSnapshot = papers.find((p) => p.id === resolvedActivePaperId) ?? papers[0];
      const explicitSection =
        targetSectionId && targetSectionId !== 'auto'
          ? activePaperSnapshot?.sections.find((s) => s.id === targetSectionId)
          : undefined;
      const plural = incoming.length === 1 ? '' : 's';
      const prefix = savedToBank ? 'Saved to Bank & added' : 'Added';
      const dest = explicitSection?.title || 'active paper';
      notify(`${prefix} ${incoming.length} question${plural} to ${dest}.`, 'success');
      if (navigateToBuilder) setRoute('builder');
    },
    [papers, resolvedActivePaperId, notify]
  );

  const handleCreatePaper = useCallback(
    (newPaper?: QuestionPaper) => {
      const created = newPaper ?? createBlankPaper('New Examination Paper');
      const droppedOldest = papers.length >= MAX_SAVED_PAPERS;
      setPapers((prev) => [created, ...prev].slice(0, MAX_SAVED_PAPERS));
      setActivePaperId(created.id);
      setRoute('builder');
      if (droppedOldest) {
        notify(`Created paper. Oldest paper removed to keep max ${MAX_SAVED_PAPERS} saved papers.`, 'info');
      }
    },
    [papers.length, notify]
  );

  const handleDeletePaper = useCallback(
    (id: string) => {
      setPapers((prev) => {
        if (prev.length <= 1) return prev;
        const remaining = prev.filter((p) => p.id !== id);
        if (resolvedActivePaperId === id) setActivePaperId(remaining[0].id);
        return remaining;
      });
      notify('Deleted question paper.', 'info');
    },
    [resolvedActivePaperId, notify]
  );

  const handleUpdatePaper = useCallback((updated: QuestionPaper) => {
    setPapers((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }, []);

  const activePaper = papers.find((p) => p.id === resolvedActivePaperId) ?? papers[0];
  const activePaperSections = activePaper?.sections.map((s) => ({ id: s.id, title: s.title })) ?? [];

  return (
    <div className="app-shell">
      <Sidebar
        activeRoute={route}
        onNavigate={setRoute}
        questionCount={questions.length}
        paperCount={papers.length}
        mobileOpen={mobileMenuOpen}
        onToggleMobile={setMobileMenuOpen}
      />

      <main className="main-area">
        {route === 'dashboard' && (
          <DashboardView
            questions={questions}
            papers={papers}
            ocrDocs={ocrDocs}
            onNavigate={setRoute}
            onLoadSample={(sample) => {
              setPendingSample(sample);
              setRoute('ocr');
            }}
            onOpenPaper={(id) => {
              setActivePaperId(id);
              setRoute('builder');
            }}
            onOpenOCRDocument={(doc) => {
              setPendingOCRDoc(doc);
              setRoute('ocr');
            }}
            onCreatePaper={() => handleCreatePaper()}
          />
        )}

        {route === 'ocr' && (
          <OCRStudioView
            pendingSample={pendingSample}
            onConsumePendingSample={() => setPendingSample(null)}
            pendingOCRDoc={pendingOCRDoc}
            onConsumePendingOCRDoc={() => setPendingOCRDoc(null)}
            onSaveOCRDocument={handleSaveOCRDocument}
            onUpdateOCRDocument={handleUpdateOCRDocument}
            onAddQuestionsToBank={handleAddQuestionsToBank}
            onSendQuestionsToPaper={(qs, targetSectionId) => {
              setQuestions((prev) => [...qs, ...prev]);
              handleAddQuestionsToActivePaper(qs, true, targetSectionId, true);
            }}
            activePaperSections={activePaperSections}
            activePaperTitle={activePaper?.metadata.examName || activePaper?.title || 'Active Paper'}
            notify={notify}
          />
        )}

        {route === 'bank' && (
          <QuestionBankView
            questions={questions}
            onChangeQuestions={setQuestions}
            onAddToActivePaper={(qs) => handleAddQuestionsToActivePaper(qs, true)}
            onGoToOCR={() => setRoute('ocr')}
            notify={notify}
          />
        )}

        {route === 'builder' && (
          <PaperBuilderView
            papers={papers}
            activePaperId={resolvedActivePaperId}
            questionBank={questions}
            onSelectPaper={setActivePaperId}
            onUpdatePaper={handleUpdatePaper}
            onCreatePaper={(p) => handleCreatePaper(p)}
            onDeletePaper={handleDeletePaper}
            notify={notify}
          />
        )}
      </main>

      <div className="toast-container no-print" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.tone === 'success' ? (
              <CheckCircle2 size={16} />
            ) : t.tone === 'error' ? (
              <AlertCircle size={16} />
            ) : (
              <Info size={16} />
            )}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
