'use client';

import React from 'react';
import { X, ChevronLeft, ChevronRight, User } from 'lucide-react';
import { Question, QuestionStatus } from '../lib/types';
import { cn } from '../lib/utils';

interface QuestionPaletteProps {
  questions: Question[];
  currentQuestionIndex: number;
  onQuestionSelect: (index: number) => void;
  questionStatus: Record<string, QuestionStatus>;
  subjectName?: string;
  studentName?: string;
  rollNumber?: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

export function getNtaShapeClass(status: QuestionStatus): string {
  switch (status) {
    case 'answered':
      return 'nta-shape-answered';
    case 'unanswered':
      return 'nta-shape-not-answered';
    case 'review':
      return 'nta-shape-review';
    case 'answered_and_review':
      return 'nta-shape-answered-review';
    case 'not_visited':
    default:
      return 'nta-shape-not-visited';
  }
}

export function NtaStatusBadge({
  status,
  count,
  size = 'md',
}: {
  status: QuestionStatus;
  count: number | string;
  size?: 'sm' | 'md' | 'fluid';
}) {
  const dim =
    size === 'fluid'
      ? 'w-full h-full text-xs'
      : size === 'sm'
      ? 'w-7 h-7 text-[11px]'
      : 'w-9 h-9 text-xs';
  return (
    <div className={cn('relative inline-flex shrink-0', size === 'fluid' && 'w-full h-full')}>
      <div
        className={cn(
          dim,
          'font-bold flex items-center justify-center select-none',
          getNtaShapeClass(status)
        )}
      >
        {count}
      </div>
      {status === 'answered_and_review' && (
        <span
          className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-[#16a34a] border border-white rounded-full flex items-center justify-center text-[7px] text-white font-black leading-none"
          aria-hidden="true"
        >
          ✓
        </span>
      )}
    </div>
  );
}

export function QuestionPalette({
  questions,
  currentQuestionIndex,
  onQuestionSelect,
  questionStatus,
  subjectName,
  studentName = 'Candidate',
  rollNumber,
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onMobileClose,
}: QuestionPaletteProps) {
  const stats = {
    not_visited: 0,
    unanswered: 0,
    answered: 0,
    review: 0,
    answered_and_review: 0,
  };

  questions.forEach((q) => {
    const st = questionStatus[q.id] ?? 'not_visited';
    stats[st]++;
  });

  const handleSelect = (idx: number) => {
    onQuestionSelect(idx);
    onMobileClose?.();
  };

  const panelContent = (
    <div className="w-[272px] xl:w-[296px] max-w-[90vw] shrink-0 h-full bg-[#f8fafc] border-l border-slate-200 flex flex-col overflow-hidden select-none">
      {/* Mobile Header */}
      {onMobileClose && (
        <div className="lg:hidden flex items-center justify-between px-3 py-2.5 bg-[#1e293b] text-white shrink-0">
          <span className="font-bold text-xs uppercase tracking-wider">Question Palette</span>
          <button
            type="button"
            onClick={onMobileClose}
            className="p-1 rounded hover:bg-slate-700"
            aria-label="Close palette"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Compact Candidate Mini-Card */}
      <div className="px-3 py-2.5 bg-white border-b border-slate-200 flex items-center gap-2.5 shrink-0">
        <div className="w-9 h-9 rounded bg-slate-200 border border-slate-300 flex items-center justify-center shrink-0 text-slate-600">
          <User className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-slate-900 truncate">{studentName}</p>
          <p className="text-[11px] font-mono text-slate-600 truncate">
            {rollNumber || 'Demo Candidate'}
          </p>
        </div>
      </div>

      {/* Exact NTA 5-State Legend */}
      <div className="px-3 py-2.5 bg-white border-b border-slate-200 shrink-0 space-y-2">
        <div className="grid grid-cols-2 gap-x-2 gap-y-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <NtaStatusBadge status="not_visited" count={stats.not_visited} size="sm" />
            <span className="text-[11px] text-slate-700 leading-tight min-w-0 break-words">
              Not Visited
            </span>
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            <NtaStatusBadge status="unanswered" count={stats.unanswered} size="sm" />
            <span className="text-[11px] text-slate-700 leading-tight min-w-0 break-words">
              Not Answered
            </span>
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            <NtaStatusBadge status="answered" count={stats.answered} size="sm" />
            <span className="text-[11px] text-slate-700 leading-tight min-w-0 break-words">
              Answered
            </span>
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            <NtaStatusBadge status="review" count={stats.review} size="sm" />
            <span className="text-[11px] text-slate-700 leading-tight min-w-0 break-words">
              Marked for Review
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1.5 border-t border-slate-100 min-w-0">
          <NtaStatusBadge
            status="answered_and_review"
            count={stats.answered_and_review}
            size="sm"
          />
          <span className="text-[10.5px] text-slate-700 leading-tight min-w-0 break-words">
            Answered &amp; Marked for Review{' '}
            <em className="text-slate-500 block text-[9.5px]">
              (will be considered for evaluation)
            </em>
          </span>
        </div>
      </div>

      {/* Active Section Banner */}
      <div className="bg-[#0284c7] text-white px-3 py-1.5 text-xs font-bold shrink-0 truncate">
        {subjectName ? `${subjectName}` : 'Questions'} ({questions.length})
      </div>

      {/* 5-Column Question Number Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 bg-[#e0f2fe]/35 thin-scrollbar">
        <p className="text-[11px] font-bold text-slate-700 mb-2">Choose a Question</p>
        <div className="grid grid-cols-5 gap-1.5 w-full">
          {questions.map((q, idx) => {
            const status = questionStatus[q.id] ?? 'not_visited';
            const isActive = currentQuestionIndex === idx;

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => handleSelect(idx)}
                title={`Q${q.questionNumber} (${q.questionType === 'NUMERICAL' ? 'Numerical' : 'MCQ'}) — ${status.replace(/_/g, ' ')}`}
                className={cn(
                  'relative w-full aspect-square max-w-[42px] mx-auto text-xs rounded-sm transition-transform cursor-pointer focus:outline-none',
                  isActive && 'ring-2 ring-offset-1 ring-slate-900 scale-105'
                )}
              >
                <NtaStatusBadge status={status} count={q.questionNumber} size="fluid" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Sidebar with Chevron Handle */}
      <aside className="hidden lg:flex h-full shrink-0 relative">
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand Question Palette' : 'Collapse Question Palette'}
            aria-label={collapsed ? 'Expand Question Palette' : 'Collapse Question Palette'}
            className="absolute -left-5 top-1/2 -translate-y-1/2 z-10 w-5 h-12 bg-[#1e293b] hover:bg-[#0f172a] text-white rounded-l flex items-center justify-center border border-r-0 border-slate-600 shadow cursor-pointer"
          >
            {collapsed ? (
              <ChevronLeft className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>
        )}
        {!collapsed && panelContent}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-slate-900/60 flex justify-end"
          onClick={onMobileClose}
        >
          <div className="h-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            {panelContent}
          </div>
        </div>
      )}
    </>
  );
}
