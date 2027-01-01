import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Database,
  FileText,
  ImagePlus,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BorderTrimInfo,
  ColumnDetection,
  OCRDocument,
  OCRLanguage,
  OCRLayoutMode,
  OCRVariantKey,
  OCRVariantResult,
  PreprocessSettings,
  Question,
  QuestionType,
} from '../types';
import { QUESTION_TYPES, QUESTION_TYPE_LABELS } from '../types';
import {
  DEFAULT_PREPROCESS_SETTINGS,
  detectColumnsFromBinary,
  generateOCRVariants,
} from '../utils/imagePreprocess';
import { runOCRVariant } from '../utils/ocrEngine';
import { parseQuestionsFromText } from '../utils/questionParser';
import type { SampleDocumentAsset } from '../utils/sampleData';
import { createPreviewThumbnail } from '../utils/storage';
import {
  computeWordDiff,
  countLines,
  countWords,
  createId,
  formatOptionBadge,
  sanitizeOCRText,
} from '../utils/textHelpers';
import { QuestionEditorModal } from './QuestionEditorModal';
import { QuestionStem } from './QuestionStem';

interface OCRStudioViewProps {
  pendingSample: SampleDocumentAsset | null;
  onConsumePendingSample: () => void;
  pendingOCRDoc: OCRDocument | null;
  onConsumePendingOCRDoc: () => void;
  onSaveOCRDocument: (doc: OCRDocument) => void;
  onUpdateOCRDocument: (docId: string, patch: Partial<OCRDocument>) => void;
  onAddQuestionsToBank: (questions: Question[]) => void;
  onSendQuestionsToPaper: (questions: Question[], targetSectionId?: string) => void;
  activePaperSections: Array<{ id: string; title: string }>;
  activePaperTitle?: string;
  notify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const MATH_SYMBOLS = ['±', '×', '÷', '=', '≠', '≤', '≥', '√', 'π', '°', '²', '³', 'α', 'β', 'θ', '∑', '→', '—'];
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

const VARIANT_META: Record<OCRVariantKey, { label: string; description: string }> = {
  original: { label: 'Original OCR', description: 'Border-trimmed & high-DPI upscaled image' },
  enhanced: { label: 'Enhanced OCR', description: 'Background-normalized, pencil-suppressed & sharpened' },
  threshold: { label: 'Threshold OCR', description: 'Adaptive binarized & speck-denoised text' },
};

function makeEmptyVariant(key: OCRVariantKey): OCRVariantResult {
  return {
    key,
    label: VARIANT_META[key].label,
    description: VARIANT_META[key].description,
    imageDataUrl: '',
    text: '',
    confidence: 0,
    wordCount: 0,
    lineCount: 0,
    status: 'idle',
    progress: 0,
  };
}

export function OCRStudioView({
  pendingSample,
  onConsumePendingSample,
  pendingOCRDoc,
  onConsumePendingOCRDoc,
  onSaveOCRDocument,
  onUpdateOCRDocument,
  onAddQuestionsToBank,
  onSendQuestionsToPaper,
  activePaperSections,
  activePaperTitle,
  notify,
}: OCRStudioViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const autoRunRef = useRef(false);
  const docSavedRef = useRef(false);
  const previewThumbRef = useRef<string>('');
  const binaryMaskRef = useRef<{ mask: Uint8Array; width: number; height: number } | null>(null);

  const [sourceDataUrl, setSourceDataUrl] = useState<string>('');
  const [hasRestoredSession, setHasRestoredSession] = useState(false);
  const [fileName, setFileName] = useState<string>('');
  const [language, setLanguage] = useState<OCRLanguage>('ben+eng');
  const [layoutMode, setLayoutMode] = useState<OCRLayoutMode>('auto');
  const [settings, setSettings] = useState<PreprocessSettings>(DEFAULT_PREPROCESS_SETTINGS);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showPreprocess, setShowPreprocess] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isPreparingImages, setIsPreparingImages] = useState(false);
  const [isRunningOCR, setIsRunningOCR] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrStatusLabel, setOcrStatusLabel] = useState('');
  const [showDiff, setShowDiff] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<{ src: string; title: string } | null>(null);

  const [columnDetection, setColumnDetection] = useState<ColumnDetection | null>(null);
  const [trimInfo, setTrimInfo] = useState<BorderTrimInfo | null>(null);
  const [upscaleInfo, setUpscaleInfo] = useState<{ factor: number; width: number; height: number } | null>(null);

  const [variants, setVariants] = useState<Record<OCRVariantKey, OCRVariantResult>>({
    original: makeEmptyVariant('original'),
    enhanced: makeEmptyVariant('enhanced'),
    threshold: makeEmptyVariant('threshold'),
  });

  const [selectedVariant, setSelectedVariant] = useState<OCRVariantKey>('enhanced');
  const [editedText, setEditedText] = useState('');
  const [activeDocId, setActiveDocId] = useState<string>('');

  // Question Detection Review State
  const [detectedQuestions, setDetectedQuestions] = useState<Question[] | null>(null);
  const [selectedDetectedIds, setSelectedDetectedIds] = useState<string[]>([]);
  const [unassignedLines, setUnassignedLines] = useState<string[]>([]);
  const [editingDetected, setEditingDetected] = useState<Question | null>(null);
  const [targetSectionId, setTargetSectionId] = useState<string>('auto');

  const applyPreprocess = useCallback(
    async (rawUrl: string, nextSettings: PreprocessSettings, mode: OCRLayoutMode) => {
      setIsPreparingImages(true);
      try {
        const res = await generateOCRVariants(rawUrl, nextSettings, mode);
        binaryMaskRef.current = { mask: res.binaryMask, width: res.width, height: res.height };
        setColumnDetection(res.columnDetection);
        setTrimInfo(res.trimInfo);
        setUpscaleInfo({ factor: res.upscaleFactor, width: res.width, height: res.height });
        setVariants((prev) => ({
          original: { ...prev.original, imageDataUrl: res.original },
          enhanced: { ...prev.enhanced, imageDataUrl: res.enhanced },
          threshold: { ...prev.threshold, imageDataUrl: res.threshold },
        }));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to process image.', 'error');
      } finally {
        setIsPreparingImages(false);
      }
    },
    [notify]
  );

  // Instantaneous column split recalculation when switching Auto / Single Column / 2-Column
  const handleLayoutModeChange = (nextMode: OCRLayoutMode) => {
    setLayoutMode(nextMode);
    if (binaryMaskRef.current) {
      const { mask, width, height } = binaryMaskRef.current;
      setColumnDetection(detectColumnsFromBinary(mask, width, height, nextMode));
    }
  };

  const loadImageFile = useCallback(
    async (dataUrl: string, name: string, suggestedLang?: OCRLanguage, runImmediately = true) => {
      setHasRestoredSession(false);
      docSavedRef.current = false;
      previewThumbRef.current = '';
      setSourceDataUrl(dataUrl);
      setFileName(name);
      if (suggestedLang) setLanguage(suggestedLang);
      setDetectedQuestions(null);
      setSelectedDetectedIds([]);
      setUnassignedLines([]);
      setEditedText('');
      setActiveDocId(createId('doc'));
      setColumnDetection(null);
      setTrimInfo(null);
      setUpscaleInfo(null);
      setOcrProgress(0);
      setOcrStatusLabel('Preparing image…');
      binaryMaskRef.current = null;
      setVariants({
        original: makeEmptyVariant('original'),
        enhanced: makeEmptyVariant('enhanced'),
        threshold: makeEmptyVariant('threshold'),
      });
      void createPreviewThumbnail(dataUrl).then((thumb) => {
        if (thumb) previewThumbRef.current = thumb;
      });
      await applyPreprocess(dataUrl, settings, layoutMode);
      if (runImmediately) {
        autoRunRef.current = true;
      }
    },
    [applyPreprocess, settings, layoutMode]
  );

  const handleFileSelected = useCallback(
    (file: File | null | undefined) => {
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        notify('Please upload a valid image file (PNG, JPG, WEBP).', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          void loadImageFile(reader.result, file.name);
        }
      };
      reader.readAsDataURL(file);
    },
    [loadImageFile, notify]
  );

  const handleLoadSample = useCallback(
    async (sample: SampleDocumentAsset, runNow = true) => {
      try {
        const res = await fetch(sample.imageUrl);
        if (!res.ok) throw new Error('Sample image could not be loaded.');
        const blob = await res.blob();
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            void loadImageFile(reader.result, sample.fileName, sample.language, runNow);
          }
        };
        reader.readAsDataURL(blob);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to load sample image.', 'error');
      }
    },
    [loadImageFile, notify]
  );

  // Consume sample triggered from Dashboard
  useEffect(() => {
    if (pendingSample) {
      const sample = pendingSample;
      onConsumePendingSample();
      void handleLoadSample(sample, true);
    }
  }, [pendingSample, onConsumePendingSample, handleLoadSample]);

  // Restore full OCR scan session triggered from Recent OCR Extractions on Overview
  useEffect(() => {
    if (!pendingOCRDoc) return;
    const doc = pendingOCRDoc;
    onConsumePendingOCRDoc();

    const thumb = doc.previewImageDataUrl || '';
    const bestKey = doc.selectedVariant || 'enhanced';
    const restoredText = doc.editedText || doc.variants[bestKey]?.text || '';
    const bestConf = doc.variants[bestKey]?.confidence ?? 0;

    setHasRestoredSession(true);
    docSavedRef.current = true;
    previewThumbRef.current = thumb;
    binaryMaskRef.current = null;
    autoRunRef.current = false;

    setActiveDocId(doc.id);
    setFileName(doc.fileName);
    setLanguage(doc.language);
    if (doc.layoutMode) setLayoutMode(doc.layoutMode);
    setSourceDataUrl(thumb);
    setSelectedVariant(bestKey);
    setEditedText(restoredText);
    setColumnDetection(null);
    setTrimInfo(null);
    setUpscaleInfo(null);
    setOcrProgress(100);
    setOcrStatusLabel(bestConf > 0 ? `Ready · ${bestConf}% confidence` : 'Restored session');

    const buildRestoredVariant = (key: OCRVariantKey): OCRVariantResult => {
      const saved = doc.variants[key];
      const text = saved?.text ?? '';
      return {
        ...makeEmptyVariant(key),
        imageDataUrl: thumb,
        text,
        confidence: saved?.confidence ?? 0,
        wordCount: saved?.wordCount ?? (text ? countWords(text) : 0),
        lineCount: text ? countLines(text) : 0,
        durationMs: saved?.durationMs,
        status: text ? 'done' : 'idle',
        progress: text ? 100 : 0,
        statusMessage: text ? 'Restored' : undefined,
      };
    };

    setVariants({
      original: buildRestoredVariant('original'),
      enhanced: buildRestoredVariant('enhanced'),
      threshold: buildRestoredVariant('threshold'),
    });

    if (doc.detectedQuestions && doc.detectedQuestions.length > 0) {
      setDetectedQuestions(doc.detectedQuestions);
      setSelectedDetectedIds(doc.detectedQuestions.map((q) => q.id));
      setUnassignedLines(doc.unassignedLines ?? []);
    } else if (Array.isArray(doc.detectedQuestions)) {
      setDetectedQuestions([]);
      setSelectedDetectedIds([]);
      setUnassignedLines(doc.unassignedLines ?? []);
    } else {
      setDetectedQuestions(null);
      setSelectedDetectedIds([]);
      setUnassignedLines([]);
    }

    notify(`Restored "${doc.fileName}" from Recent OCR Extractions.`, 'info');
  }, [pendingOCRDoc, onConsumePendingOCRDoc, notify]);

  // Clipboard paste image support
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) {
            handleFileSelected(f);
            notify('Image pasted from clipboard.', 'info');
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFileSelected, notify]);

  const runAllVariantsOCR = useCallback(async () => {
    if (!variants.original.imageDataUrl || isRunningOCR) return;
    setIsRunningOCR(true);
    setDetectedQuestions(null);
    setOcrProgress(4);
    setOcrStatusLabel('Reading text from your image…');

    // Run enhanced first so clean extracted text populates the editor immediately
    const keys: OCRVariantKey[] = ['enhanced', 'original', 'threshold'];
    const completedResults: Partial<Record<OCRVariantKey, OCRVariantResult>> = {};
    let streamedFirstText = false;

    setVariants((prev) => ({
      original: { ...prev.original, status: 'idle', progress: 0, error: undefined, statusMessage: 'Queued' },
      enhanced: { ...prev.enhanced, status: 'idle', progress: 0, error: undefined, statusMessage: 'Queued' },
      threshold: { ...prev.threshold, status: 'idle', progress: 0, error: undefined, statusMessage: 'Queued' },
    }));

    try {
      for (let ki = 0; ki < keys.length; ki++) {
        const key = keys[ki];
        const imgUrl = variants[key].imageDataUrl;
        setVariants((prev) => ({
          ...prev,
          [key]: { ...prev[key], status: 'processing', progress: 5, statusMessage: 'Starting…' },
        }));

        try {
          const result = await runOCRVariant(
            imgUrl,
            language,
            key,
            (update) => {
              const overall = Math.round(((ki + update.progress / 100) / keys.length) * 100);
              setOcrProgress(Math.max(4, Math.min(99, overall)));
              setOcrStatusLabel(
                ki === 0
                  ? `Extracting text… ${overall}%`
                  : `Refining accuracy (pass ${ki + 1}/${keys.length})… ${overall}%`
              );
              setVariants((prev) => ({
                ...prev,
                [update.variant]: {
                  ...prev[update.variant],
                  progress: update.progress,
                  statusMessage: update.statusMessage,
                },
              }));
            },
            columnDetection ?? undefined
          );

          const updatedVariant: OCRVariantResult = {
            ...variants[key],
            text: result.text,
            confidence: result.confidence,
            wordCount: result.wordCount,
            lineCount: result.lineCount,
            durationMs: result.durationMs,
            layoutUsed: result.layoutUsed,
            status: 'done',
            progress: 100,
            statusMessage: 'Complete',
          };
          completedResults[key] = updatedVariant;

          setVariants((prev) => ({
            ...prev,
            [key]: updatedVariant,
          }));

          // Immediately display the first non-empty pass so the teacher doesn't wait blindly
          if (!streamedFirstText && result.text.trim()) {
            streamedFirstText = true;
            setSelectedVariant(key);
            setEditedText(result.text);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'OCR failed for this variant.';
          setVariants((prev) => ({
            ...prev,
            [key]: { ...prev[key], status: 'error', error: msg, statusMessage: 'Error' },
          }));
        }
      }

      // Automatically select highest-confidence completed variant
      const doneList = keys
        .map((k) => completedResults[k])
        .filter((v): v is OCRVariantResult => Boolean(v && v.status === 'done'));

      if (doneList.length > 0) {
        doneList.sort((a, b) => b.confidence - a.confidence || b.wordCount - a.wordCount);
        const best = doneList[0];
        setSelectedVariant(best.key);
        setEditedText(best.text);
        setOcrProgress(100);
        setOcrStatusLabel(`Ready · ${best.confidence}% confidence`);

        const docId = activeDocId || createId('doc');
        if (!activeDocId) setActiveDocId(docId);
        let thumb = previewThumbRef.current;
        if (!thumb && sourceDataUrl) {
          thumb = await createPreviewThumbnail(sourceDataUrl);
          if (thumb) previewThumbRef.current = thumb;
        }
        docSavedRef.current = true;

        onSaveOCRDocument({
          id: docId,
          fileName: fileName || 'uploaded-image.png',
          language,
          createdAt: new Date().toISOString(),
          selectedVariant: best.key,
          editedText: best.text,
          variants: {
            original: {
              text: completedResults.original?.text ?? '',
              confidence: completedResults.original?.confidence ?? 0,
              wordCount: completedResults.original?.wordCount ?? 0,
              durationMs: completedResults.original?.durationMs,
            },
            enhanced: {
              text: completedResults.enhanced?.text ?? '',
              confidence: completedResults.enhanced?.confidence ?? 0,
              wordCount: completedResults.enhanced?.wordCount ?? 0,
              durationMs: completedResults.enhanced?.durationMs,
            },
            threshold: {
              text: completedResults.threshold?.text ?? '',
              confidence: completedResults.threshold?.confidence ?? 0,
              wordCount: completedResults.threshold?.wordCount ?? 0,
              durationMs: completedResults.threshold?.durationMs,
            },
          },
          detectedCount: 0,
          previewImageDataUrl: thumb || undefined,
          layoutMode,
          detectedQuestions: undefined,
          unassignedLines: [],
        });

        notify(
          `Text extracted cleanly (${best.confidence}% confidence). Review and click Detect Questions.`,
          'success'
        );
      } else {
        setOcrStatusLabel('');
        notify('OCR could not extract text from the image. Try another language or Advanced OCR Options.', 'error');
      }
    } finally {
      setIsRunningOCR(false);
    }
  }, [variants, isRunningOCR, language, activeDocId, fileName, columnDetection, layoutMode, sourceDataUrl, onSaveOCRDocument, notify]);

  // Keep active history entry's text/variant synced as user edits (debounced)
  useEffect(() => {
    if (!docSavedRef.current || !activeDocId || isRunningOCR) return;
    const timer = window.setTimeout(() => {
      onUpdateOCRDocument(activeDocId, {
        editedText,
        selectedVariant,
        language,
        layoutMode,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [editedText, selectedVariant, language, layoutMode, activeDocId, isRunningOCR, onUpdateOCRDocument]);

  // Keep active history entry's detected questions synced after inline edits/deletions
  useEffect(() => {
    if (!docSavedRef.current || !activeDocId || detectedQuestions === null) return;
    onUpdateOCRDocument(activeDocId, {
      detectedCount: detectedQuestions.length,
      detectedQuestions,
      unassignedLines,
    });
  }, [detectedQuestions, unassignedLines, activeDocId, onUpdateOCRDocument]);

  // Trigger auto-run when a sample or uploaded image finishes preprocessing
  useEffect(() => {
    if (autoRunRef.current && variants.original.imageDataUrl && !isPreparingImages && !isRunningOCR) {
      autoRunRef.current = false;
      void runAllVariantsOCR();
    }
  }, [variants.original.imageDataUrl, isPreparingImages, isRunningOCR, runAllVariantsOCR]);

  const handleSelectVariant = (key: OCRVariantKey) => {
    setSelectedVariant(key);
    const text = variants[key].text;
    if (text) {
      setEditedText(text);
      notify(`Loaded ${VARIANT_META[key].label} into editor.`, 'info');
    }
  };

  const insertSymbol = (sym: string) => {
    const el = textareaRef.current;
    if (!el) {
      setEditedText((prev) => prev + sym);
      return;
    }
    const start = el.selectionStart ?? editedText.length;
    const end = el.selectionEnd ?? editedText.length;
    const next = editedText.slice(0, start) + sym + editedText.slice(end);
    setEditedText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + sym.length, start + sym.length);
    });
  };

  const handleDetectQuestions = () => {
    if (!editedText.trim()) {
      notify('Run OCR or paste text into the editor before detecting questions.', 'error');
      return;
    }
    const parsed = parseQuestionsFromText(editedText, activeDocId, fileName || 'OCR Extract');
    setDetectedQuestions(parsed.questions);
    setUnassignedLines(parsed.unassignedLines);
    setSelectedDetectedIds(parsed.questions.map((q) => q.id));

    // Persist detected questions onto the active OCR history snapshot
    if (docSavedRef.current && activeDocId) {
      onUpdateOCRDocument(activeDocId, {
        editedText,
        detectedCount: parsed.questions.length,
        detectedQuestions: parsed.questions,
        unassignedLines: parsed.unassignedLines,
      });
    }

    if (parsed.questions.length === 0) {
      notify(
        'No structured questions were automatically matched. Check numbering (e.g., 1., 2., ১.) and try again.',
        'info'
      );
    } else {
      notify(`Detected ${parsed.questions.length} question${parsed.questions.length === 1 ? '' : 's'}. Review below before saving.`, 'success');
    }
  };

  const handleReExtract = async () => {
    if (!sourceDataUrl || isRunningOCR || isPreparingImages) return;
    if (!binaryMaskRef.current) {
      // Restored session: regenerate preprocessing masks from stored thumbnail first
      await applyPreprocess(sourceDataUrl, settings, layoutMode);
      autoRunRef.current = true;
      return;
    }
    void runAllVariantsOCR();
  };

  const handleSaveSelectedToBank = () => {
    if (!detectedQuestions) return;
    const chosen = detectedQuestions.filter((q) => selectedDetectedIds.includes(q.id));
    if (chosen.length === 0) return;
    onAddQuestionsToBank(chosen);
  };

  const handleSendSelectedToPaper = () => {
    if (!detectedQuestions) return;
    const chosen = detectedQuestions.filter((q) => selectedDetectedIds.includes(q.id));
    if (chosen.length === 0) return;
    onSendQuestionsToPaper(chosen, targetSectionId);
  };

  const bestVariantKey = useMemo<OCRVariantKey | null>(() => {
    const done = (['original', 'enhanced', 'threshold'] as OCRVariantKey[])
      .map((k) => variants[k])
      .filter((v) => v.status === 'done');
    if (done.length === 0) return null;
    done.sort((a, b) => b.confidence - a.confidence || b.wordCount - a.wordCount);
    return done[0].key;
  }, [variants]);

  const resetStudio = () => {
    setHasRestoredSession(false);
    docSavedRef.current = false;
    previewThumbRef.current = '';
    setSourceDataUrl('');
    setFileName('');
    setEditedText('');
    setDetectedQuestions(null);
    setSelectedDetectedIds([]);
    setUnassignedLines([]);
    setColumnDetection(null);
    setTrimInfo(null);
    setUpscaleInfo(null);
    setOcrProgress(0);
    setOcrStatusLabel('');
    setShowAdvanced(false);
    binaryMaskRef.current = null;
    setVariants({
      original: makeEmptyVariant('original'),
      enhanced: makeEmptyVariant('enhanced'),
      threshold: makeEmptyVariant('threshold'),
    });
  };

  const renderVariantText = (v: OCRVariantResult) => {
    if (v.status === 'processing') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '18px 4px', alignItems: 'center', color: 'var(--ink-secondary)' }}>
          <Loader2 size={22} className="spinner" style={{ color: 'var(--accent)' }} />
          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{v.statusMessage || 'Recognizing…'}</div>
          <div className="progress-bar-track" style={{ maxWidth: 210 }}>
            <div className="progress-bar-fill" style={{ width: `${v.progress}%` }} />
          </div>
          <span style={{ fontSize: 11.5 }}>{v.progress}%</span>
        </div>
      );
    }
    if (v.status === 'error') {
      return <div style={{ color: 'var(--danger)', fontSize: 12.5 }}>{v.error}</div>;
    }
    if (!v.text) {
      return (
        <div style={{ color: 'var(--ink-muted)', fontSize: 12.5, paddingTop: 12 }}>
          Click <strong>Run OCR Comparison</strong> to extract text from this processed view.
        </div>
      );
    }

    if (showDiff && v.key !== selectedVariant && variants[selectedVariant].text) {
      const segments = computeWordDiff(variants[selectedVariant].text, v.text);
      return (
        <div>
          {segments.map((seg, i) => {
            if (seg.added) return <span key={i} className="diff-add">{seg.value}</span>;
            if (seg.removed) return <span key={i} className="diff-del">{seg.value}</span>;
            return <span key={i}>{seg.value}</span>;
          })}
        </div>
      );
    }

    return v.text;
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1>OCR Studio</h1>
          <p className="page-header-subtitle">
            Upload a question paper or textbook page — we extract clean text automatically so you can detect and add questions in one click.
          </p>
        </div>
        <div className="header-actions">
          {(sourceDataUrl || hasRestoredSession) && (
            <button type="button" className="btn" onClick={resetStudio} disabled={isRunningOCR}>
              <RotateCcw size={15} />
              New Image
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={isRunningOCR}
          >
            <Upload size={15} />
            Upload Image
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              handleFileSelected(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      <div className="page-body">
        {!sourceDataUrl && !hasRestoredSession ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div
              className={`dropzone ${isDragging ? 'dragging' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFileSelected(e.dataTransfer.files?.[0]);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
            >
              <div className="dropzone-icon">
                <ImagePlus size={25} />
              </div>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink-primary)' }}>
                Drop a textbook page or question paper image here
              </div>
              <div style={{ fontSize: 13, color: 'var(--ink-secondary)', maxWidth: 460 }}>
                Supports PNG, JPG, and WEBP · You can also press <strong>Ctrl+V</strong> to paste a screenshot directly. Everything runs privately inside your browser.
              </div>
              <button type="button" className="btn btn-primary" style={{ marginTop: 4 }}>
                <Upload size={15} />
                Choose Image File
              </button>
            </div>

            <section className="surface">
              <div className="surface-header">
                <div className="surface-title">Already have text? Paste directly to detect questions</div>
              </div>
              <div className="surface-padded" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <textarea
                  className="textarea textarea-ocr"
                  rows={6}
                  placeholder="Paste Bengali or English questions here (e.g., 1. Which is a programming language? [1] A. HTML  B. Python  C. CSS  D. SQL)…"
                  value={editedText}
                  onChange={(e) => setEditedText(e.target.value)}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!editedText.trim()}
                    onClick={handleDetectQuestions}
                  >
                    <Sparkles size={15} />
                    Detect Questions
                  </button>
                </div>
              </div>
            </section>
          </div>
        ) : (
          <>
            {/* Simplified Single-Step Image & Language Bar */}
            <div className="surface">
              <div className="ocr-simple-bar">
                <div className="ocr-simple-left">
                  {sourceDataUrl ? (
                    <button
                      type="button"
                      className="ocr-thumb-btn"
                      title="View uploaded image"
                      onClick={() => setLightboxImg({ src: sourceDataUrl, title: fileName || 'Uploaded image' })}
                    >
                      <img src={sourceDataUrl} alt={fileName || 'Uploaded document'} />
                    </button>
                  ) : (
                    <div
                      className="ocr-thumb-btn"
                      style={{ cursor: 'default', color: 'var(--ink-muted)', background: 'var(--bg-subtle)' }}
                      title="Saved text session (no image preview stored)"
                    >
                      <FileText size={18} />
                    </div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                    <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink-primary)', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {fileName}
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                      {isRunningOCR
                        ? ocrStatusLabel || 'Reading text from your image…'
                        : isPreparingImages
                          ? 'Preparing image…'
                          : bestVariantKey
                            ? `Extracted using ${VARIANT_META[selectedVariant].label} (${variants[selectedVariant].confidence}% confidence)`
                            : 'Ready to extract text'}
                    </span>
                  </div>
                </div>

                <div className="ocr-toolbar-group">
                  <div className="segmented" role="group" aria-label="Document language">
                    <button
                      type="button"
                      className={`segmented-btn ${language === 'eng' ? 'active' : ''}`}
                      onClick={() => setLanguage('eng')}
                      disabled={isRunningOCR}
                    >
                      English
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${language === 'ben' ? 'active' : ''}`}
                      onClick={() => setLanguage('ben')}
                      disabled={isRunningOCR}
                    >
                      বাংলা
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${language === 'ben+eng' ? 'active' : ''}`}
                      onClick={() => setLanguage('ben+eng')}
                      disabled={isRunningOCR}
                    >
                      Mixed (বাংলা + EN)
                    </button>
                  </div>

                  <button
                    id="run-ocr-btn"
                    type="button"
                    className={`btn btn-sm ${!editedText.trim() && !isRunningOCR ? 'btn-primary' : ''}`}
                    disabled={!sourceDataUrl || isRunningOCR || isPreparingImages}
                    onClick={() => void handleReExtract()}
                  >
                    {isRunningOCR ? (
                      <>
                        <Loader2 size={14} className="spinner" />
                        Reading…
                      </>
                    ) : (
                      <>
                        <RefreshCw size={14} />
                        Re-extract
                      </>
                    )}
                  </button>
                </div>
              </div>

              {(isRunningOCR || isPreparingImages) && (
                <div className="ocr-live-status" id="ocr-live-progress">
                  <Loader2 size={15} className="spinner" />
                  <span style={{ whiteSpace: 'nowrap' }}>
                    {isPreparingImages ? 'Preparing image…' : ocrStatusLabel || 'Reading text…'}
                  </span>
                  <div className="progress-bar-track" style={{ flex: 1, maxWidth: 280 }}>
                    <div
                      className="progress-bar-fill"
                      style={{ width: `${isPreparingImages ? 10 : ocrProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Primary Step: Clean Extracted Text Editor */}
            <section className="surface" style={{ marginTop: 16 }}>
              <div className="surface-header">
                <div className="surface-title">
                  Clean Extracted Text
                  {bestVariantKey && (
                    <span className="badge badge-success">
                      {variants[selectedVariant].confidence}% confidence
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    {countWords(editedText)} words · {countLines(editedText)} lines
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setEditedText((t) => sanitizeOCRText(t));
                      notify('Cleaned formatting and spacing.', 'info');
                    }}
                  >
                    Clean Spacing
                  </button>
                  <button
                    id="detect-questions-btn"
                    type="button"
                    className="btn btn-primary"
                    disabled={!editedText.trim()}
                    onClick={handleDetectQuestions}
                  >
                    <Sparkles size={15} />
                    Detect Questions
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>

              <div className="symbol-bar" aria-label="Insert math and Bengali symbols">
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-muted)', marginRight: 4 }}>
                  Insert:
                </span>
                {MATH_SYMBOLS.map((sym) => (
                  <button key={sym} type="button" className="symbol-btn" onClick={() => insertSymbol(sym)}>
                    {sym}
                  </button>
                ))}
                <span style={{ width: 1, height: 18, background: 'var(--border-subtle)', margin: '0 4px' }} />
                {BN_DIGITS.map((d) => (
                  <button key={d} type="button" className="symbol-btn" onClick={() => insertSymbol(d)}>
                    {d}
                  </button>
                ))}
              </div>

              <div style={{ padding: 14 }}>
                <textarea
                  ref={textareaRef}
                  id="ocr-editor-textarea"
                  className="textarea textarea-ocr"
                  rows={10}
                  value={editedText}
                  onChange={(e) => setEditedText(e.target.value)}
                  placeholder={
                    isRunningOCR || isPreparingImages
                      ? 'Automatically reading text from your image…'
                      : 'Extracted text will appear here. Fix any small typos if needed, then click Detect Questions.'
                  }
                />
              </div>
            </section>

            {/* Collapsed Advanced OCR Options (Power Users) */}
            <section className="surface advanced-ocr-card" id="advanced-ocr-section">
              <button
                id="advanced-ocr-toggle-btn"
                type="button"
                className="advanced-ocr-toggle"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((v) => !v)}
              >
                <span className="advanced-ocr-toggle-left">
                  <SlidersHorizontal size={15} style={{ color: 'var(--accent)' }} />
                  <span>Advanced OCR Options</span>
                  <span className="advanced-ocr-hint">
                    Compare 3 OCR variants, column layout &amp; image tuning
                  </span>
                </span>
                {showAdvanced ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
              </button>

              {showAdvanced && (
                <div className="advanced-ocr-body">
                  <div className="advanced-ocr-controls">
                    <div className="ocr-toolbar-group">
                      <div className="segmented" role="group" aria-label="Page column layout">
                        <button
                          id="layout-auto-btn"
                          type="button"
                          className={`segmented-btn ${layoutMode === 'auto' ? 'active' : ''}`}
                          onClick={() => handleLayoutModeChange('auto')}
                          disabled={isRunningOCR}
                          title="Automatically detect 2-column vertical gutter"
                        >
                          Auto
                        </button>
                        <button
                          id="layout-single-btn"
                          type="button"
                          className={`segmented-btn ${layoutMode === 'single' ? 'active' : ''}`}
                          onClick={() => handleLayoutModeChange('single')}
                          disabled={isRunningOCR}
                        >
                          Single Column
                        </button>
                        <button
                          id="layout-twocol-btn"
                          type="button"
                          className={`segmented-btn ${layoutMode === 'two-column' ? 'active' : ''}`}
                          onClick={() => handleLayoutModeChange('two-column')}
                          disabled={isRunningOCR}
                        >
                          2-Column
                        </button>
                      </div>

                      <button
                        type="button"
                        className={`btn btn-sm ${showPreprocess ? 'btn-success' : ''}`}
                        onClick={() => setShowPreprocess((p) => !p)}
                      >
                        <SlidersHorizontal size={14} />
                        Preprocess Tuning
                      </button>
                    </div>

                    <div className="ocr-toolbar-group">
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer', color: 'var(--ink-secondary)' }}>
                        <input
                          type="checkbox"
                          checked={showDiff}
                          onChange={(e) => setShowDiff(e.target.checked)}
                          style={{ accentColor: 'var(--accent)' }}
                        />
                        Highlight Diffs
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={!sourceDataUrl || isRunningOCR || isPreparingImages}
                        onClick={() => void handleReExtract()}
                      >
                        <ScanText size={14} />
                        Re-run Comparison
                      </button>
                    </div>
                  </div>

                  {(columnDetection || trimInfo || upscaleInfo) && (
                    <div className="ocr-status-row" id="ocr-pipeline-status" style={{ borderRadius: 6, border: '1px solid var(--border-subtle)', marginBottom: 12 }}>
                      {columnDetection && (
                        <span className={`badge ${columnDetection.modeUsed === 'two-column' ? 'badge-accent' : ''}`}>
                          {columnDetection.modeUsed === 'two-column'
                            ? layoutMode === 'auto'
                              ? `Auto 2-Column Detected (${Math.round(columnDetection.splitRatio * 100)}%)`
                              : `2-Column Split (${Math.round(columnDetection.splitRatio * 100)}%)`
                            : 'Single Column Layout'}
                        </span>
                      )}
                      {trimInfo?.trimmed && (
                        <span className="badge badge-success">
                          Edges Trimmed ({trimInfo.left}L/{trimInfo.right}R/{trimInfo.top}T/{trimInfo.bottom}B px)
                        </span>
                      )}
                      {upscaleInfo && (
                        <span className="badge badge-info">
                          {upscaleInfo.factor > 1.05
                            ? `Upscale ${upscaleInfo.factor}× (${upscaleInfo.width}×${upscaleInfo.height})`
                            : `${upscaleInfo.width}×${upscaleInfo.height} px`}
                        </span>
                      )}
                      {settings.suppressPencilMarks && (
                        <span className="badge">Pencil-Mark Suppression ON</span>
                      )}
                      {settings.denoise && (
                        <span className="badge">Median Denoise ON</span>
                      )}
                    </div>
                  )}

                  {showPreprocess && (
                    <div className="preprocess-panel" style={{ borderRadius: 6, border: '1px solid var(--border-subtle)', marginBottom: 14 }}>
                      <div className="slider-field">
                        <label>
                          <span>Contrast</span>
                          <span>{settings.contrast}</span>
                        </label>
                        <input
                          type="range"
                          min={-30}
                          max={90}
                          value={settings.contrast}
                          onChange={(e) =>
                            setSettings((s) => ({ ...s, contrast: Number(e.target.value) }))
                          }
                        />
                      </div>

                      <div className="slider-field">
                        <label>
                          <span>Brightness</span>
                          <span>{settings.brightness}</span>
                        </label>
                        <input
                          type="range"
                          min={-40}
                          max={40}
                          value={settings.brightness}
                          onChange={(e) =>
                            setSettings((s) => ({ ...s, brightness: Number(e.target.value) }))
                          }
                        />
                      </div>

                      <div className="slider-field">
                        <label>
                          <span>Threshold Sensitivity</span>
                          <span>{settings.thresholdBias}%</span>
                        </label>
                        <input
                          type="range"
                          min={4}
                          max={34}
                          value={settings.thresholdBias}
                          onChange={(e) =>
                            setSettings((s) => ({ ...s, thresholdBias: Number(e.target.value) }))
                          }
                        />
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={isPreparingImages || isRunningOCR}
                          onClick={() => void applyPreprocess(sourceDataUrl, settings, layoutMode)}
                        >
                          <RefreshCw size={13} />
                          Re-generate
                        </button>
                      </div>

                      <div className="preprocess-toggles">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
                            <input
                              type="checkbox"
                              checked={settings.autoTrimBorders}
                              onChange={(e) =>
                                setSettings((s) => ({ ...s, autoTrimBorders: e.target.checked }))
                              }
                            />
                            Auto-trim Borders
                          </label>
                          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
                            <input
                              type="checkbox"
                              checked={settings.highDpiUpscale}
                              onChange={(e) =>
                                setSettings((s) => ({ ...s, highDpiUpscale: e.target.checked }))
                              }
                            />
                            Gentle Upscale (1.5–1.8×)
                          </label>
                          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
                            <input
                              type="checkbox"
                              checked={settings.suppressPencilMarks}
                              onChange={(e) =>
                                setSettings((s) => ({ ...s, suppressPencilMarks: e.target.checked }))
                              }
                            />
                            Suppress Pencil Marks
                          </label>
                          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
                            <input
                              type="checkbox"
                              checked={settings.denoise}
                              onChange={(e) =>
                                setSettings((s) => ({ ...s, denoise: e.target.checked }))
                              }
                            />
                            Denoise
                          </label>
                          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
                            <input
                              type="checkbox"
                              checked={settings.sharpen}
                              onChange={(e) =>
                                setSettings((s) => ({ ...s, sharpen: e.target.checked }))
                              }
                            />
                            Sharpen
                          </label>
                          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
                            <input
                              type="checkbox"
                              checked={settings.adaptiveThreshold}
                              onChange={(e) =>
                                setSettings((s) => ({ ...s, adaptiveThreshold: e.target.checked }))
                              }
                            />
                            Adaptive
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 3-Way OCR Comparison Cards */}
                  <div className="compare-grid" style={{ marginTop: 4 }}>
                    {(['original', 'enhanced', 'threshold'] as OCRVariantKey[]).map((key) => {
                      const v = variants[key];
                      const isSelected = selectedVariant === key;
                      const isBest = bestVariantKey === key;
                      return (
                        <div
                          key={key}
                          id={`ocr-variant-${key}`}
                          className={`variant-card ${isSelected ? 'selected' : ''}`}
                        >
                          <div className="variant-header">
                            <div>
                              <div className="variant-title">{v.label}</div>
                              <div className="variant-subtitle">{v.description}</div>
                            </div>
                            <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                              {isBest && <span className="badge badge-success">Highest Conf.</span>}
                              {isSelected && <span className="badge badge-accent">Active</span>}
                            </div>
                          </div>

                          <div className="variant-img-wrap">
                            {v.imageDataUrl ? (
                              <div className="variant-img-stage">
                                <img
                                  src={v.imageDataUrl}
                                  alt={`${v.label} preview`}
                                  onClick={() => setLightboxImg({ src: v.imageDataUrl, title: v.label })}
                                />
                                {columnDetection?.modeUsed === 'two-column' && (
                                  <div
                                    className="column-split-line"
                                    style={{ left: `${columnDetection.splitRatio * 100}%` }}
                                    title="Detected 2-column OCR split line"
                                  />
                                )}
                              </div>
                            ) : hasRestoredSession ? (
                              <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                                Saved text restored (no image preview stored)
                              </span>
                            ) : (
                              <Loader2 size={20} className="spinner" style={{ color: 'var(--ink-muted)' }} />
                            )}
                          </div>

                          <div className="variant-metrics">
                            <span>
                              Conf:{' '}
                              <strong>{v.status === 'done' ? `${v.confidence}%` : '—'}</strong>
                            </span>
                            <span>
                              Words: <strong>{v.status === 'done' ? v.wordCount : '—'}</strong>
                            </span>
                            <span>
                              {v.durationMs ? `${(v.durationMs / 1000).toFixed(1)}s` : 'Ready'}
                            </span>
                          </div>

                          <div className="variant-text-area">{renderVariantText(v)}</div>

                          <div className="variant-footer">
                            <button
                              type="button"
                              className={`btn btn-sm ${isSelected ? 'btn-primary' : ''}`}
                              disabled={v.status !== 'done'}
                              onClick={() => handleSelectVariant(key)}
                            >
                              <CheckCircle2 size={13} />
                              {isSelected ? 'Selected for Editing' : 'Use This Text'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={!v.text}
                              onClick={() => {
                                void navigator.clipboard.writeText(v.text);
                                notify(`Copied ${v.label} text.`, 'info');
                              }}
                              title="Copy extracted text"
                            >
                              <ClipboardCopy size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          </>
        )}

        {/* Detected Questions Review Panel */}
        {detectedQuestions !== null && (
          <section className="surface" style={{ marginTop: 20 }} id="detected-questions-section">
            <div className="surface-header">
              <div className="surface-title">
                Detected Questions ({detectedQuestions.length})
                <span className="badge badge-success">
                  {selectedDetectedIds.length} selected
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    setSelectedDetectedIds(
                      selectedDetectedIds.length === detectedQuestions.length
                        ? []
                        : detectedQuestions.map((q) => q.id)
                    )
                  }
                >
                  {selectedDetectedIds.length === detectedQuestions.length ? 'Deselect All' : 'Select All'}
                </button>

                <select
                  id="ocr-target-section-select"
                  aria-label="Target section in active paper"
                  className="select"
                  style={{ width: 'auto', minWidth: 160, height: 32, padding: '2px 8px', fontSize: 12.5 }}
                  value={targetSectionId}
                  onChange={(e) => setTargetSectionId(e.target.value)}
                  title={`Choose where to add questions in ${activePaperTitle || 'your active paper'}`}
                >
                  <option value="auto">Auto-sort by type</option>
                  {activePaperSections.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      → {sec.title}
                    </option>
                  ))}
                </select>

                <button
                  id="add-detected-to-paper-btn"
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={selectedDetectedIds.length === 0}
                  onClick={handleSendSelectedToPaper}
                  title="Saves to Question Bank automatically and adds straight to your active paper"
                >
                  <FileText size={14} />
                  Add to Question Paper
                </button>

                <button
                  id="save-detected-to-bank-btn"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={selectedDetectedIds.length === 0}
                  onClick={handleSaveSelectedToBank}
                >
                  <Database size={13} />
                  Save to Bank Only
                </button>
              </div>
            </div>

            <div className="surface-padded">
              {detectedQuestions.length === 0 ? (
                <div className="empty-state" style={{ padding: '24px 12px' }}>
                  <h3>No numbered questions detected</h3>
                  <p>
                    Make sure each question begins with a number like <code>1.</code>, <code>Q1.</code>, or <code>১.</code> and MCQ options use <code>A. B. C. D.</code> or <code>ক. খ. গ. ঘ.</code>
                  </p>
                </div>
              ) : (
                <div className="question-list">
                  {detectedQuestions.map((q, idx) => {
                    const checked = selectedDetectedIds.includes(q.id);
                    return (
                      <div key={q.id} className={`q-card ${checked ? 'selected' : ''}`}>
                        <input
                          type="checkbox"
                          className="q-check"
                          checked={checked}
                          onChange={() =>
                            setSelectedDetectedIds((prev) =>
                              prev.includes(q.id) ? prev.filter((x) => x !== q.id) : [...prev, q.id]
                            )
                          }
                        />
                        <div className="q-body">
                          <div className="q-meta-row">
                            <span className="badge badge-info">
                              {q.originalNumber || idx + 1}.
                            </span>
                            <select
                              className="select"
                              style={{ width: 'auto', padding: '2px 8px', fontSize: 12, height: 26 }}
                              value={q.type}
                              onChange={(e) => {
                                const nextType = e.target.value as QuestionType;
                                setDetectedQuestions((prev) =>
                                  prev
                                    ? prev.map((item) =>
                                        item.id === q.id ? { ...item, type: nextType } : item
                                      )
                                    : prev
                                );
                              }}
                            >
                              {QUESTION_TYPES.map((t) => (
                                <option key={t} value={t}>
                                  {QUESTION_TYPE_LABELS[t].short}
                                </option>
                              ))}
                            </select>
                            <span className="badge">{q.marks} {q.marks === 1 ? 'mark' : 'marks'}</span>
                            <span className="badge">{q.language.toUpperCase()}</span>
                            {q.chapter && <span className="badge badge-warning">{q.chapter}</span>}
                          </div>

                          <QuestionStem text={q.text} variant="card" />

                          {q.options.length > 0 && (
                            <div className="q-options-grid">
                              {q.options.map((opt) => (
                                <div key={opt.id} className="q-option-pill">
                                  <span className="q-opt-label">{formatOptionBadge(opt.label)}</span>
                                  <span>{opt.text}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {q.subQuestions.length > 0 && (
                            <div className="q-sub-list">
                              {q.subQuestions.map((s) => (
                                <div key={s.id} className="q-sub-item">
                                  <span>
                                    <strong>{s.label}</strong> {s.text}
                                  </span>
                                  <span className="badge">[{s.marks}]</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {q.matchPairs.length > 0 && (
                            <table className="q-match-table">
                              <thead>
                                <tr>
                                  <th>Column A</th>
                                  <th>Column B</th>
                                </tr>
                              </thead>
                              <tbody>
                                {q.matchPairs.map((pair) => (
                                  <tr key={pair.id}>
                                    <td>{pair.left}</td>
                                    <td>{pair.right}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>

                        <div className="q-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            title="Edit question & options"
                            onClick={() => setEditingDetected(q)}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            title="Remove"
                            onClick={() => {
                              setDetectedQuestions((prev) =>
                                prev ? prev.filter((item) => item.id !== q.id) : prev
                              );
                              setSelectedDetectedIds((prev) => prev.filter((id) => id !== q.id));
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {unassignedLines.length > 0 && (
                <details style={{ marginTop: 14, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                    Header / non-question lines ignored ({unassignedLines.length})
                  </summary>
                  <pre
                    style={{
                      marginTop: 8,
                      padding: 10,
                      borderRadius: 6,
                      background: '#f5f4f0',
                      whiteSpace: 'pre-wrap',
                      fontFamily: 'var(--font-sans-bn)',
                    }}
                  >
                    {unassignedLines.join('\n')}
                  </pre>
                </details>
              )}
            </div>
          </section>
        )}
      </div>

      {editingDetected && (
        <QuestionEditorModal
          initial={editingDetected}
          title="Edit Detected Question"
          onSave={(updated) => {
            setDetectedQuestions((prev) =>
              prev ? prev.map((q) => (q.id === updated.id ? updated : q)) : prev
            );
            setEditingDetected(null);
          }}
          onClose={() => setEditingDetected(null)}
        />
      )}

      {lightboxImg && (
        <div
          className="modal-backdrop"
          onClick={() => setLightboxImg(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            style={{
              background: '#fff',
              borderRadius: 10,
              padding: 12,
              maxWidth: '92vw',
              maxHeight: '92vh',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>{lightboxImg.title}</strong>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setLightboxImg(null)}>
                <X size={18} />
              </button>
            </div>
            <img
              src={lightboxImg.src}
              alt={lightboxImg.title}
              style={{ maxWidth: '88vw', maxHeight: '82vh', objectFit: 'contain' }}
            />
          </div>
        </div>
      )}
    </>
  );
}
