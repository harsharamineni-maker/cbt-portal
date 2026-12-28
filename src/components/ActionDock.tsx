'use client';

import React from 'react';

interface ActionDockProps {
  onSaveAndNext: () => void;
  onClearResponse: () => void;
  onSaveAndMarkForReview: () => void;
  onMarkForReviewAndNext: () => void;
  onBack: () => void;
  onNext: () => void;
  onSubmitTest: () => void;
  canGoBack: boolean;
  canGoNext: boolean;
}

export function ActionDock({
  onSaveAndNext,
  onClearResponse,
  onSaveAndMarkForReview,
  onMarkForReviewAndNext,
  onBack,
  onNext,
  onSubmitTest,
  canGoBack,
  canGoNext,
}: ActionDockProps) {
  return (
    <div className="shrink-0 bg-[#f8fafc] border-t border-slate-300 px-3 md:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 select-none">
      {/* Authentic NTA Action Buttons */}
      <div className="flex flex-wrap items-center gap-1.5 md:gap-2">
        <button
          type="button"
          onClick={onSaveAndNext}
          className="px-3 md:px-4 py-2 bg-[#16a34a] hover:bg-[#15803d] active:bg-[#166534] text-white rounded text-xs font-bold uppercase tracking-wide border border-[#15803d] cursor-pointer transition-colors"
        >
          Save &amp; Next
        </button>

        <button
          type="button"
          onClick={onClearResponse}
          className="px-3 md:px-4 py-2 bg-white hover:bg-slate-100 active:bg-slate-200 text-slate-800 rounded text-xs font-bold uppercase tracking-wide border border-slate-400 cursor-pointer transition-colors"
        >
          Clear
        </button>

        <button
          type="button"
          onClick={onSaveAndMarkForReview}
          className="px-3 md:px-4 py-2 bg-[#d97706] hover:bg-[#b45309] active:bg-[#92400e] text-white rounded text-xs font-bold uppercase tracking-wide border border-[#b45309] cursor-pointer transition-colors"
        >
          <span className="hidden sm:inline">Save &amp; Mark for Review</span>
          <span className="sm:hidden">Save &amp; Review</span>
        </button>

        <button
          type="button"
          onClick={onMarkForReviewAndNext}
          className="px-3 md:px-4 py-2 bg-[#2563eb] hover:bg-[#1d4ed8] active:bg-[#1e40af] text-white rounded text-xs font-bold uppercase tracking-wide border border-[#1d4ed8] cursor-pointer transition-colors"
        >
          <span className="hidden sm:inline">Mark for Review &amp; Next</span>
          <span className="sm:hidden">Review &amp; Next</span>
        </button>
      </div>

      {/* Quick Steppers + Submit */}
      <div className="flex items-center gap-1.5 md:gap-2 ml-auto">
        <button
          type="button"
          disabled={!canGoBack}
          onClick={onBack}
          className="px-2.5 md:px-3 py-2 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-slate-800 rounded text-xs font-bold border border-slate-300 cursor-pointer transition-colors"
        >
          &laquo; Back
        </button>
        <button
          type="button"
          disabled={!canGoNext}
          onClick={onNext}
          className="px-2.5 md:px-3 py-2 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-slate-800 rounded text-xs font-bold border border-slate-300 cursor-pointer transition-colors"
        >
          Next &raquo;
        </button>
        <button
          type="button"
          onClick={onSubmitTest}
          className="ml-1 px-4 md:px-5 py-2 bg-[#0284c7] hover:bg-[#0369a1] active:bg-[#075985] text-white rounded text-xs font-bold uppercase tracking-wide border border-[#0369a1] shadow-xs cursor-pointer transition-colors"
        >
          Submit
        </button>
      </div>
    </div>
  );
}
