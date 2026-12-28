import { useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import type { Question, QuestionType } from '../types';
import { QUESTION_TYPES, QUESTION_TYPE_LABELS } from '../types';

interface BankPickerModalProps {
  questions: Question[];
  sectionTitle: string;
  onImport: (selected: Question[]) => void;
  onClose: () => void;
}

export function BankPickerModal({
  questions,
  sectionTitle,
  onImport,
  onClose,
}: BankPickerModalProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<QuestionType | 'all'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return questions.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (!q) return true;
      const inStem = item.text.toLowerCase().includes(q);
      const inOpts = item.options.some((o) => o.text.toLowerCase().includes(q));
      const inTags = item.tags.some((t) => t.toLowerCase().includes(q));
      return inStem || inOpts || inTags;
    });
  }, [questions, search, typeFilter]);

  const toggle = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleAllVisible = () => {
    const visibleIds = filtered.map((q) => q.id);
    const allSelected = visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleConfirm = () => {
    const picked = questions.filter((q) => selectedIds.includes(q.id));
    onImport(picked);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Import from Question Bank">
      <div className="modal modal-wide">
        <div className="modal-header">
          <div>
            <h2>Import Questions into “{sectionTitle}”</h2>
            <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              Select one or more questions from your Question Bank.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <div className="search-wrap" style={{ flex: 1 }}>
              <Search size={15} />
              <input
                className="input"
                placeholder="Search questions or MCQ options…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="select"
              style={{ width: 200 }}
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as QuestionType | 'all')}
            >
              <option value="all">All Types ({questions.length})</option>
              {QUESTION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {QUESTION_TYPE_LABELS[t].label}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-sm" onClick={toggleAllVisible}>
              Toggle Visible
            </button>
          </div>

          {filtered.length === 0 ? (
            <div className="empty-state" style={{ padding: '28px 16px' }}>
              <h3>No matching questions</h3>
              <p>Extract questions in OCR Studio or add them manually in the Question Bank first.</p>
            </div>
          ) : (
            <div className="question-list">
              {filtered.map((q) => {
                const checked = selectedIds.includes(q.id);
                return (
                  <label
                    key={q.id}
                    className={`q-card ${checked ? 'selected' : ''}`}
                    style={{ cursor: 'pointer', padding: '11px 14px' }}
                  >
                    <input
                      type="checkbox"
                      className="q-check"
                      checked={checked}
                      onChange={() => toggle(q.id)}
                    />
                    <div className="q-body">
                      <div className="q-meta-row" style={{ marginBottom: 4 }}>
                        <span className="badge badge-accent">{QUESTION_TYPE_LABELS[q.type].short}</span>
                        <span className="badge">{q.marks} {q.marks === 1 ? 'mark' : 'marks'}</span>
                        <span className="badge">{q.language.toUpperCase()}</span>
                      </div>
                      <div className="q-stem" style={{ fontSize: 13.5 }}>{q.text}</div>
                      {q.options.length > 0 && (
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 4 }}>
                          {q.options.map((o) => `${o.label}. ${o.text}`).join('  ·  ')}
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ marginRight: 'auto', fontSize: 13, color: 'var(--ink-secondary)' }}>
            {selectedIds.length} selected
          </span>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={selectedIds.length === 0}
            onClick={handleConfirm}
          >
            <Plus size={15} />
            Add {selectedIds.length || ''} Question{selectedIds.length === 1 ? '' : 's'}
          </button>
        </div>
      </div>
    </div>
  );
}
