'use client';

import React, { useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ExamShell, ExamSnapshot } from '@/components/ExamShell';
import ResultsScreen from '@/components/ResultsScreen';
import { InstitutionalNav, MeritDeskCrest } from '@/components/institutional/InstitutionalNav';
import { ProofConsole } from '@/components/institutional/ProofConsole';
import { mockQuestions } from '@/lib/data';
import { getTestByJoinCode } from '@/lib/firestoreHelpers';
import { isFirebaseConfigured } from '@/lib/firebase';
import { MarkingScheme, Question } from '@/lib/types';
import { ArrowRight, Award, Check, FileUp, Loader2, ScanSearch, ShieldCheck } from 'lucide-react';

const DEMO_DURATION_SECONDS = 3 * 60 * 60;
const DEMO_MARKING: MarkingScheme = { correct: 4, wrong: 1, unattempted: 0 };

type AppScreen = 'landing' | 'test' | 'submitted';

export default function HomePage() {
  const router = useRouter();
  const [screen, setScreen] = useState<AppScreen>('landing');
  const [previewInstitute, setPreviewInstitute] = useState('Sri Vidya Junior College');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [examTitle, setExamTitle] = useState('JEE Main Demo Mock — Section A & B');
  const [finalAnswers, setFinalAnswers] = useState<Record<string, string>>({});
  const [finalTimeTaken, setFinalTimeTaken] = useState(0);

  const [joinCode, setJoinCode] = useState('');
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinError, setJoinError] = useState('');

  const activeInstituteLabel = previewInstitute.trim() || 'MeritDesk Demo College';

  const startDemoTest = useCallback((qs: Question[], title: string) => {
    setQuestions(qs);
    setExamTitle(title);
    setFinalAnswers({});
    setFinalTimeTaken(0);
    setScreen('test');
  }, []);

  const handleUseMockData = useCallback(() => {
    startDemoTest(mockQuestions, 'JEE Main Demo Mock — Section A & B');
  }, [startDemoTest]);

  const handleSubmitDemo = useCallback((snapshot: ExamSnapshot) => {
    setFinalAnswers(snapshot.userAnswers);
    setFinalTimeTaken(Math.max(0, DEMO_DURATION_SECONDS - snapshot.timeRemaining));
    setScreen('submitted');
  }, []);

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length !== 6) {
      setJoinError('Enter a valid 6-character exam code.');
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

  // Protected clinical NTA / TCS iON Exam Screen — branded with live previewed institute name
  if (screen === 'test') {
    return (
      <ExamShell
        examTitle={examTitle}
        examSubtitle="Instant Demo · NTA Center Mode"
        instituteName={activeInstituteLabel}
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
        instituteName={activeInstituteLabel}
        timeTaken={finalTimeTaken}
        markingScheme={DEMO_MARKING}
        studentName="Demo Candidate"
        rollNumber="DEMO-2026"
        onRestart={() => setScreen('landing')}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#0F1D3A] flex flex-col">
      <InstitutionalNav variant="landing" active="home" />

      <main className="flex-1">
        {/* ── Tight Above-the-Fold Hero + Proof Console ── */}
        <section className="inst-paper-grid border-b border-[#E5DFD3]">
          <div className="max-w-6xl mx-auto px-4 md:px-8 pt-8 pb-12 md:pt-12 md:pb-16">
            <div className="max-w-4xl mx-auto text-center space-y-4 md:space-y-5 pb-6 md:pb-8">
              {/* Institutional Eyebrow */}
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#FBF6EA] border border-[#C89D46]/45">
                <ShieldCheck className="w-3.5 h-3.5 text-[#B58A38]" />
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8F6B24]">
                  JEE Main • NEET • AP EAPCET Coaching Institutes
                </span>
              </div>

              {/* Balanced Two-Line Serif + Sans Headline */}
              <h1 className="max-w-4xl mx-auto text-balance text-3xl sm:text-4xl md:text-[3.5rem] font-semibold tracking-[-0.025em] leading-[1.1] text-[#0F1D3A]">
                Turn any PDF paper into your college&rsquo;s
                <br className="hidden md:block" />{' '}
                <em className="font-display italic font-medium text-[#B58A38]">
                  branded NTA exam portal
                </em>{' '}
                in 5 minutes.
              </h1>

              <p className="text-sm md:text-base text-[#525B70] max-w-2xl mx-auto leading-relaxed">
                Auto-crop Organic Chemistry diagrams and Section B numericals, host reliable Sunday
                exams, and deliver parent-ready WhatsApp merit lists the moment the test ends.
              </p>

              {/* Focused Primary Action Bar */}
              <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-3 max-w-xl mx-auto">
                <button
                  type="button"
                  onClick={handleUseMockData}
                  className="inst-navy-btn w-full sm:w-auto px-7 py-3 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D46] focus-visible:ring-offset-2"
                >
                  Launch Instant NTA Demo
                  <ArrowRight className="w-4 h-4 text-[#E6C77A]" />
                </button>

                <form
                  onSubmit={handleJoinSubmit}
                  className="w-full sm:flex-1 max-w-xs bg-white border border-[#E5DFD3] focus-within:border-[#0F1D3A] focus-within:ring-2 focus-within:ring-[#C89D46]/25 rounded-lg p-1 flex items-center gap-1.5 shadow-2xs transition-all"
                >
                  <input
                    type="text"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => {
                      setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                      setJoinError('');
                    }}
                    placeholder="6-CHAR EXAM CODE"
                    aria-label="Enter 6-character exam code"
                    className="flex-1 bg-transparent pl-3 text-xs font-mono font-semibold tabular-nums tracking-[0.16em] text-[#0F1D3A] placeholder-[#525B70]/60 uppercase focus:outline-none min-w-0"
                  />
                  <button
                    type="submit"
                    disabled={joinLoading}
                    className="px-3.5 py-2 rounded-md bg-[#F3EFE6] hover:bg-[#0F1D3A] text-[#0F1D3A] hover:text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 inline-flex items-center gap-1 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D46]"
                  >
                    {joinLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      'Enter Exam'
                    )}
                  </button>
                </form>
              </div>
              {joinError && <p className="text-xs font-medium text-[#BE123C]">{joinError}</p>}
            </div>

            {/* ── Unified Live White-Label Proof Console (Top Bar Visible Above the Fold!) ── */}
            <ProofConsole
              instituteName={previewInstitute}
              onInstituteNameChange={setPreviewInstitute}
              onLaunchDemo={handleUseMockData}
              onOpenUpload={() => router.push('/admin/login')}
            />
          </div>
        </section>

        {/* ── Cohesive 3-Step Sunday Exam Workflow ── */}
        <section
          id="how-it-works"
          className="max-w-6xl mx-auto px-4 md:px-8 py-16 md:py-20 scroll-mt-24"
        >
          <div className="max-w-2xl mb-10">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#B58A38]">
              How It Works
            </p>
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#0F1D3A] mt-1.5 leading-tight">
              Your weekly Sunday test workflow in three clear steps.
            </h2>
          </div>

          <div className="relative">
            {/* Subtle desktop connecting hairline rule between steps */}
            <div
              aria-hidden="true"
              className="hidden md:block absolute top-[44px] left-[12%] right-[12%] h-px bg-[#E5DFD3] z-0"
            />

            <div className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
              {[
                {
                  icon: FileUp,
                  title: '1. Upload Existing PDF',
                  desc: 'Drop your existing JEE Main, NEET, or AP EAPCET question paper PDF along with an optional pasted answer key.',
                },
                {
                  icon: ScanSearch,
                  title: '2. Review & Publish Link',
                  desc: 'Verify auto-cropped chemistry diagrams, confirm Section B numericals, and share one branded exam link + 6-char code.',
                },
                {
                  icon: Award,
                  title: '3. Share Parent Rank Sheet',
                  desc: 'Download a college-stamped A4 Merit List PDF, copy the Top-10 WhatsApp summary, or export full CSV analytics.',
                },
              ].map((step) => (
                <div
                  key={step.title}
                  className="inst-card rounded-xl p-6 h-full flex flex-col gap-3 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-[#E5DFD3]">
                    <div className="w-10 h-10 rounded-lg bg-[#0F1D3A] border border-[#C89D46]/50 flex items-center justify-center shrink-0">
                      <step.icon className="w-4 h-4 text-[#E6C77A]" />
                    </div>
                    <span className="w-7 h-[2px] bg-[#C89D46]" />
                  </div>
                  <h3 className="font-display text-xl lg:text-2xl font-medium text-[#0F1D3A] whitespace-nowrap">
                    {step.title}
                  </h3>
                  <p className="text-sm text-[#525B70] leading-relaxed">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Institutional Plans Strip (Executive Navy Center Card) ── */}
        <section id="plans" className="bg-[#F3EFE6] border-y border-[#E5DFD3] scroll-mt-24">
          <div className="max-w-6xl mx-auto px-4 md:px-8 py-16 md:py-20">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#B58A38]">
                  Institutional Plans
                </p>
                <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#0F1D3A] mt-1.5 leading-tight">
                  Straightforward pricing for coaching centers.
                </h2>
              </div>
              <p className="text-xs md:text-sm text-[#525B70] max-w-sm">
                Test the workflow on your own Sunday question paper before choosing a batch plan.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
              {/* Left Card: Pay-Per-Test */}
              <div className="inst-card rounded-xl p-6 flex flex-col h-full transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className="min-h-[84px]">
                  <h3 className="font-display text-2xl font-medium text-[#0F1D3A]">
                    Pay-Per-Test
                  </h3>
                  <p className="text-xs text-[#525B70] mt-1.5">
                    Ideal for weekend mock tests and institutional trial runs.
                  </p>
                </div>

                <div className="pb-5 mb-5 border-b border-[#E5DFD3] flex items-baseline gap-2">
                  <span className="font-sans font-bold tracking-tight tabular-nums text-4xl text-[#0F1D3A]">
                    ₹499
                  </span>
                  <span className="text-sm font-normal text-[#525B70]">per test</span>
                </div>

                <ul className="space-y-2.5 text-xs text-[#334155] mb-6">
                  {[
                    'Up to 300 concurrent candidates',
                    'AI PDF parsing + diagram auto-crop',
                    'White-label Admit Card & NTA screen',
                    'A4 Merit List PDF & WhatsApp summary',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 text-[#15803D] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <Link
                  href="/admin/login"
                  className="mt-auto inst-outline-btn w-full py-2.5 rounded-lg text-xs font-semibold text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D46]"
                >
                  Start Free Trial
                </Link>
              </div>

              {/* Center Dominant Flagship Card: Monthly Batch Plan */}
              <div className="rounded-xl p-6 flex flex-col h-full bg-[#0F1D3A] text-[#FAF8F4] border border-[#0F1D3A] border-t-2 border-t-[#C89D46] shadow-xl transition-all duration-200 hover:-translate-y-0.5 hover:shadow-2xl">
                <div className="min-h-[84px]">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-2xl font-medium text-white">
                      Monthly Batch Plan
                    </h3>
                    <span className="font-mono text-[9px] font-bold uppercase tracking-[0.12em] bg-[#C89D46]/20 border border-[#C89D46]/60 text-[#F1D899] px-2 py-0.5 rounded whitespace-nowrap shrink-0">
                      Most Popular
                    </span>
                  </div>
                  <p className="text-xs text-white/75 mt-1.5">
                    Built for regular weekly JEE, NEET &amp; EAPCET batches.
                  </p>
                </div>

                <div className="pb-5 mb-5 border-b border-white/15 flex items-baseline gap-2">
                  <span className="font-sans font-bold tracking-tight tabular-nums text-4xl text-white">
                    ₹2,999
                  </span>
                  <span className="text-sm font-normal text-white/65">per month</span>
                </div>

                <ul className="space-y-2.5 text-xs text-white/85 mb-6">
                  {[
                    'Unlimited mock & grand tests',
                    'Branded college logo & header color',
                    'AI Weak-Topic student diagnosis',
                    'Soft proctoring tab-switch logs & CSV',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 text-[#E6C77A] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <Link
                  href="/admin/login"
                  className="mt-auto w-full py-2.5 rounded-lg text-xs font-semibold text-center bg-[#C89D46] hover:bg-[#B58A38] text-[#0F1D3A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAF8F4]"
                >
                  Open Teacher Portal
                </Link>
              </div>

              {/* Right Card: Exam-Season Sprint */}
              <div className="inst-card rounded-xl p-6 flex flex-col h-full transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className="min-h-[84px]">
                  <h3 className="font-display text-2xl font-medium text-[#0F1D3A]">
                    Exam-Season Sprint
                  </h3>
                  <p className="text-xs text-[#525B70] mt-1.5">
                    Full revision series before final national entrance exams.
                  </p>
                </div>

                <div className="pb-5 mb-5 border-b border-[#E5DFD3] flex items-baseline gap-2">
                  <span className="font-sans font-bold tracking-tight tabular-nums text-4xl text-[#0F1D3A]">
                    ₹6,999
                  </span>
                  <span className="text-sm font-normal text-[#525B70]">90-day pass</span>
                </div>

                <ul className="space-y-2.5 text-xs text-[#334155] mb-6">
                  {[
                    'Priority multi-batch test scheduling',
                    'Bulk answer key import & quick edits',
                    'Zero per-student seating fees',
                    'Dedicated setup walkthrough',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 text-[#15803D] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  onClick={handleUseMockData}
                  className="mt-auto inst-outline-btn w-full py-2.5 rounded-lg text-xs font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D46]"
                >
                  Run Live Demo
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ── Minimal Deep Navy Academic Footer ── */}
      <footer className="bg-[#0F1D3A] text-white border-t-2 border-[#C89D46]">
        <div className="max-w-6xl mx-auto px-4 md:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <MeritDeskCrest size={28} />
            <div className="text-xs">
              <p className="font-display font-medium text-base leading-none text-white">
                MeritDesk <span className="font-mono text-[10px] text-[#E6C77A]">CBT</span>
              </p>
              <p className="text-[11px] text-white/60 mt-0.5">
                © {new Date().getFullYear()} Institutional Exam Infrastructure
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-white/75">
            <button
              type="button"
              onClick={handleUseMockData}
              className="hover:text-[#E6C77A] transition-colors cursor-pointer"
            >
              Instant Demo
            </button>
            <Link href="/join" className="hover:text-[#E6C77A] transition-colors">
              Join Exam
            </Link>
            <Link href="/admin/login" className="hover:text-[#E6C77A] transition-colors">
              Teacher Portal
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
