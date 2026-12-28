'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, XCircle, Clock, ShieldAlert } from 'lucide-react';

interface SubmitModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  timeRemaining?: number;
  tabSwitchCount?: number;
  submitting?: boolean;
  stats: {
    total: number;
    answered: number;
    unanswered: number;
    review: number;
    notVisited: number;
  };
}

function formatTime(seconds: number) {
  const sTotal = Math.max(0, Math.floor(seconds));
  const h = Math.floor(sTotal / 3600);
  const m = Math.floor((sTotal % 3600) / 60);
  const s = sTotal % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function SubmitModal({
  isOpen,
  onClose,
  onConfirm,
  timeRemaining,
  tabSwitchCount = 0,
  submitting = false,
  stats,
}: SubmitModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm"
      onClick={submitting ? undefined : onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-indigo-600 to-indigo-800 px-8 py-6 text-center text-white">
          <div className="mx-auto w-14 h-14 bg-white/15 rounded-full flex items-center justify-center mb-3 backdrop-blur-md">
            <AlertTriangle className="w-7 h-7 text-white" />
          </div>
          <h2 className="text-2xl font-black">Submit Test?</h2>
          <p className="text-indigo-200 text-sm mt-1 max-w-xs mx-auto">
            Once submitted, you cannot change your answers.
          </p>
        </div>

        <div className="px-8 py-6">
          {typeof timeRemaining === 'number' && (
            <div className="mb-4 flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm">
              <span className="inline-flex items-center gap-1.5 text-slate-600 font-semibold">
                <Clock className="w-4 h-4 text-indigo-600" />
                Time Remaining
              </span>
              <span className="font-mono font-black text-slate-800">
                {formatTime(timeRemaining)}
              </span>
            </div>
          )}

          {tabSwitchCount > 0 && (
            <div className="mb-4 flex items-center justify-between bg-amber-50 border border-amber-200 rounded-xl px-4 py-2 text-xs text-amber-800 font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-amber-600" />
                Tab switches recorded
              </span>
              <span className="font-black">{tabSwitchCount}</span>
            </div>
          )}

          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
            Exam Summary
          </p>
          <div className="space-y-2">
            {[
              { label: 'Total Questions', value: stats.total, icon: null, color: 'text-slate-800' },
              {
                label: 'Answered',
                value: stats.answered,
                icon: <CheckCircle2 className="w-4 h-4 text-green-500" />,
                color: 'text-green-600',
              },
              {
                label: 'Not Answered',
                value: stats.unanswered,
                icon: <XCircle className="w-4 h-4 text-red-400" />,
                color: 'text-red-500',
              },
              {
                label: 'Marked for Review',
                value: stats.review,
                icon: (
                  <span className="w-4 h-4 rounded bg-violet-500 text-white text-[10px] flex items-center justify-center font-black">
                    M
                  </span>
                ),
                color: 'text-violet-600',
              },
              {
                label: 'Not Visited',
                value: stats.notVisited,
                icon: <span className="w-4 h-4 rounded bg-slate-300 inline-block" />,
                color: 'text-slate-500',
              },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0"
              >
                <div className="flex items-center gap-2 text-sm text-slate-600">
                  {row.icon}
                  {row.label}
                </div>
                <span className={`font-black text-base ${row.color}`}>{row.value}</span>
              </div>
            ))}
          </div>

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="flex-1 py-3 border-2 border-slate-200 text-slate-700 font-bold rounded-xl hover:bg-slate-50 hover:border-slate-300 transition-colors text-sm disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onConfirm}
              className="flex-1 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-md transition-all text-sm disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Confirm & Submit'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
