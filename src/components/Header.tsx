'use client';

import React from 'react';
import { Subject } from '../lib/types';
import { Clock, LayoutGrid, ShieldAlert } from 'lucide-react';
import { cn } from '../lib/utils';

export interface SectionTabInfo {
  label: string; // e.g., 'Section A (MCQ)'
  count: number;
  firstIndexInSubject: number;
  active: boolean;
}

interface HeaderProps {
  examTitle: string;
  examSubtitle?: string;
  subjects: Subject[];
  currentSubject: Subject;
  onSubjectChange: (subject: Subject) => void;
  sections?: SectionTabInfo[];
  onSectionJump?: (indexInSubject: number) => void;
  timeRemaining: number;
  instituteName?: string;
  instituteLogo?: string | null;
  primaryColor?: string;
  studentName?: string;
  rollNumber?: string;
  tabSwitchCount?: number;
  onOpenPalette?: () => void;
}

function formatTime(seconds: number) {
  const sTotal = Math.max(0, Math.floor(seconds));
  const h = Math.floor(sTotal / 3600);
  const m = Math.floor((sTotal % 3600) / 60);
  const s = sTotal % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function Header({
  examTitle,
  subjects,
  currentSubject,
  onSubjectChange,
  sections = [],
  onSectionJump,
  timeRemaining,
  instituteName,
  instituteLogo,
  studentName = 'Candidate',
  rollNumber,
  tabSwitchCount = 0,
  onOpenPalette,
}: HeaderProps) {
  const isLowTime = timeRemaining < 300; // flash red only under 5 minutes

  return (
    <header className="shrink-0 z-20 select-none">
      {/* Authentic NTA Top Bar (#1e293b / #2c3e50) */}
      <div className="bg-[#1e293b] text-white px-3 md:px-5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-700">
        <div className="flex items-center gap-2.5 min-w-0">
          {instituteLogo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={instituteLogo}
              alt={instituteName || 'Institute'}
              className="w-7 h-7 rounded bg-white object-contain p-0.5 shrink-0"
            />
          )}
          <div className="min-w-0">
            <h1 className="text-xs md:text-sm font-bold text-white leading-tight truncate max-w-[200px] sm:max-w-md md:max-w-lg">
              {examTitle}
            </h1>
            {instituteName && (
              <p className="text-[10px] text-slate-300 leading-tight truncate">
                {instituteName}
              </p>
            )}
          </div>
        </div>

        {/* Right: Tab-switch badge + Mobile Palette Button */}
        <div className="flex items-center gap-2">
          {tabSwitchCount > 0 && (
            <span
              className="inline-flex items-center gap-1 bg-amber-900/60 border border-amber-500/70 text-amber-200 px-2 py-0.5 rounded text-[11px] font-bold"
              title="Tab switches recorded"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Tab switches: {tabSwitchCount}
            </span>
          )}
          {onOpenPalette && (
            <button
              type="button"
              onClick={onOpenPalette}
              className="lg:hidden inline-flex items-center gap-1.5 bg-slate-700 hover:bg-slate-600 border border-slate-500 text-white px-2.5 py-1 rounded text-xs font-semibold"
              aria-label="Open question palette"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Palette
            </button>
          )}
        </div>
      </div>

      {/* Candidate Info Strip + Remaining Time */}
      <div className="bg-[#f8fafc] border-b border-slate-300 px-3 md:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-800">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-0.5">
          <span>
            <span className="text-slate-500">Candidate Name:</span>{' '}
            <strong className="font-bold text-slate-900">{studentName}</strong>
          </span>
          {rollNumber && (
            <span>
              <span className="text-slate-500">Roll No:</span>{' '}
              <strong className="font-mono font-bold text-slate-900">{rollNumber}</strong>
            </span>
          )}
          <span className="hidden sm:inline">
            <span className="text-slate-500">Subject:</span>{' '}
            <strong className="font-bold text-[#1d4ed8]">{currentSubject}</strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-600">Remaining Time:</span>
          <div
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-mono font-bold text-sm tabular-nums border',
              isLowTime
                ? 'bg-red-600 border-red-700 text-white animate-pulse'
                : 'bg-[#0284c7] border-[#0369a1] text-white'
            )}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>{formatTime(timeRemaining)}</span>
          </div>
        </div>
      </div>

      {/* Horizontal Subject Tabs + Section Pills */}
      <div className="bg-[#e2e8f0] border-b border-slate-300 px-2 md:px-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-1">
          {subjects.map((subject) => {
            const active = currentSubject === subject;
            return (
              <button
                key={subject}
                type="button"
                onClick={() => onSubjectChange(subject)}
                className={cn(
                  'px-3.5 md:px-4 py-1.5 text-xs font-bold rounded-t border transition-colors whitespace-nowrap cursor-pointer',
                  active
                    ? 'bg-[#2563eb] text-white border-[#1d4ed8]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                )}
              >
                {subject}
              </button>
            );
          })}
        </div>

        {sections.length > 1 && onSectionJump && (
          <div className="flex items-center gap-1.5 py-1 overflow-x-auto no-scrollbar">
            {sections.map((sec) => (
              <button
                key={sec.label}
                type="button"
                onClick={() => onSectionJump(sec.firstIndexInSubject)}
                className={cn(
                  'px-2.5 py-1 rounded text-[11px] font-bold border transition-colors whitespace-nowrap cursor-pointer',
                  sec.active
                    ? 'bg-slate-800 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                )}
              >
                {sec.label} ({sec.count})
              </button>
            ))}
          </div>
        )}
      </div>
    </header>
  );
}
