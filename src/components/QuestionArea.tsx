'use client';

import React, { useRef, useState } from 'react';
import { MarkingScheme, OptionId, Question, Segment } from '../lib/types';
import { getQuestionType, getWrongPenalty } from '../lib/scoring';
import { NumericKeypad } from './NumericKeypad';
import { cn } from '../lib/utils';
import { InlineMath, BlockMath } from 'react-katex';
import { ImageIcon, ZoomIn, X, ArrowDown } from 'lucide-react';

interface QuestionAreaProps {
  question: Question;
  displayQuestionNumber?: number;
  selectedOptionId?: string;
  onOptionSelect: (optionId: string) => void;
  markingScheme?: MarkingScheme;
}

function RenderOptionText({ text, isLatex }: { text: string; isLatex?: boolean }) {
  if (!text) return null;

  if (!isLatex) {
    return <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{text}</span>;
  }

  return (
    <span className="align-middle">
      <InlineMath
        math={text}
        renderError={() => <span style={{ whiteSpace: 'pre-wrap' }}>{text}</span>}
      />
    </span>
  );
}

function RenderSegments({ segments }: { segments: Segment[] }) {
  return (
    <span className="leading-relaxed">
      {segments.map((seg, i) => {
        if (seg.type === 'math') {
          return (
            <span key={i} className="align-middle mx-0.5">
              <InlineMath
                math={seg.content}
                renderError={() => <span style={{ whiteSpace: 'pre-wrap' }}>{seg.content}</span>}
              />
            </span>
          );
        }
        return (
          <span key={i} style={{ whiteSpace: 'pre-wrap' }}>
            {seg.content}
          </span>
        );
      })}
    </span>
  );
}

function RenderQuestionBody({ question }: { question: Question }) {
  if (question.segments && question.segments.length > 0) {
    return <RenderSegments segments={question.segments} />;
  }

  if (question.isLatex && question.questionText) {
    return (
      <span className="align-middle leading-loose">
        <BlockMath
          math={question.questionText}
          renderError={() => (
            <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {question.questionText}
            </span>
          )}
        />
      </span>
    );
  }

  return (
    <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: '1.75' }}>
      {question.questionText}
    </span>
  );
}

