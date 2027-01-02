import { useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import type {
  ContentLanguage,
  MCQOption,
  MatchPair,
  Question,
  QuestionType,
  SubQuestion,
} from '../types';
import { QUESTION_TYPES, QUESTION_TYPE_LABELS } from '../types';
import { createId, detectLanguage, getOptionLabel } from '../utils/textHelpers';

interface QuestionEditorModalProps {
  initial?: Partial<Question> | null;
  title?: string;
  onSave: (question: Question) => void;
  onClose: () => void;
}

export function QuestionEditorModal({
  initial,
  title,
  onSave,
  onClose,
}: QuestionEditorModalProps) {
  const [type, setType] = useState<QuestionType>(initial?.type ?? 'mcq');
  const [language, setLanguage] = useState<ContentLanguage>(initial?.language ?? 'en');
  const [autoLang, setAutoLang] = useState(!initial?.language);
  const [text, setText] = useState(initial?.text ?? '');
  const [marks, setMarks] = useState<number>(initial?.marks ?? 1);
  const [subject, setSubject] = useState(initial?.subject ?? '');
  const [chapter, setChapter] = useState(initial?.chapter ?? '');
  const [tagsInput, setTagsInput] = useState((initial?.tags ?? []).join(', '));
  const [answerNote, setAnswerNote] = useState(initial?.answerNote ?? '');
  const [optionScript, setOptionScript] = useState<'latin' | 'bengali'>(() => {
    const first = initial?.options?.[0]?.label ?? '';
    return /[ক-ঙ]/.test(first) ? 'bengali' : 'latin';
  });

  const [options, setOptions] = useState<MCQOption[]>(() => {
    if (initial?.options && initial.options.length > 0) return initial.options;
    return [0, 1, 2, 3].map((i) => ({
      id: createId('opt'),
      label: getOptionLabel(i, 'latin'),
      text: '',
      isCorrect: false,
    }));
  });

  const [subQuestions, setSubQuestions] = useState<SubQuestion[]>(() => {
    if (initial?.subQuestions && initial.subQuestions.length > 0) return initial.subQuestions;
    return [
      { id: createId('sub'), label: '(a)', text: '', marks: 2 },
      { id: createId('sub'), label: '(b)', text: '', marks: 2 },
    ];
  });

  const [matchPairs, setMatchPairs] = useState<MatchPair[]>(() => {
    if (initial?.matchPairs && initial.matchPairs.length > 0) return initial.matchPairs;
    return [
      { id: createId('pair'), left: '', right: '' },
      { id: createId('pair'), left: '', right: '' },
      { id: createId('pair'), left: '', right: '' },
    ];
  });

  const handleTextChange = (val: string) => {
    setText(val);
    if (autoLang) {
      setLanguage(detectLanguage(val));
    }
  };

  const handleOptionScriptToggle = (next: 'latin' | 'bengali') => {
    setOptionScript(next);
    setOptions((prev) =>
      prev.map((opt, idx) => ({
        ...opt,
        label: getOptionLabel(idx, next),
      }))
    );
  };

  const handleAddOption = () => {
    setOptions((prev) => [
      ...prev,
      {
        id: createId('opt'),
        label: getOptionLabel(prev.length, optionScript),
        text: '',
      },
    ]);
  };

  const handleRemoveOption = (id: string) => {
    setOptions((prev) =>
      prev
        .filter((o) => o.id !== id)
        .map((o, i) => ({ ...o, label: getOptionLabel(i, optionScript) }))
    );
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const now = new Date().toISOString();
    const cleanedOptions =
      type === 'mcq' ? options.filter((o) => o.text.trim().length > 0) : [];
    const cleanedSubs =
      type === 'multi_part' ? subQuestions.filter((s) => s.text.trim().length > 0) : [];
    const cleanedPairs =
      type === 'match' ? matchPairs.filter((p) => p.left.trim() || p.right.trim()) : [];

    const q: Question = {
      id: initial?.id ?? createId('q'),
      originalNumber: initial?.originalNumber,
      type,
      language: autoLang ? detectLanguage(text) : language,
      text: text.trim(),
      options: cleanedOptions,
      subQuestions: cleanedSubs,
      matchPairs: cleanedPairs,
      marks: Number.isFinite(marks) && marks >= 0 ? marks : 1,
      subject: subject.trim() || undefined,
      chapter: chapter.trim() || undefined,
      tags: tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      answerNote: answerNote.trim() || undefined,
      sourceDocId: initial?.sourceDocId,
      sourceDocName: initial?.sourceDocName,
      confidence: initial?.confidence,
      createdAt: initial?.createdAt ?? now,
      updatedAt: now,
    };
    onSave(q);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title || 'Edit question'}>
      <form className="modal" onSubmit={handleSave}>
        <div className="modal-header">
          <h2>{title || (initial?.id ? 'Edit Question' : 'Add New Question')}</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="form-grid-3">
            <div className="field">
              <label className="field-label" htmlFor="qe-type">Question Type</label>
              <select
                id="qe-type"
                className="select"
                value={type}
                onChange={(e) => setType(e.target.value as QuestionType)}
              >
                {QUESTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {QUESTION_TYPE_LABELS[t].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="qe-marks">Marks</label>
              <input
                id="qe-marks"
                type="number"
                step="0.5"
                min="0"
                max="100"
                className="input"
                value={marks}
                onChange={(e) => setMarks(parseFloat(e.target.value) || 0)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="qe-lang">Language</label>
              <select
                id="qe-lang"
                className="select"
                value={language}
                onChange={(e) => {
                  setAutoLang(false);
                  setLanguage(e.target.value as ContentLanguage);
                }}
              >
                <option value="en">English</option>
                <option value="bn">Bengali (বাংলা)</option>
                <option value="mixed">Mixed (বাংলা + EN)</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="qe-stem">Question Text</label>
            <textarea
              id="qe-stem"
              className="textarea"
              rows={3}
              required
              placeholder="Write or paste question text in English, বাংলা, or both…"
              value={text}
              onChange={(e) => handleTextChange(e.target.value)}
            />
          </div>

          {type === 'mcq' && (
            <div className="field">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                <span className="field-label">MCQ Options (independent fields)</span>
                <div className="segmented">
                  <button
                    type="button"
                    className={`segmented-btn ${optionScript === 'latin' ? 'active' : ''}`}
                    onClick={() => handleOptionScriptToggle('latin')}
                  >
                    A, B, C, D
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${optionScript === 'bengali' ? 'active' : ''}`}
                    onClick={() => handleOptionScriptToggle('bengali')}
                  >
                    ক, খ, গ, ঘ
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {options.map((opt) => (
                  <div key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        width: 28,
                        textAlign: 'center',
                        fontWeight: 700,
                        color: 'var(--accent)',
                        fontSize: 13,
                      }}
                    >
                      {opt.label}.
                    </span>
                    <input
                      className="input"
                      placeholder={`Option ${opt.label}`}
                      value={opt.text}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((o) => (o.id === opt.id ? { ...o, text: e.target.value } : o))
                        )
                      }
                    />
                    <button
                      type="button"
                      className={`btn btn-sm ${opt.isCorrect ? 'btn-success' : ''}`}
                      title="Mark as answer key"
                      onClick={() =>
                        setOptions((prev) =>
                          prev.map((o) => ({
                            ...o,
                            isCorrect: o.id === opt.id ? !o.isCorrect : false,
                          }))
                        )
                      }
                    >
                      <Check size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label="Remove option"
                      onClick={() => handleRemoveOption(opt.id)}
                      disabled={options.length <= 2}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 6 }}>
                <button type="button" className="btn btn-sm" onClick={handleAddOption}>
                  <Plus size={14} /> Add Option
                </button>
              </div>
            </div>
          )}

          {type === 'multi_part' && (
            <div className="field">
              <span className="field-label">Sub-questions / Sub-parts</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {subQuestions.map((sub, idx) => (
                  <div key={sub.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input
                      className="input"
                      style={{ width: 68 }}
                      value={sub.label}
                      onChange={(e) =>
                        setSubQuestions((prev) =>
                          prev.map((s) => (s.id === sub.id ? { ...s, label: e.target.value } : s))
                        )
                      }
                    />
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      placeholder={`Sub-question ${idx + 1}`}
                      value={sub.text}
                      onChange={(e) =>
                        setSubQuestions((prev) =>
                          prev.map((s) => (s.id === sub.id ? { ...s, text: e.target.value } : s))
                        )
                      }
                    />
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      className="input"
                      style={{ width: 72 }}
                      title="Sub-part marks"
                      value={sub.marks}
                      onChange={(e) =>
                        setSubQuestions((prev) =>
                          prev.map((s) =>
                            s.id === sub.id ? { ...s, marks: parseFloat(e.target.value) || 0 } : s
                          )
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => setSubQuestions((prev) => prev.filter((s) => s.id !== sub.id))}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const nextLetter = String.fromCharCode(97 + subQuestions.length);
                    setSubQuestions((prev) => [
                      ...prev,
                      { id: createId('sub'), label: `(${nextLetter})`, text: '', marks: 2 },
                    ]);
                  }}
                >
                  <Plus size={14} /> Add Sub-question
                </button>
              </div>
            </div>
          )}

          {type === 'match' && (
            <div className="field">
              <span className="field-label">Match the Following Pairs (Column A / Column B)</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {matchPairs.map((pair) => (
                  <div key={pair.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input
                      className="input"
                      placeholder="Column A item"
                      value={pair.left}
                      onChange={(e) =>
                        setMatchPairs((prev) =>
                          prev.map((p) => (p.id === pair.id ? { ...p, left: e.target.value } : p))
                        )
                      }
                    />
                    <span style={{ color: 'var(--ink-muted)' }}>—</span>
                    <input
                      className="input"
                      placeholder="Column B item"
                      value={pair.right}
                      onChange={(e) =>
                        setMatchPairs((prev) =>
                          prev.map((p) => (p.id === pair.id ? { ...p, right: e.target.value } : p))
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => setMatchPairs((prev) => prev.filter((p) => p.id !== pair.id))}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    setMatchPairs((prev) => [...prev, { id: createId('pair'), left: '', right: '' }])
                  }
                >
                  <Plus size={14} /> Add Pair
                </button>
              </div>
            </div>
          )}

          <div className="form-grid-3">
            <div className="field">
              <label className="field-label" htmlFor="qe-subject">Subject (optional)</label>
              <input
                id="qe-subject"
                className="input"
                placeholder="e.g. Physics"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="qe-chapter">Section / Chapter</label>
              <input
                id="qe-chapter"
                className="input"
                placeholder="e.g. Chapter 2"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="qe-tags">Tags (comma separated)</label>
              <input
                id="qe-tags"
                className="input"
                placeholder="term-1, easy"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="qe-note">Answer Key / Teacher Note (not printed on paper)</label>
            <textarea
              id="qe-note"
              className="textarea"
              rows={2}
              style={{ fontFamily: 'var(--font-sans-bn)', lineHeight: 1.45 }}
              placeholder="Optional reference answer or marking hint (shown on the Answer Sheet tab)"
              value={answerNote}
              onChange={(e) => setAnswerNote(e.target.value)}
            />
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button id="qe-save-btn" type="submit" className="btn btn-primary">
            Save Question
          </button>
        </div>
      </form>
    </div>
  );
}
