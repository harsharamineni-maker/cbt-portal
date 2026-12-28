'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  MinusCircle,
  RotateCcw,
  Loader2,
  HelpCircle,
  ArrowUpRight,
  X,
} from 'lucide-react';
import { AISummary, MarkingScheme, OptionId, Question } from '@/lib/types';
import {
  computeTestScore,
  getExpectedAnswerDisplay,
  getQuestionType,
  getWrongPenalty,
  isAnswerCorrect,
  isQuestionKeyed,
} from '@/lib/scoring';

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

function RadialAccuracyGauge({
  accuracy,
  size = 156,
}: {
  accuracy: number;
  size?: number;
}) {
  const pct = Math.min(100, Math.max(0, accuracy)) / 100;
  const stroke = 10;
  const r = (size - stroke * 2) / 2;
  const circ = 2 * Math.PI * r;
  const dash = pct * circ;
  const strokeColor =
    accuracy >= 65 ? '#15803D' : accuracy >= 40 ? '#C6A86B' : '#BE123C';

  return (
    <svg width={size} height={size} className="rotate-[-90deg]">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="rgba(255,255,255,0.1)"
        strokeWidth={stroke}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={strokeColor}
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
      : overall.accuracy >= 90
      ? 'A+'
      : overall.accuracy >= 75
      ? 'A'
      : overall.accuracy >= 60
      ? 'B'
      : overall.accuracy >= 45
      ? 'C'
      : overall.accuracy >= 30
      ? 'D'
      : 'F';

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#0F1115] py-8 md:py-12 px-4 md:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* ── Machined Obsidian Performance Header ── */}
        <section className="rounded-3xl bg-[#0F1115] text-[#FAF9F6] border border-white/10 overflow-hidden shadow-[0_28px_60px_-24px_rgba(15,17,21,0.45)]">
          {/* Top Bar */}
          <div className="px-6 md:px-9 py-6 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              {instituteLogo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={instituteLogo}
                  alt={instituteName || 'Institute logo'}
                  className="w-12 h-12 rounded-xl object-contain bg-white p-1 shrink-0"
                />
              )}
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#C6A86B]">
                  {instituteName ? `${instituteName} · Scorecard` : 'Performance Report'}
                </p>
                <h1 className="font-display text-3xl md:text-4xl text-white leading-tight mt-0.5">
                  {examTitle}
                </h1>
                <p className="font-mono text-xs text-white/55 mt-1 tabular-nums">
                  {studentName ? `${studentName}` : 'Candidate'}
                  {rollNumber ? ` · ${rollNumber}` : ''}
                  {` · ${formatTime(timeTaken)}`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onRestart}
              className="inline-flex items-center gap-2 bg-[#C6A86B] hover:bg-[#B59352] text-[#0F1115] font-bold text-xs px-5 py-2.5 rounded-full transition-colors shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Test
            </button>
          </div>

          {/* Gauge + Precision Score Metrics */}
          <div className="px-6 md:px-9 py-8 flex flex-col md:flex-row items-center gap-8 md:gap-12">
            <div className="relative shrink-0">
              <RadialAccuracyGauge accuracy={overall.accuracy} size={156} />
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-mono text-3xl font-semibold tabular-nums text-white">
                  {overall.accuracy}%
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">
                  Accuracy
                </span>
              </div>
            </div>

            <div className="flex-1 w-full grid grid-cols-2 sm:grid-cols-4 gap-y-6 gap-x-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">
                  Total Score
                </p>
                <p className="font-mono text-3xl font-semibold tabular-nums text-white mt-1">
                  {overall.score}
                  <span className="text-sm text-white/35 font-normal">/{overall.maxScore}</span>
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">
                  Correct
                </p>
                <p className="font-mono text-3xl font-semibold tabular-nums text-emerald-400 mt-1">
                  {overall.correct}
                </p>
                <p className="font-mono text-[11px] text-white/40 tabular-nums">
                  +{overall.correct * markingScheme.correct} marks
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">
                  Wrong / Neg
                </p>
                <p className="font-mono text-3xl font-semibold tabular-nums text-rose-400 mt-1">
                  {overall.wrong}
                </p>
                <p className="font-mono text-[11px] text-white/40 tabular-nums">
                  {overall.negativeMarks > 0 ? `−${overall.negativeMarks} marks` : '0 penalty'}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">
                  Grade · Skipped
                </p>
                <p className="font-mono text-3xl font-semibold tabular-nums text-[#C6A86B] mt-1">
                  {grade}
                </p>
                <p className="font-mono text-[11px] text-white/40 tabular-nums">
                  {overall.skipped} skipped
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Pending Answer Key Notice */}
        {overall.pendingKey > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
            <HelpCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-900 leading-relaxed">
              <strong>
                {overall.pendingKey} question{overall.pendingKey > 1 ? 's' : ''}
              </strong>{' '}
              are awaiting an official answer key and were excluded from your total score.
            </p>
          </div>
        )}

        {/* ── AI Weak-Topic Diagnosis Card ── */}
        {(onGenerateAI || aiSummary || aiLoading || aiError) && (
          <section className="rounded-2xl bg-[#FAF9F6] border border-[#0F1115]/10 overflow-hidden">
            <div className="px-6 py-4 border-b border-[#0F1115]/8 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#B59352]">
                  Post-Test Diagnosis
                </p>
                <h2 className="font-display text-2xl text-[#0F1115] leading-tight">
                  AI Study Assessment
                </h2>
              </div>
              {!aiSummary && onGenerateAI && (
                <button
                  type="button"
                  onClick={onGenerateAI}
                  disabled={aiLoading}
                  className="inline-flex items-center gap-1.5 bg-[#0F1115] hover:bg-[#1a1e26] text-[#FAF9F6] font-semibold text-xs px-4 py-2 rounded-full transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {aiLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C6A86B]" />
                      Analyzing...
                    </>
                  ) : (
                    <>
                      Generate Diagnosis
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#C6A86B]" />
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="p-6">
              {aiLoading && !aiSummary && (
                <div className="flex items-center gap-2.5 text-xs text-[#0F1115]/60 font-mono">
                  <Loader2 className="w-4 h-4 animate-spin text-[#B59352]" />
                  Synthesizing topic accuracy &amp; 3-day action plan...
                </div>
              )}

              {aiError && !aiSummary && (
                <p className="text-xs text-[#BE123C] bg-[#BE123C]/5 border border-[#BE123C]/20 rounded-xl px-4 py-3">
                  {aiError}
                </p>
              )}

              {aiSummary ? (
                <dl className="divide-y divide-[#0F1115]/8">
                  {[
                    { label: 'Strongest Topics', text: aiSummary.strongestTopics, accent: 'text-[#15803D]' },
                    { label: 'Weakest Topics', text: aiSummary.weakestTopics, accent: 'text-[#BE123C]' },
                    { label: 'Negative Marking Impact', text: aiSummary.negativeMarkingImpact, accent: 'text-[#B59352]' },
                    { label: 'Time Strategy', text: aiSummary.timeStrategy, accent: 'text-[#0F1115]' },
                    { label: 'Next 3-Day Plan', text: aiSummary.actionPlan, accent: 'text-[#0F1115]' },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="py-3.5 first:pt-0 last:pb-0 grid grid-cols-1 sm:grid-cols-12 gap-2"
                    >
                      <dt className={`sm:col-span-3 font-mono text-[11px] uppercase tracking-[0.12em] font-semibold ${item.accent}`}>
                        {item.label}
                      </dt>
                      <dd className="sm:col-span-9 text-sm text-[#0F1115]/80 leading-relaxed">
                        {item.text}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                !aiLoading &&
                !aiError && (
                  <p className="text-sm text-[#0F1115]/55">
                    Generate a concise 5-point assessment covering strongest chapters, weak areas,
                    negative-marking cost, pacing, and a 3-day recovery plan.
                  </p>
                )
              )}
            </div>
          </section>
        )}

        {/* ── Subject Breakdown ── */}
        <section className="rounded-2xl bg-[#FAF9F6] border border-[#0F1115]/10 p-6">
          <div className="mb-6 pb-3 border-b border-[#0F1115]/8 flex items-end justify-between">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#B59352]">
                Section Telemetry
              </p>
              <h2 className="font-display text-2xl text-[#0F1115]">Subject Breakdown</h2>
            </div>
          </div>

          <div className="divide-y divide-[#0F1115]/8">
            {subjectStats.map((st) => {
              const pct = st.maxScore > 0 ? Math.min(1, Math.max(0, st.score) / st.maxScore) : 0;
              const barColor =
                pct >= 0.6 ? '#15803D' : pct >= 0.35 ? '#C6A86B' : '#BE123C';

              return (
                <div key={st.subject} className="py-5 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-3">
                      <span className="font-semibold text-base text-[#0F1115]">{st.subject}</span>
                      <span className="font-mono text-xs text-[#0F1115]/45 tabular-nums">
                        {st.total} questions
                      </span>
                    </div>
                    <div className="font-mono tabular-nums">
                      <span className="text-xl font-semibold text-[#0F1115]">{st.score}</span>
                      <span className="text-xs text-[#0F1115]/40"> / {st.maxScore}</span>
                    </div>
                  </div>

                  <div className="h-1.5 w-full bg-[#0F1115]/8 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{ width: `${pct * 100}%`, backgroundColor: barColor }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-6 gap-y-1 font-mono text-xs tabular-nums text-[#0F1115]/65">
                    <span>
                      Correct: <strong className="text-[#15803D]">{st.correct}</strong>
                    </span>
                    <span>
                      Wrong: <strong className="text-[#BE123C]">{st.wrong}</strong>
                    </span>
                    <span>
                      Skipped: <strong className="text-[#0F1115]">{st.skipped}</strong>
                    </span>
                    <span>
                      Neg: <strong className="text-[#BE123C]">{st.negativeMarks > 0 ? `−${st.negativeMarks}` : '0'}</strong>
                    </span>
                    <span>
                      Accuracy: <strong className="text-[#0F1115]">{st.accuracy}%</strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ── Question-by-Question Review Table ── */}
        <section className="rounded-2xl bg-[#FAF9F6] border border-[#0F1115]/10 overflow-hidden">
          <div className="px-6 py-4 border-b border-[#0F1115]/8">
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#B59352]">
              Verification Log
            </p>
            <h2 className="font-display text-2xl text-[#0F1115]">Answer Review</h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-[#0F1115]/8 bg-[#F7F5F0]">
                <tr>
                  {['Q#', 'Type', 'Subject', 'Topic / Diagrams', 'Yours', 'Key', 'Status', 'Marks'].map(
                    (h) => (
                      <th
                        key={h}
                        className="text-left py-2.5 px-4 font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/50 font-semibold"
                      >
                        {h}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0F1115]/6">
                {questions.map((q, idx) => {
                  const ans = userAnswers[q.id];
                  const hasAns = typeof ans === 'string' && ans.trim().length > 0;
                  const isPending = !isQuestionKeyed(q);
                  const isCorrect = !isPending && isAnswerCorrect(q, ans);
                  const expected = getExpectedAnswerDisplay(q);
                  const qType = getQuestionType(q);
                  const marks = isPending
                    ? 0
                    : !hasAns
                    ? markingScheme.unattempted
                    : isCorrect
                    ? markingScheme.correct
                    : -getWrongPenalty(q, markingScheme);

                  return (
                    <tr key={q.id} className="hover:bg-white transition-colors">
                      <td className="py-2.5 px-4 font-mono text-xs tabular-nums font-semibold text-[#0F1115]">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[10px] text-[#0F1115]/55">
                        {qType === 'NUMERICAL' ? 'NUM' : 'MCQ'}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-medium text-[#0F1115]/80">
                        {q.subject}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[#0F1115]/55">
                        <div className="space-y-1.5">
                          <span>{q.topic || '—'}</span>
                          {(q.imageUrl || (q.optionImages && Object.keys(q.optionImages).length > 0)) && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {q.imageUrl && (
                                <button
                                  type="button"
                                  onClick={() => setZoomUrl(q.imageUrl)}
                                  className="inline-flex items-center gap-1 p-0.5 bg-white border border-[#0F1115]/12 rounded hover:border-[#B59352] cursor-pointer"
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
                              {(['A', 'B', 'C', 'D'] as OptionId[]).map((optId) => {
                                const imgUrl = q.optionImages?.[optId];
                                if (!imgUrl) return null;
                                return (
                                  <button
                                    key={optId}
                                    type="button"
                                    onClick={() => setZoomUrl(imgUrl)}
                                    className="relative p-0.5 bg-white border border-[#0F1115]/12 rounded hover:border-[#B59352] cursor-pointer"
                                    title={`View Option ${optId} structure`}
                                  >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={imgUrl}
                                      alt={`Q${idx + 1} option ${optId}`}
                                      className="h-8 w-8 object-contain"
                                    />
                                    <span className="absolute -top-1.5 -left-1.5 w-3.5 h-3.5 rounded-full bg-[#0F1115] text-white text-[8px] font-bold flex items-center justify-center">
                                      {optId}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs tabular-nums">
                        {hasAns ? (
                          <span
                            className={`font-semibold ${
                              isPending
                                ? 'text-[#0F1115]/70'
                                : isCorrect
                                ? 'text-[#15803D]'
                                : 'text-[#BE123C]'
                            }`}
                          >
                            {ans}
                          </span>
                        ) : (
                          <span className="text-[#0F1115]/25">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs tabular-nums font-semibold text-[#15803D]">
                        {expected ?? <span className="text-[#B59352] font-sans">Pending</span>}
                      </td>
                      <td className="py-2.5 px-4">
                        {isPending ? (
                          <span className="inline-flex items-center gap-1 text-[#B59352] text-[11px] font-semibold">
                            <HelpCircle className="w-3.5 h-3.5" /> Unkeyed
                          </span>
                        ) : !hasAns ? (
                          <span className="inline-flex items-center gap-1 text-[#0F1115]/40 text-[11px] font-semibold">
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
                        className={`py-2.5 px-4 font-mono text-xs tabular-nums font-semibold ${
                          marks > 0
                            ? 'text-[#15803D]'
                            : marks < 0
                            ? 'text-[#BE123C]'
                            : 'text-[#0F1115]/35'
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

      {/* Diagram Zoom Lightbox */}
      {zoomUrl && (
        <div
          className="fixed inset-0 z-50 bg-[#0F1115]/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomUrl(null)}
        >
          <div
            className="relative bg-white rounded-2xl p-4 max-w-4xl max-h-[90vh] overflow-auto shadow-2xl border border-[#0F1115]/10"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomUrl(null)}
              className="absolute top-3 right-3 p-1.5 rounded-full bg-[#F7F5F0] hover:bg-[#e5e2db] text-[#0F1115] cursor-pointer"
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
