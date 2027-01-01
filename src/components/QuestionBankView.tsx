import { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Database,
  Download,
  FilePlus2,
  Pencil,
  Plus,
  ScanText,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ContentLanguage, Question, QuestionType } from '../types';
import { QUESTION_TYPES, QUESTION_TYPE_LABELS } from '../types';
import { exportBankAsJSON } from '../utils/storage';
import { createId, formatOptionBadge } from '../utils/textHelpers';
import { QuestionEditorModal } from './QuestionEditorModal';
import { QuestionStem } from './QuestionStem';

interface QuestionBankViewProps {
  questions: Question[];
  onChangeQuestions: (next: Question[]) => void;
  onAddToActivePaper: (selected: Question[]) => void;
  onGoToOCR: () => void;
  notify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function QuestionBankView({
  questions,
  onChangeQuestions,
  onAddToActivePaper,
  onGoToOCR,
  notify,
}: QuestionBankViewProps) {
  const importRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<QuestionType | 'all'>('all');
  const [langFilter, setLangFilter] = useState<ContentLanguage | 'all'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [editing, setEditing] = useState<Partial<Question> | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return questions.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (langFilter !== 'all' && item.language !== langFilter) return false;
      if (!q) return true;
      return (
        item.text.toLowerCase().includes(q) ||
        item.options.some((o) => o.text.toLowerCase().includes(q)) ||
        (item.subject ?? '').toLowerCase().includes(q) ||
        (item.chapter ?? '').toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [questions, search, typeFilter, langFilter]);

  const moveItem = (id: string, dir: -1 | 1) => {
    const idx = questions.findIndex((q) => q.id === id);
    const target = idx + dir;
    if (idx === -1 || target < 0 || target >= questions.length) return;
    const copy = [...questions];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChangeQuestions(copy);
  };

  const duplicateItem = (item: Question) => {
    const now = new Date().toISOString();
    const copy: Question = {
      ...item,
      id: createId('q'),
      options: item.options.map((o) => ({ ...o, id: createId('opt') })),
      subQuestions: item.subQuestions.map((s) => ({ ...s, id: createId('sub') })),
      matchPairs: item.matchPairs.map((p) => ({ ...p, id: createId('pair') })),
      createdAt: now,
      updatedAt: now,
    };
    const idx = questions.findIndex((q) => q.id === item.id);
    const next = [...questions];
    next.splice(idx + 1, 0, copy);
    onChangeQuestions(next);
    notify('Question duplicated.', 'info');
  };

  const deleteItem = (id: string) => {
    onChangeQuestions(questions.filter((q) => q.id !== id));
    setSelectedIds((prev) => prev.filter((x) => x !== id));
    notify('Question removed from bank.', 'info');
  };

  const handleBulkDelete = () => {
    onChangeQuestions(questions.filter((q) => !selectedIds.includes(q.id)));
    notify(`Deleted ${selectedIds.length} questions.`, 'info');
    setSelectedIds([]);
  };

  const handleBulkType = (nextType: QuestionType) => {
    onChangeQuestions(
      questions.map((q) => (selectedIds.includes(q.id) ? { ...q, type: nextType } : q))
    );
    notify(`Updated ${selectedIds.length} questions to ${QUESTION_TYPE_LABELS[nextType].short}.`, 'success');
  };

  const handleImportJSON = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const arr: Question[] = Array.isArray(parsed) ? parsed : parsed.questions;
        if (!Array.isArray(arr)) throw new Error('Invalid JSON structure.');
        const now = new Date().toISOString();
        const normalized = arr
          .filter((item) => item && typeof item.text === 'string' && item.text.trim())
          .map((item) => ({
            ...item,
            id: createId('q'),
            options: Array.isArray(item.options) ? item.options : [],
            subQuestions: Array.isArray(item.subQuestions) ? item.subQuestions : [],
            matchPairs: Array.isArray(item.matchPairs) ? item.matchPairs : [],
            tags: Array.isArray(item.tags) ? item.tags : [],
            createdAt: item.createdAt || now,
            updatedAt: now,
          }));
        onChangeQuestions([...normalized, ...questions]);
        notify(`Imported ${normalized.length} questions.`, 'success');
      } catch {
        notify('Could not parse Question Bank JSON file.', 'error');
      }
    };
    reader.readAsText(file);
  };

  const toggleSelectAllFiltered = () => {
    const ids = filtered.map((q) => q.id);
    const allIn = ids.length > 0 && ids.every((id) => selectedIds.includes(id));
    if (allIn) {
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1>Question Bank</h1>
          <p className="page-header-subtitle">
            Organise, edit, reorder, and reuse {questions.length} extracted or manually authored questions.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn"
            onClick={() => importRef.current?.click()}
          >
            <Upload size={15} />
            Import JSON
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              handleImportJSON(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={questions.length === 0}
            onClick={() => exportBankAsJSON(questions)}
          >
            <Download size={15} />
            Export JSON
          </button>
          <button
            id="bank-add-question-btn"
            type="button"
            className="btn btn-primary"
            onClick={() => setIsAdding(true)}
          >
            <Plus size={15} />
            Add Question
          </button>
        </div>
      </header>

      <div className="page-body">
        <div className="filter-bar">
          <div className="search-wrap">
            <Search size={15} />
            <input
              id="bank-search-input"
              className="input"
              placeholder="Search questions, MCQ options, chapters, or tags…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            style={{ width: 195 }}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as QuestionType | 'all')}
          >
            <option value="all">All Formats ({questions.length})</option>
            {QUESTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {QUESTION_TYPE_LABELS[t].short} ({questions.filter((q) => q.type === t).length})
              </option>
            ))}
          </select>

          <select
            className="select"
            style={{ width: 165 }}
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value as ContentLanguage | 'all')}
          >
            <option value="all">All Languages</option>
            <option value="en">English</option>
            <option value="bn">Bengali (বাংলা)</option>
            <option value="mixed">Mixed</option>
          </select>

          {filtered.length > 0 && (
            <button
              id="bank-select-all-btn"
              type="button"
              className="btn btn-sm"
              onClick={toggleSelectAllFiltered}
            >
              {filtered.every((q) => selectedIds.includes(q.id)) ? 'Deselect All' : 'Select All'}
            </button>
          )}

          {questions.length > 0 && (
            confirmDeleteAll ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <button
                  id="bank-confirm-delete-all-btn"
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    const count = selectedIds.length > 0 ? selectedIds.length : questions.length;
                    if (selectedIds.length > 0) {
                      onChangeQuestions(questions.filter((q) => !selectedIds.includes(q.id)));
                    } else {
                      onChangeQuestions([]);
                    }
                    setSelectedIds([]);
                    setConfirmDeleteAll(false);
                    notify(`Deleted ${count} question${count === 1 ? '' : 's'} from bank.`, 'info');
                  }}
                >
                  <Trash2 size={14} />
                  Confirm Delete ({selectedIds.length > 0 ? selectedIds.length : questions.length})
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setConfirmDeleteAll(false)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                id="bank-delete-all-btn"
                type="button"
                className="btn btn-sm"
                style={{ color: 'var(--danger)', borderColor: 'var(--danger-border)' }}
                onClick={() => setConfirmDeleteAll(true)}
              >
                <Trash2 size={14} />
                {selectedIds.length > 0 ? `Delete (${selectedIds.length})` : 'Delete All'}
              </button>
            )
          )}
        </div>

        {selectedIds.length > 0 && (
          <div className="bulk-bar">
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>
              {selectedIds.length} question{selectedIds.length === 1 ? '' : 's'} selected
            </span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                className="select"
                style={{ width: 160, height: 32, padding: '2px 8px', fontSize: 12.5, background: '#21333b', color: '#fff', borderColor: '#37505c' }}
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    handleBulkType(e.target.value as QuestionType);
                    e.target.value = '';
                  }
                }}
              >
                <option value="">Change type…</option>
                {QUESTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {QUESTION_TYPE_LABELS[t].short}
                  </option>
                ))}
              </select>

              <button
                id="bulk-add-to-paper-btn"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const picked = questions.filter((q) => selectedIds.includes(q.id));
                  onAddToActivePaper(picked);
                  setSelectedIds([]);
                }}
              >
                <FilePlus2 size={14} />
                Add to Active Paper
              </button>

              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={handleBulkDelete}
              >
                <Trash2 size={14} />
                Delete Selected
              </button>

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: '#cfd9de' }}
                onClick={() => setSelectedIds([])}
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {questions.length === 0 ? (
          <div className="surface">
            <div className="empty-state">
              <div className="empty-state-icon">
                <Database size={24} />
              </div>
              <h3>Your Question Bank is empty</h3>
              <p>
                Extract questions from an image in OCR Studio or add questions manually to start building reusable examination papers.
              </p>
              <div style={{ display: 'flex', gap: 10, marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button type="button" className="btn btn-primary" onClick={onGoToOCR}>
                  <ScanText size={15} />
                  Open OCR Studio
                </button>
                <button type="button" className="btn" onClick={() => setIsAdding(true)}>
                  <Plus size={15} />
                  Add Question Manually
                </button>
              </div>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="surface">
            <div className="empty-state">
              <h3>No questions match your filters</h3>
              <p>Try clearing the search query or selecting a different question format.</p>
            </div>
          </div>
        ) : (
          <div className="question-list">
            {filtered.map((q) => {
              const checked = selectedIds.includes(q.id);
              const rawIndex = questions.findIndex((item) => item.id === q.id);
              return (
                <div key={q.id} className={`q-card ${checked ? 'selected' : ''}`}>
                  <input
                    type="checkbox"
                    className="q-check"
                    checked={checked}
                    aria-label={`Select question ${rawIndex + 1}`}
                    onChange={() =>
                      setSelectedIds((prev) =>
                        prev.includes(q.id) ? prev.filter((x) => x !== q.id) : [...prev, q.id]
                      )
                    }
                  />

                  <div className="q-body">
                    <div className="q-meta-row">
                      <span className="badge badge-info">#{rawIndex + 1}</span>
                      <span className="badge badge-accent">{QUESTION_TYPE_LABELS[q.type].label}</span>
                      <span className="badge">{q.marks} {q.marks === 1 ? 'mark' : 'marks'}</span>
                      <span className="badge">{q.language === 'bn' ? 'বাংলা' : q.language === 'mixed' ? 'Mixed' : 'EN'}</span>
                      {q.subject && <span className="badge badge-warning">{q.subject}</span>}
                      {q.chapter && <span className="badge">{q.chapter}</span>}
                      {q.tags.map((tag) => (
                        <span key={tag} className="badge">#{tag}</span>
                      ))}
                    </div>

                    <QuestionStem text={q.text} variant="card" />

                    {q.options.length > 0 && (
                      <div className="q-options-grid">
                        {q.options.map((opt) => (
                          <div
                            key={opt.id}
                            className={`q-option-pill ${opt.isCorrect ? 'correct' : ''}`}
                          >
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
                            <span><strong>{s.label}</strong> {s.text}</span>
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
                      title="Move up"
                      disabled={rawIndex <= 0}
                      onClick={() => moveItem(q.id, -1)}
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      title="Move down"
                      disabled={rawIndex >= questions.length - 1}
                      onClick={() => moveItem(q.id, 1)}
                    >
                      <ArrowDown size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      title="Edit question"
                      onClick={() => setEditing(q)}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      title="Duplicate question"
                      onClick={() => duplicateItem(q)}
                    >
                      <Copy size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      title="Delete question"
                      onClick={() => deleteItem(q.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {(isAdding || editing) && (
        <QuestionEditorModal
          initial={editing}
          title={isAdding ? 'Add New Question' : 'Edit Question'}
          onSave={(saved) => {
            if (isAdding) {
              onChangeQuestions([saved, ...questions]);
              notify('Question added to bank.', 'success');
              setIsAdding(false);
            } else {
              onChangeQuestions(questions.map((q) => (q.id === saved.id ? saved : q)));
              notify('Question updated.', 'success');
              setEditing(null);
            }
          }}
          onClose={() => {
            setIsAdding(false);
            setEditing(null);
          }}
        />
      )}
    </>
  );
}