export function QuestionArea({
  question,
  displayQuestionNumber,
  selectedOptionId,
  onOptionSelect,
  markingScheme = { correct: 4, wrong: 1, unattempted: 0 },
}: QuestionAreaProps) {
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [fontScale, setFontScale] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);

  const qType = getQuestionType(question);
  const wrongPenalty = getWrongPenalty(question, markingScheme);
  const qNumLabel = displayQuestionNumber ?? question.questionNumber;

  const handleScrollBottom = () => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-white overflow-hidden">
      {/* Fixed Question Sub-Header Bar (Authentic NTA style) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 md:px-6 py-2 border-b border-slate-300 bg-white shrink-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-sm md:text-base font-bold text-slate-900">
            Question No. {qNumLabel}
          </span>
          {question.section && (
            <span className="text-[11px] font-bold text-slate-600 bg-slate-100 border border-slate-300 px-2 py-0.5 rounded">
              {question.section}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-600 font-medium hidden sm:inline">
            Type:{' '}
            <strong className="text-slate-900">
              {qType === 'NUMERICAL' ? 'Numerical Value' : 'Multiple Choice'}
            </strong>
          </span>
          <span className="text-slate-300 hidden sm:inline">|</span>
          <span className="font-semibold text-slate-700">
            Marks:{' '}
            <strong className="text-green-700">+{markingScheme.correct}</strong>,{' '}
            <strong className={wrongPenalty > 0 ? 'text-red-700' : 'text-slate-600'}>
              {wrongPenalty > 0 ? `−${wrongPenalty}` : '0'}
            </strong>
          </span>
          <span className="text-slate-300">|</span>

          {/* Font size controls */}
          <div className="inline-flex items-center border border-slate-300 rounded overflow-hidden">
            <button
              type="button"
              onClick={() => setFontScale((s) => Math.max(0.85, +(s - 0.1).toFixed(2)))}
              className="px-2 py-0.5 text-[11px] font-bold text-slate-700 bg-slate-50 hover:bg-slate-200 cursor-pointer"
              title="Decrease font size"
            >
              A−
            </button>
            <button
              type="button"
              onClick={() => setFontScale((s) => Math.min(1.4, +(s + 0.1).toFixed(2)))}
              className="px-2 py-0.5 text-[11px] font-bold text-slate-700 bg-slate-50 hover:bg-slate-200 border-l border-slate-300 cursor-pointer"
              title="Increase font size"
            >
              A+
            </button>
          </div>

          <button
            type="button"
            onClick={handleScrollBottom}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#0284c7] bg-[#e0f2fe] hover:bg-[#bae6fd] text-[#0369a1] font-bold text-[11px] cursor-pointer"
            title="Scroll to bottom"
          >
            <ArrowDown className="w-3 h-3" />
            <span className="hidden md:inline">Bottom</span>
          </button>
        </div>
      </div>

      {/* Scrollable Clinical Question Body */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-4 md:px-6 py-4 md:py-5 bg-white text-slate-900"
        style={{ fontSize: `${fontScale}rem` }}
      >
        {/* Question Text */}
        <div className="mb-5 pb-4 border-b border-slate-200 overflow-x-auto leading-relaxed">
          <RenderQuestionBody question={question} />
        </div>

        {/* Cropped Diagram Image (preferred) */}
        {question.imageUrl ? (
          <div className="mb-6">
            <button
              type="button"
              onClick={() => setZoomImageUrl(question.imageUrl)}
              className="group relative border border-[#e2e8f0] p-2 rounded bg-white hover:border-[#2563eb] transition-colors inline-block cursor-pointer"
              title="Click to enlarge diagram"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={question.imageUrl}
                alt={question.imageDescription || 'Question diagram'}
                className="max-w-full h-auto max-h-72 object-contain"
              />
              <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 bg-slate-900/75 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded">
                <ZoomIn className="w-3 h-3" />
                Zoom
              </span>
            </button>
          </div>
        ) : (
          question.hasImage &&
          question.imageDescription && (
            <div className="mb-6 border border-slate-300 rounded bg-slate-50 overflow-hidden max-w-2xl">
              <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-200 border-b border-slate-300">
                <ImageIcon className="w-3.5 h-3.5 text-slate-700" />
                <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wide">
                  Figure / Diagram Description
                </span>
              </div>
              <div
                className="px-3.5 py-2.5 text-sm text-slate-800 leading-relaxed"
                style={{ whiteSpace: 'pre-wrap' }}
              >
                {question.imageDescription}
              </div>
            </div>
          )
        )}

        {/* Answer Area: Clinical NTA Radio Rows OR On-Screen Numeric Keypad */}
        {qType === 'NUMERICAL' || !question.options ? (
          <div className="pt-1 pb-6">
            <NumericKeypad
              value={selectedOptionId ?? ''}
              onChange={onOptionSelect}
              fontScale={fontScale}
            />
          </div>
        ) : (
          <div className="space-y-1.5 max-w-3xl pb-6">
            {question.options.map((option) => {
              const isSelected = selectedOptionId === option.id;
              const optImageUrl = question.optionImages?.[option.id as OptionId];
              return (
                <label
                  key={option.id}
                  className={cn(
                    'flex items-start gap-3 px-3 py-2.5 rounded border cursor-pointer transition-colors select-none',
                    isSelected
                      ? 'bg-[#eff6ff] border-[#93c5fd]'
                      : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200'
                  )}
                >
                  <input
                    type="radio"
                    name={`q-${question.id}`}
                    value={option.id}
                    checked={isSelected}
                    onChange={() => onOptionSelect(option.id)}
                    className="mt-1 w-4 h-4 accent-[#2563eb] shrink-0 cursor-pointer"
                  />
                  <span className="font-bold text-slate-800 shrink-0 min-w-[1.25rem]">
                    ({option.id})
                  </span>
                  <div className="flex flex-col gap-2 flex-1 min-w-0">
                    {optImageUrl && (
                      <div className="flex items-start gap-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={optImageUrl}
                          alt={`Option ${option.id} structure`}
                          className="max-h-40 w-auto object-contain bg-white p-1.5 rounded border border-slate-200"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setZoomImageUrl(optImageUrl);
                          }}
                          className="p-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                          title={`Zoom option ${option.id}`}
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    {option.text && (
                      <div className="text-slate-900 leading-relaxed overflow-x-auto">
                        <RenderOptionText text={option.text} isLatex={option.isLatex} />
                      </div>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Image Zoom Lightbox */}
      {zoomImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/80 flex items-center justify-center p-4"
          onClick={() => setZoomImageUrl(null)}
        >
          <div
            className="relative bg-white rounded-lg p-4 max-w-4xl max-h-[90vh] overflow-auto shadow-2xl border border-slate-300"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomImageUrl(null)}
              className="absolute top-3 right-3 p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
              aria-label="Close zoomed image"
            >
              <X className="w-5 h-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={zoomImageUrl}
              alt="Enlarged diagram"
              className="max-w-full max-h-[82vh] object-contain mx-auto"
            />
          </div>
        </div>
      )}
    </div>
  );
}
