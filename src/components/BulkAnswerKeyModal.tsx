'use client';

import React, { useMemo, useState } from 'react';
import { X, KeyRound, CheckCircle2, AlertTriangle } from 'lucide-react';
import { parseBulkAnswerKey } from '@/lib/answerKeyParser';
import { Subject } from '@/lib/types';

interface BulkAnswerKeyModalProps {
  isOpen: boolean;
  subjects: Subject[];
  totalQuestions: number;
  onClose: () => void;
  onApply: (
    answerMap: Record<number, string>,
    options: { mode: 'global' | 'per_subject'; subjectFilter?: string }
  ) => void;
}

export function BulkAnswerKeyModal({
  isOpen,
  subjects,
  totalQuestions,
  onClose,
  onApply,
}: BulkAnswerKeyModalProps) {
  const [rawText, setRawText] = useState('');
  const [mode, setMode] = useState<'global' | 'per_subject'>('global');
  const [subjectFilter, setSubjectFilter] = useState<string>(subjects[0] || '');

  const parsed = useMemo(() => parseBulkAnswerKey(rawText), [rawText]);

  if (!isOpen) return null;

  const handleApply = () => {
    if (parsed.parsedCount === 0) return;
    onApply(parsed.map, {
      mode,
      subjectFilter: mode === 'per_subject' ? subjectFilter : undefined,
    });
    setRawText('');
    onClose();
  };

  const previewEntries = Object.entries(parsed.map).slice(0, 24);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F1D3A]/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="inst-card rounded-2xl w-full max-w-xl overflow-hidden bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 bg-[#0F1D3A] border-b-2 border-[#C89D46] text-white">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/10 border border-[#C89D46]/50 flex items-center justify-center">
              <KeyRound className="w-4 h-4 text-[#E6C77A]" />
            </div>
            <div>
              <h2 className="font-semibold text-sm">Bulk Paste Answer Key</h2>
              <p className="text-[11px] text-white/70 font-mono">
                1-A, 2-C, 21-15, 22-2.5, 23--4
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 bg-white">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#525B70]">
              Mode:
            </span>
            <div className="inline-flex rounded-lg border border-[#E5DFD3] p-0.5 bg-[#F3EFE6] text-xs font-semibold">
              <button
                type="button"
                onClick={() => setMode('global')}
                className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                  mode === 'global'
                    ? 'bg-[#0F1D3A] text-white'
                    : 'text-[#525B70] hover:text-[#0F1D3A]'
                }`}
              >
                Global (1–{totalQuestions})
              </button>
              <button
                type="button"
                onClick={() => setMode('per_subject')}
                className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                  mode === 'per_subject'
                    ? 'bg-[#0F1D3A] text-white'
                    : 'text-[#525B70] hover:text-[#0F1D3A]'
                }`}
              >
                Per Subject
              </button>
            </div>

            {mode === 'per_subject' && (
              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="text-xs font-semibold border border-[#E5DFD3] rounded-lg px-3 py-1 bg-[#FAF8F4] text-[#0F1D3A] focus:outline-none focus:border-[#0F1D3A]"
              >
                {subjects.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            )}
          </div>

          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`Paste mixed MCQ + Numerical key:\n1-A, 2-C, 3-B, ..., 21-15, 22-2.5, 23--4`}
            className="w-full rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] focus:bg-white px-4 py-3 text-sm font-mono text-[#0F1D3A] placeholder:text-[#525B70]/50 focus:outline-none focus:border-[#0F1D3A]"
          />

          {rawText.trim() && (
            <div className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                {parsed.parsedCount > 0 ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D]">
                    <CheckCircle2 className="w-4 h-4" />
                    Parsed {parsed.parsedCount} ({parsed.mcqCount} MCQ, {parsed.numericalCount} Numerical)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                    <AlertTriangle className="w-4 h-4" />
                    No valid answers detected yet
                  </span>
                )}
              </div>

              {previewEntries.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {previewEntries.map(([qNum, val]) => (
                    <span
                      key={qNum}
                      className="text-[11px] font-mono tabular-nums font-semibold px-2 py-0.5 rounded bg-white border border-[#E5DFD3] text-[#0F1D3A]"
                    >
                      {qNum}:{val}
                    </span>
                  ))}
                  {Object.keys(parsed.map).length > 24 && (
                    <span className="text-[11px] font-mono text-[#525B70] px-1 py-0.5">
                      +{Object.keys(parsed.map).length - 24} more
                    </span>
                  )}
                </div>
              )}

              {parsed.warnings.map((w, i) => (
                <p key={i} className="text-[11px] text-amber-800">
                  • {w}
                </p>
              ))}
            </div>
          )}

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="inst-outline-btn flex-1 py-2.5 rounded-lg text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={parsed.parsedCount === 0}
              onClick={handleApply}
              className="inst-navy-btn flex-1 py-2.5 disabled:opacity-40 rounded-lg text-xs font-semibold cursor-pointer"
            >
              Apply {parsed.parsedCount > 0 ? `${parsed.parsedCount} Keys` : 'Keys'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
