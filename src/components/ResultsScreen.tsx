'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  MinusCircle,
  RotateCcw,
  Loader2,
  HelpCircle,
  Sparkles,
  X,
} from 'lucide-react';
import { AISummary, MarkingScheme, OptionId, Question } from '@/lib/types';
import {
  computeTestScore,
  getExpectedAnswerDisplay,
  getWrongPenalty,
  hasValidAnswerForQuestion,
  isAnswerCorrect,
  isQuestionKeyed,
} from '@/lib/scoring';
import { OPTION_IDS, normalizeQuestionForRender } from '@/lib/normalizeQuestion';

interface ResultsScreenProps {
  questions: Question[];
  userAnswers: Record<string, string>;
  examTitle: string;
  timeTaken: number;
  onRestart: () => void;
  markingScheme?: MarkingScheme;
  instituteName?: string;
  instituteLogo?: string | null;
  primaryColor?: string;
  studentName?: string;
  rollNumber?: string;
  aiSummary?: AISummary | null;
  aiLoading?: boolean;
  aiError?: string;
  onGenerateAI?: () => void;
}

function formatTime(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${h}h ${m}m ${rem}s`;
}

function GoldRadialGauge({ accuracy, size = 160 }: { accuracy: number; size?: number }) {
  const pct = Math.min(100, Math.max(0, accuracy)) / 100;
  const stroke = 11;
  const r = (size - stroke * 2) / 2;
  const circ = 2 * Math.PI * r;
  const dash = pct * circ;

  return (
    <svg width={size} height={size} className="rotate-[-90deg]">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="rgba(255,255,255,0.14)"
        strokeWidth={stroke}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="#C89D46"
        strokeWidth={stroke}
        strokeDasharray={`${dash} ${circ}`}
        strokeLinecap="round"
        style={{ transition: 'stroke-dasharray 900ms cubic-bezier(0.22, 1, 0.36, 1)' }}
      />
    </svg>
  );
}

export default function ResultsScreen({
  questions,
  userAnswers,
  examTitle,
  timeTaken,
  onRestart,
  markingScheme = { correct: 4, wrong: 1, unattempted: 0 },
  instituteName,
  instituteLogo,
  studentName,
  rollNumber,
  aiSummary,
  aiLoading,
  aiError,
  onGenerateAI,
}: ResultsScreenProps) {
  const [zoomUrl, setZoomUrl] = useState<string | null>(null);

  const { overall, subjectStats } = useMemo(() => {
    const computed = computeTestScore(questions, userAnswers, markingScheme);
    return {
      overall: {
        total: questions.length,
        gradedTotal: computed.subjectBreakdown.reduce((acc, s) => acc + s.gradedTotal, 0),
        correct: computed.correctCount,
        wrong: computed.wrongCount,
        skipped: computed.skippedCount,
        pendingKey: computed.pendingKeyCount,
        score: computed.score,
        maxScore: computed.maxScore,
        negativeMarks: computed.subjectBreakdown.reduce((acc, s) => acc + s.negativeMarks, 0),
        accuracy: computed.accuracy,
      },
      subjectStats: computed.subjectBreakdown,
    };
  }, [questions, userAnswers, markingScheme]);

  const grade =
    overall.gradedTotal === 0
      ? '—'
      : overall.accuracy >= 92
      ? 'S'
      : overall.accuracy >= 80
      ? 'A+'
      : overall.accuracy >= 65
      ? 'A'
      : overall.accuracy >= 50
      ? 'B'
      : overall.accuracy >= 35
      ? 'C'
      : 'D';

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#0F1D3A] py-8 md:py-10 px-4 md:px-8">
      <div className="max-w-5xl mx-auto space-y-7">
        {/* ── Executive Navy Scorecard Banner ── */}
        <section className="rounded-2xl overflow-hidden bg-[#0F1D3A] text-white shadow-lg border border-[#0F1D3A]">
          <div className="px-6 md:px-9 py-6 border-b border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              {instituteLogo ? (
                <div className="w-13 h-13 rounded-xl bg-white p-1 border border-[#C89D46]/60 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={instituteLogo}
                    alt={instituteName || 'Institute logo'}
                    className="w-full h-full object-contain rounded-lg"
                  />
                </div>
              ) : (
                <div className="w-12 h-12 rounded-xl bg-white/10 border border-[#C89D46]/55 flex items-center justify-center font-display font-bold text-xl text-[#E6C77A] shrink-0">
                  {(instituteName || 'M').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#E6C77A] truncate">
                  {instituteName ? `${instituteName} • Official Scorecard` : 'Official Scorecard'}
                </p>
                <h1 className="font-display text-2xl md:text-3xl font-medium text-white leading-tight mt-0.5 truncate">
                  {examTitle}
                </h1>
                <p className="font-mono text-xs text-white/70 mt-1 tabular-nums">
                  {studentName || 'Candidate'}
                  {rollNumber ? ` · ${rollNumber}` : ''}
                  {` · Time: ${formatTime(timeTaken)}`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onRestart}
              className="inline-flex items-center justify-center gap-2 bg-white hover:bg-[#FAF8F4] text-[#0F1D3A] font-semibold text-xs px-5 py-2.5 rounded-lg shrink-0 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#B58A38]" />
              Back / New Test
            </button>
          </div>

          <div className="h-[2px] inst-gold-rule" />

          <div className="px-6 md:px-9 py-7 flex flex-col md:flex-row items-center gap-8 md:gap-12">
            {/* Burnished Gold Radial Accuracy Ring */}
            <div className="relative shrink-0">
              <GoldRadialGauge accuracy={overall.accuracy} size={156} />
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-mono text-3xl font-bold tabular-nums text-[#E6C77A]">
                  {overall.accuracy}%
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/70">
                  Accuracy
                </span>
              </div>
            </div>

            <div className="flex-1 w-full grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-y-5 gap-x-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/65">
                  Score
                </p>
                <p className="font-mono text-2xl md:text-3xl font-bold tabular-nums text-white mt-1">
                  {overall.score}
                  <span className="text-xs text-white/55 font-normal">/{overall.maxScore}</span>
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/65">
                  Correct
                </p>
                <p className="font-mono text-2xl md:text-3xl font-bold tabular-nums text-emerald-300 mt-1">
                  {overall.correct}
                </p>
                <p className="font-mono text-[10.5px] text-white/65 tabular-nums">
                  +{overall.correct * markingScheme.correct} marks
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/65">
                  Wrong
                </p>
                <p className="font-mono text-2xl md:text-3xl font-bold tabular-nums text-rose-300 mt-1">
                  {overall.wrong}
                </p>
                <p className="font-mono text-[10.5px] text-white/65 tabular-nums">
                  {overall.skipped} skipped
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/65">
                  Neg. Marks
                </p>
                <p className="font-mono text-2xl md:text-3xl font-bold tabular-nums text-rose-300 mt-1">
                  {overall.negativeMarks > 0 ? `−${overall.negativeMarks}` : '0'}
                </p>
                <p className="font-mono text-[10.5px] text-white/65 tabular-nums">
                  {formatTime(timeTaken)}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/65">
                  Grade
                </p>
                <p className="font-display text-5xl font-medium italic text-[#E6C77A] leading-none mt-0.5">
                  {grade}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Pending Key Banner */}
        {overall.pendingKey > 0 && (
          <div className="bg-[#FBF6EA] border border-[#C89D46]/50 rounded-xl p-4 flex items-start gap-3">
            <HelpCircle className="w-4 h-4 text-[#B58A38] shrink-0 mt-0.5" />
            <p className="text-xs text-[#0F1D3A] leading-relaxed">
              <strong>
                {overall.pendingKey} question{overall.pendingKey > 1 ? 's' : ''}
              </strong>{' '}
              are awaiting an official answer key and were excluded from your score.
            </p>
          </div>
        )}

        {/* ── AI Weak-Topic Diagnosis Card (Gold Left Accent Bar) ── */}
        {(onGenerateAI || aiSummary || aiLoading || aiError) && (
          <section className="inst-card rounded-2xl overflow-hidden border-l-4 border-l-[#C89D46]">
            <div className="px-6 py-4 border-b border-[#E5DFD3] bg-white flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#B58A38]" />
                <div>
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#B58A38]">
                    AI Performance Intelligence
                  </p>
                  <h2 className="font-display text-2xl font-medium text-[#0F1D3A] leading-tight">
                    Weak-Topic Diagnosis
                  </h2>
                </div>
              </div>
              {!aiSummary && onGenerateAI && (
                <button
                  type="button"
                  onClick={onGenerateAI}
                  disabled={aiLoading}
                  className="inst-navy-btn inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {aiLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E6C77A]" />
                      Analyzing...
                    </>
                  ) : (
                    'Generate Diagnosis'
                  )}
                </button>
              )}
            </div>

            <div className="p-6 bg-white">
              {aiLoading && !aiSummary && (
                <div className="flex items-center gap-2.5 text-xs text-[#525B70] font-mono">
                  <Loader2 className="w-4 h-4 animate-spin text-[#B58A38]" />
                  Synthesizing topic telemetry &amp; 3-day action plan...
                </div>
              )}

              {aiError && !aiSummary && (
                <p className="text-xs text-[#BE123C] bg-rose-50 border border-rose-200 rounded-lg px-4 py-3">
                  {aiError}
                </p>
              )}

              {aiSummary ? (
                <dl className="divide-y divide-[#E5DFD3]">
                  {[
                    { label: 'Strongest Topics', text: aiSummary.strongestTopics, accent: 'text-[#15803D]' },
                    { label: 'Weakest Topics', text: aiSummary.weakestTopics, accent: 'text-[#BE123C]' },
                    { label: 'Negative Impact', text: aiSummary.negativeMarkingImpact, accent: 'text-[#B58A38]' },
                    { label: 'Time Strategy', text: aiSummary.timeStrategy, accent: 'text-[#0F1D3A]' },
                    { label: '3-Day Action Plan', text: aiSummary.actionPlan, accent: 'text-[#0F1D3A]' },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="py-3.5 first:pt-0 last:pb-0 grid grid-cols-1 sm:grid-cols-12 gap-2"
                    >
                      <dt
                        className={`sm:col-span-3 font-mono text-[10px] uppercase tracking-[0.12em] font-bold flex items-center gap-2 ${item.accent}`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                        {item.label}
                      </dt>
                      <dd className="sm:col-span-9 text-sm text-[#334155] leading-relaxed">
                        {item.text}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                !aiLoading &&
                !aiError && (
                  <p className="text-sm text-[#525B70]">
                    Generate a crisp 5-point assessment covering strongest chapters, weak areas,
                    negative-marking cost, pacing, and a 3-day action plan.
                  </p>
                )
              )}
            </div>
          </section>
        )}

        {/* ── Subject-Wise Breakdown Cards ── */}
        <section className="space-y-4">
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#B58A38]">
              Section Telemetry
            </p>
            <h2 className="font-display text-3xl font-medium text-[#0F1D3A]">
              Subject Breakdown
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {subjectStats.map((st) => {
              const pct = st.maxScore > 0 ? Math.min(1, Math.max(0, st.score) / st.maxScore) : 0;
              return (
                <div key={st.subject} className="inst-card rounded-xl p-5 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-semibold text-base text-[#0F1D3A]">{st.subject}</h3>
                    <span className="font-mono text-lg font-bold tabular-nums text-[#0F1D3A]">
                      {st.score}
                      <span className="text-xs font-normal text-[#525B70]">/{st.maxScore}</span>
                    </span>
                  </div>

                  <div className="h-2 w-full bg-[#F3EFE6] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{
                        width: `${pct * 100}%`,
                        backgroundColor: pct >= 0.6 ? '#15803D' : '#0F1D3A',
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-y-1 font-mono text-[11px] tabular-nums text-[#525B70]">
                    <span>
                      Correct: <strong className="text-[#15803D]">{st.correct}</strong>
                    </span>
                    <span className="text-right">
                      Accuracy: <strong className="text-[#0F1D3A]">{st.accuracy}%</strong>
                    </span>
                    <span>
                      Wrong: <strong className="text-[#BE123C]">{st.wrong}</strong>
                    </span>
                    <span className="text-right">
                      Neg:{' '}
                      <strong className="text-[#BE123C]">
                        {st.negativeMarks > 0 ? `−${st.negativeMarks}` : '0'}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ── Answer Review Table (All Cropped Question/Option Diagrams Preserved) ── */}
        <section className="inst-card rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5DFD3] bg-[#F3EFE6]">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#B58A38]">
              Verification Log
            </p>
            <h2 className="font-display text-2xl md:text-3xl font-medium text-[#0F1D3A]">
              Answer Review
            </h2>
          </div>

          <div className="overflow-x-auto bg-white">
            <table className="w-full text-sm">
              <thead className="border-b border-[#E5DFD3] bg-[#FAF8F4]">
                <tr>
                  {['Q#', 'Type', 'Subject', 'Topic / Diagrams', 'Yours', 'Key', 'Status', 'Marks'].map(
                    (h) => (
                      <th
                        key={h}
                        className="text-left py-3 px-4 font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70] font-semibold"
                      >
                        {h}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5DFD3]">
                {(questions || []).map((rawQ, idx) => {
                  const q = normalizeQuestionForRender(rawQ);
                  const ans = userAnswers?.[q.id];
                  const hasAns = hasValidAnswerForQuestion(q, ans);
                  const isPending = !isQuestionKeyed(q);
                  const isCorrect = !isPending && isAnswerCorrect(q, ans);
                  const expected = getExpectedAnswerDisplay(q);
                  const qType = q.questionType;
                  const marks = isPending
                    ? 0
                    : !hasAns
                    ? markingScheme.unattempted
                    : isCorrect
                    ? markingScheme.correct
                    : -getWrongPenalty(q, markingScheme);

                  return (
                    <tr key={q.id} className="hover:bg-[#FAF8F4] transition-colors">
                      <td className="py-3 px-4 font-mono text-xs tabular-nums font-bold text-[#0F1D3A]">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 font-mono text-[10px] font-semibold text-[#525B70]">
                        {qType === 'NUMERICAL' ? 'NUM' : 'MCQ'}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-[#0F1D3A]">
                        {q.subject}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#525B70]">
                        <div className="space-y-1.5">
                          <span>{q.topic || '—'}</span>
                          {(q.imageUrl || Object.keys(q.optionImages).length > 0) && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {q.imageUrl && (
                                <button
                                  type="button"
                                  onClick={() => setZoomUrl(q.imageUrl)}
                                  className="p-0.5 bg-white border border-[#E5DFD3] rounded hover:border-[#0F1D3A] cursor-pointer"
                                  title="View question diagram"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={q.imageUrl}
                                    alt={`Q${idx + 1} diagram`}
                                    className="h-8 w-8 object-contain"
                                  />
                                </button>
                              )}
                              {OPTION_IDS.map((optId: OptionId) => {
                                const imgUrl = q.optionImages[optId];
                                if (!imgUrl) return null;
                                return (
                                  <button
                                    key={optId}
                                    type="button"
                                    onClick={() => setZoomUrl(imgUrl)}
                                    className="relative p-0.5 bg-white border border-[#E5DFD3] rounded hover:border-[#0F1D3A] cursor-pointer"
                                    title={`View Option ${optId} structure`}
                                  >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={imgUrl}
                                      alt={`Q${idx + 1} option ${optId}`}
                                      className="h-8 w-8 object-contain"
                                    />
                                    <span className="absolute -top-1.5 -left-1.5 w-3.5 h-3.5 rounded-full bg-[#0F1D3A] text-[#E6C77A] text-[8px] font-bold flex items-center justify-center">
                                      {optId}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums">
                        {hasAns ? (
                          <span
                            className={`font-semibold ${
                              isPending
                                ? 'text-[#525B70]'
                                : isCorrect
                                ? 'text-[#15803D]'
                                : 'text-[#BE123C]'
                            }`}
                          >
                            {ans}
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums font-bold text-[#15803D]">
                        {expected ?? <span className="text-[#B58A38] font-sans">Pending</span>}
                      </td>
                      <td className="py-3 px-4">
                        {isPending ? (
                          <span className="inline-flex items-center gap-1 text-[#B58A38] text-[11px] font-semibold">
                            <HelpCircle className="w-3.5 h-3.5" /> Unkeyed
                          </span>
                        ) : !hasAns ? (
                          <span className="inline-flex items-center gap-1 text-[#525B70] text-[11px] font-semibold">
                            <MinusCircle className="w-3.5 h-3.5" /> Skipped
                          </span>
                        ) : isCorrect ? (
                          <span className="inline-flex items-center gap-1 text-[#15803D] text-[11px] font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Correct
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#BE123C] text-[11px] font-semibold">
                            <XCircle className="w-3.5 h-3.5" /> Wrong
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-3 px-4 font-mono text-xs tabular-nums font-bold ${
                          marks > 0
                            ? 'text-[#15803D]'
                            : marks < 0
                            ? 'text-[#BE123C]'
                            : 'text-[#525B70]'
                        }`}
                      >
                        {marks > 0 ? `+${marks}` : marks}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Zoom Lightbox */}
      {zoomUrl && (
        <div
          className="fixed inset-0 z-50 bg-[#0F1D3A]/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomUrl(null)}
        >
          <div
            className="relative bg-white rounded-2xl p-4 max-w-4xl max-h-[90vh] overflow-auto border border-[#E5DFD3] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomUrl(null)}
              className="absolute top-3 right-3 p-1.5 rounded-full bg-[#F3EFE6] hover:bg-[#E5DFD3] text-[#0F1D3A] cursor-pointer"
              aria-label="Close zoomed diagram"
            >
              <X className="w-5 h-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={zoomUrl}
              alt="Enlarged diagram"
              className="max-w-full max-h-[82vh] object-contain mx-auto"
            />
          </div>
        </div>
      )}
    </div>
  );
}
