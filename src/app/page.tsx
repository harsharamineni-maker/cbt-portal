'use client';

import React, { useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import UploadPage from '@/components/UploadPage';
import { ExamShell, ExamSnapshot } from '@/components/ExamShell';
import ResultsScreen from '@/components/ResultsScreen';
import { mockQuestions } from '@/lib/data';
import { computeTestScore } from '@/lib/scoring';
import { getTestByJoinCode } from '@/lib/firestoreHelpers';
import { isFirebaseConfigured } from '@/lib/firebase';
import { AISummary, MarkingScheme, Question, QuestionStatus } from '@/lib/types';
import { ArrowRight, ArrowUpRight, Loader2, Upload } from 'lucide-react';
import { NtaStatusBadge } from '@/components/QuestionPalette';

const DEMO_DURATION_SECONDS = 3 * 60 * 60;
const DEMO_MARKING: MarkingScheme = { correct: 4, wrong: 1, unattempted: 0 };

type AppScreen = 'landing' | 'upload' | 'test' | 'submitted';

const PREVIEW_PALETTE: { n: number; initial: QuestionStatus }[] = [
  { n: 1, initial: 'answered' },
  { n: 2, initial: 'answered' },
  { n: 3, initial: 'unanswered' },
  { n: 4, initial: 'review' },
  { n: 5, initial: 'answered_and_review' },
  { n: 6, initial: 'answered' },
  { n: 7, initial: 'not_visited' },
  { n: 8, initial: 'answered' },
  { n: 9, initial: 'unanswered' },
  { n: 10, initial: 'not_visited' },
];

const CYCLE_ORDER: QuestionStatus[] = [
  'answered',
  'unanswered',
  'review',
  'answered_and_review',
  'not_visited',
];

export default function HomePage() {
  const router = useRouter();
  const [screen, setScreen] = useState<AppScreen>('landing');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [examTitle, setExamTitle] = useState('CBT Mock Test');
  const [finalAnswers, setFinalAnswers] = useState<Record<string, string>>({});
  const [finalTimeTaken, setFinalTimeTaken] = useState(0);

  // Interactive mini preview console state
  const [previewStatuses, setPreviewStatuses] = useState<Record<number, QuestionStatus>>(() => {
    const init: Record<number, QuestionStatus> = {};
    PREVIEW_PALETTE.forEach((p) => (init[p.n] = p.initial));
    return init;
  });

  // Join with Code state
  const [joinCode, setJoinCode] = useState('');
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinError, setJoinError] = useState('');

  // Optional AI diagnosis in Instant Demo
  const [aiSummary, setAiSummary] = useState<AISummary | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const cyclePreviewStatus = (qNum: number) => {
    setPreviewStatuses((prev) => {
      const cur = prev[qNum] ?? 'not_visited';
      const next = CYCLE_ORDER[(CYCLE_ORDER.indexOf(cur) + 1) % CYCLE_ORDER.length];
      return { ...prev, [qNum]: next };
    });
  };

  const startDemoTest = useCallback((qs: Question[], title: string) => {
    setQuestions(qs);
    setExamTitle(title);
    setFinalAnswers({});
    setFinalTimeTaken(0);
    setAiSummary(null);
    setAiError('');
    setScreen('test');
  }, []);

  const handleUseMockData = useCallback(() => {
    startDemoTest(mockQuestions, 'JEE Main Demo Mock — Section A & B');
  }, [startDemoTest]);

  const handleQuestionsLoaded = useCallback(
    (qs: Question[]) => {
      startDemoTest(qs, 'AI-Parsed Question Paper');
    },
    [startDemoTest]
  );

  const handleSubmitDemo = useCallback((snapshot: ExamSnapshot) => {
    setFinalAnswers(snapshot.userAnswers);
    setFinalTimeTaken(Math.max(0, DEMO_DURATION_SECONDS - snapshot.timeRemaining));
    setScreen('submitted');
  }, []);

  const handleGenerateDemoAI = useCallback(async () => {
    if (aiSummary || aiLoading) return;
    setAiLoading(true);
    setAiError('');
    try {
      const computed = computeTestScore(questions, finalAnswers, DEMO_MARKING);
      const res = await fetch('/api/analyze-result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examTitle,
          score: computed.score,
          maxScore: computed.maxScore,
          accuracy: computed.accuracy,
          negativeMarksLost: computed.subjectBreakdown.reduce((a, b) => a + b.negativeMarks, 0),
          timeTakenMinutes: Math.round(finalTimeTaken / 60),
          durationMinutes: DEMO_DURATION_SECONDS / 60,
          subjectBreakdown: computed.subjectBreakdown.map((s) => ({
            subject: s.subject,
            score: s.score,
            maxScore: s.maxScore,
            accuracy: s.accuracy,
            wrong: s.wrong,
            skipped: s.skipped,
          })),
          topicStats: computed.topicStats
            .filter((t) => t.total > 0)
            .slice(0, 18)
            .map((t) => ({
              subject: t.subject,
              topic: t.topic,
              correct: t.correct,
              wrong: t.wrong,
              skipped: t.skipped,
              accuracy: t.accuracy,
            })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate AI diagnosis.');
      setAiSummary(data.aiSummary);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'AI analysis unavailable.');
    } finally {
      setAiLoading(false);
    }
  }, [questions, finalAnswers, examTitle, finalTimeTaken, aiSummary, aiLoading]);

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length !== 6) {
      setJoinError('Enter a valid 6-character code.');
      return;
    }
    if (!isFirebaseConfigured) {
      router.push('/join');
      return;
    }
    setJoinLoading(true);
    setJoinError('');
    try {
      const test = await getTestByJoinCode(clean);
      if (!test || !test.id) {
        setJoinError('No active test found for this code.');
        return;
      }
      router.push(`/test/${test.id}`);
    } catch {
      setJoinError('Unable to reach server. Try again.');
    } finally {
      setJoinLoading(false);
    }
  };

  if (screen === 'upload') {
    return (
      <div className="relative">
        <button
          type="button"
          onClick={() => setScreen('landing')}
          className="fixed top-5 left-5 z-30 liquid-glass px-4 py-2 rounded-full text-xs font-semibold text-[#0F1115] hover:-translate-y-0.5 cursor-pointer"
        >
          ← Back
        </button>
        <UploadPage
          onQuestionsLoaded={handleQuestionsLoaded}
          onUseMockData={handleUseMockData}
        />
      </div>
    );
  }

  if (screen === 'test') {
    return (
      <ExamShell
        examTitle={examTitle}
        examSubtitle="Instant Demo · NTA Center Mode"
        questions={questions}
        durationSeconds={DEMO_DURATION_SECONDS}
        markingScheme={DEMO_MARKING}
        studentName="Demo Candidate"
        rollNumber="DEMO-2026"
        onSubmit={handleSubmitDemo}
      />
    );
  }

  if (screen === 'submitted') {
    return (
      <ResultsScreen
        questions={questions}
        userAnswers={finalAnswers}
        examTitle={examTitle}
        timeTaken={finalTimeTaken}
        markingScheme={DEMO_MARKING}
        studentName="Demo Candidate"
        rollNumber="DEMO-2026"
        aiSummary={aiSummary}
        aiLoading={aiLoading}
        aiError={aiError}
        onGenerateAI={handleGenerateDemoAI}
        onRestart={() => setScreen('landing')}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#0F1115]">
      {/* Floating Liquid Glass Navigation Pill */}
      <div className="sticky top-4 z-30 px-4 flex justify-center pointer-events-none">
        <nav className="pointer-events-auto liquid-glass w-full max-w-5xl rounded-full px-4 md:px-6 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#B59352]" />
            <span className="font-semibold tracking-tight text-sm text-[#0F1115]">ExamPulse</span>
            <span className="hidden sm:inline text-[11px] font-mono text-[#0F1115]/45 pl-2 border-l border-[#0F1115]/10">
              CBT Instrument
            </span>
          </div>

          <div className="flex items-center gap-2 md:gap-4 text-xs font-semibold">
            <Link
              href="/join"
              className="hidden sm:inline text-[#0F1115]/70 hover:text-[#0F1115] transition-colors"
            >
              Join Test
            </Link>
            <button
              type="button"
              onClick={() => setScreen('upload')}
              className="hidden md:inline text-[#0F1115]/70 hover:text-[#0F1115] transition-colors cursor-pointer"
            >
              Upload PDF
            </button>
            <Link
              href="/admin/login"
              className="inline-flex items-center gap-1 bg-[#0F1115] text-[#FAF9F6] hover:bg-[#1e222b] px-4 py-2 rounded-full transition-colors"
            >
              Teacher Portal
              <ArrowUpRight className="w-3.5 h-3.5 text-[#C6A86B]" />
            </Link>
          </div>
        </nav>
      </div>

      {/* Editorial Asymmetric Hero */}
      <main className="max-w-6xl mx-auto px-5 md:px-8 pt-10 md:pt-16 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left Column — Editorial Serif Headline & Actions */}
          <div className="lg:col-span-7 space-y-8 pt-2">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#B59352] font-semibold">
              JEE Main · AP EAPCET · NEET UG
            </p>

            <h1 className="font-display text-5xl sm:text-6xl lg:text-[74px] leading-[0.98] tracking-[-0.02em] text-[#0F1115]">
              Every Sunday paper, turned into a <em className="italic text-[#B59352]">precise</em>{' '}
              live exam.
            </h1>

            <p className="text-base md:text-lg text-[#0F1115]/68 max-w-xl leading-relaxed">
              Upload a question PDF. Extract MCQs, numerical value questions, and KaTeX equations.
              Publish to 300 students on zero-cost infrastructure — with instant WhatsApp rank lists.
            </p>

            {/* Primary Controls */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleUseMockData}
                className="inline-flex items-center gap-2 bg-[#0F1115] hover:bg-[#1b1f27] text-[#FAF9F6] text-sm font-semibold px-6 py-3.5 rounded-full transition-colors cursor-pointer"
              >
                Launch Instant Demo
                <ArrowRight className="w-4 h-4 text-[#C6A86B]" />
              </button>

              <button
                type="button"
                onClick={() => setScreen('upload')}
                className="inline-flex items-center gap-2 bg-transparent hover:bg-[#0F1115]/5 border border-[#0F1115]/20 text-[#0F1115] text-sm font-semibold px-5 py-3.5 rounded-full transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Try PDF Parser
              </button>
            </div>

            {/* Quiet Precision Spec Strip */}
            <div className="pt-8 border-t border-[#0F1115]/10 grid grid-cols-3 gap-6 max-w-lg">
              <div>
                <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F1115]">MCQ+NUM</p>
                <p className="text-[11px] text-[#0F1115]/55 mt-0.5">Section A &amp; B Keypad</p>
              </div>
              <div>
                <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F1115]">≤45 KB</p>
                <p className="text-[11px] text-[#0F1115]/55 mt-0.5">Cropped Diagram WebP</p>
              </div>
              <div>
                <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F1115]">₹0</p>
                <p className="text-[11px] text-[#0F1115]/55 mt-0.5">Firebase Spark Ready</p>
              </div>
            </div>
          </div>

          {/* Right Column — Obsidian Live Preview Console */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-[#0F1115] text-[#FAF9F6] border border-white/10 p-6 md:p-7 space-y-6 shadow-[0_28px_60px_-24px_rgba(15,17,21,0.45)]">
              {/* Console Header */}
              <div className="flex items-center justify-between pb-4 border-b border-white/10">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#C6A86B]">
                    Live Center Preview
                  </p>
                  <p className="text-sm font-semibold text-white mt-0.5">
                    Interactive NTA Palette
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums px-2.5 py-1 rounded-full bg-white/10 border border-white/10 text-white/90">
                  02:41:18
                </span>
              </div>

              {/* Interactive Mini Palette */}
              <div className="space-y-3">
                <div className="grid grid-cols-5 gap-2.5 place-items-center bg-[#161920] border border-white/8 rounded-2xl p-4">
                  {PREVIEW_PALETTE.map((item) => (
                    <button
                      key={item.n}
                      type="button"
                      onClick={() => cyclePreviewStatus(item.n)}
                      title="Click to cycle NTA status"
                      className="cursor-pointer transition-transform hover:scale-105 active:scale-95"
                    >
                      <NtaStatusBadge status={previewStatuses[item.n]} count={item.n} size="md" />
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-white/45 font-mono text-center">
                  Tap any tile to cycle all 5 NTA states
                </p>
              </div>

              {/* Liquid Glass Join Code Spotlight Card */}
              <form
                onSubmit={handleJoinSubmit}
                className="liquid-glass-dark rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="hero-join-code"
                    className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/65"
                  >
                    Student Join Code
                  </label>
                  <Link
                    href="/join"
                    className="text-[11px] text-[#C6A86B] hover:underline font-medium"
                  >
                    Full lobby →
                  </Link>
                </div>

                <div className="flex gap-2">
                  <input
                    id="hero-join-code"
                    type="text"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => {
                      setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                      setJoinError('');
                    }}
                    placeholder="ABC234"
                    className="flex-1 bg-black/40 border border-white/15 focus:border-[#C6A86B] rounded-xl px-3.5 py-2.5 font-mono font-semibold tabular-nums tracking-[0.28em] text-base text-white placeholder-white/25 uppercase focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={joinLoading}
                    className="bg-[#C6A86B] hover:bg-[#B59352] text-[#0F1115] font-bold text-xs px-4 py-2.5 rounded-xl transition-colors cursor-pointer shrink-0 inline-flex items-center gap-1 disabled:opacity-60"
                  >
                    {joinLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        Enter
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>

                {joinError && (
                  <p className="text-[11px] text-rose-300 font-medium">{joinError}</p>
                )}
              </form>
            </div>
          </div>
        </div>

        {/* Minimal Editorial Hairline Workflow Row */}
        <section className="mt-20 pt-10 border-t border-[#0F1115]/10">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            {[
              {
                num: '01',
                title: 'Parse PDF',
                body: 'Gemini extracts Section A MCQs, Section B numericals, LaTeX, and topic tags without fabricating missing keys.',
              },
              {
                num: '02',
                title: 'Crop & Verify',
                body: 'Crop circuits and graphs directly in the browser under 45 KB. Paste mixed answer keys in one click.',
              },
              {
                num: '03',
                title: 'Conduct Exam',
                body: 'Students join via a 6-character code into a clinical NTA interface with localStorage crash recovery.',
              },
              {
                num: '04',
                title: 'Publish Ranks',
                body: 'Export branded A4 PDF rank lists, WhatsApp group summaries, CSV sheets, and cached AI study diagnoses.',
              },
            ].map((item) => (
              <div key={item.num} className="space-y-2.5">
                <p className="font-mono text-xs text-[#B59352] tabular-nums">{item.num}</p>
                <h2 className="font-display text-2xl text-[#0F1115] leading-tight">
                  {item.title}
                </h2>
                <p className="text-sm text-[#0F1115]/60 leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
