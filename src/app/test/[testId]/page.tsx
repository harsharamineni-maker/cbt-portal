'use client';

import React, { useEffect, useState, useCallback, use } from 'react';
import Link from 'next/link';
import {
  getTestById,
  createSubmission,
  getSubmissionById,
  saveSubmissionAiSummary,
} from '@/lib/firestoreHelpers';
import {
  loadLocalAttempt,
  saveLocalAttempt,
  findLatestAttemptForTest,
} from '@/lib/attemptStorage';
import { computeTestScore } from '@/lib/scoring';
import { isFirebaseConfigured } from '@/lib/firebase';
import { ExamShell, ExamSnapshot } from '@/components/ExamShell';
import ResultsScreen from '@/components/ResultsScreen';
import {
  AISummary,
  LocalAttemptState,
  SubmissionDocument,
  TestDocument,
} from '@/lib/types';
import {
  Loader2,
  AlertCircle,
  User,
  Hash,
  Users,
  ArrowRight,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';

type StudentStage = 'loading' | 'error' | 'closed' | 'lobby' | 'exam' | 'results';

export default function StudentTestPage({
  params,
}: {
  params: Promise<{ testId: string }>;
}) {
  const { testId } = use(params);

  const [stage, setStage] = useState<StudentStage>('loading');
  const [test, setTest] = useState<TestDocument | null>(null);
  const [error, setError] = useState('');

  // Candidate lobby fields
  const [studentName, setStudentName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [batchName, setBatchName] = useState('');
  const [resumeCandidate, setResumeCandidate] = useState<LocalAttemptState | null>(null);

  // Active exam state
  const [startedAt, setStartedAt] = useState<number>(0);
  const [initialSnapshot, setInitialSnapshot] = useState<Partial<ExamSnapshot> | undefined>(
    undefined
  );
  const [submitting, setSubmitting] = useState(false);

  // Results state
  const [finalAnswers, setFinalAnswers] = useState<Record<string, string>>({});
  const [finalTimeTaken, setFinalTimeTaken] = useState(0);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<AISummary | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  // Fetch single test document once (1 Firestore read!)
  useEffect(() => {
    let cancelled = false;

    async function loadTest() {
      if (!isFirebaseConfigured) {
        setError('Firebase is not configured yet. Please configure .env.local.');
        setStage('error');
        return;
      }

      try {
        const fetched = await getTestById(testId);
        if (cancelled) return;
        if (!fetched) {
          setError('Test not found. Please check the link or Join Code.');
          setStage('error');
          return;
        }
        setTest(fetched);

        if (fetched.status !== 'published') {
          setStage('closed');
          return;
        }

        // Check if browser has an existing attempt for this test
        const saved = findLatestAttemptForTest(testId);
        if (saved) {
          setStudentName(saved.studentName);
          setRollNumber(saved.rollNumber);
          setBatchName(saved.batchName || '');
          setResumeCandidate(saved);
        }

        setStage('lobby');
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load test.');
          setStage('error');
        }
      }
    }

    loadTest();
    return () => {
      cancelled = true;
    };
  }, [testId]);

  const handleRollNumberChange = (val: string) => {
    setRollNumber(val);
    if (val.trim()) {
      setResumeCandidate(loadLocalAttempt(testId, val));
    } else {
      setResumeCandidate(null);
    }
  };

  const handleGenerateAI = useCallback(
    async (
      activeTest: TestDocument,
      answers: Record<string, string>,
      timeTakenSec: number,
      savedSubmissionId: string | null
    ) => {
      if (aiSummary || aiLoading) return;
      setAiLoading(true);
      setAiError('');
      try {
        const computed = computeTestScore(
          activeTest.questions,
          answers,
          activeTest.markingScheme
        );

        const res = await fetch('/api/analyze-result', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            examTitle: activeTest.title,
            score: computed.score,
            maxScore: computed.maxScore,
            accuracy: computed.accuracy,
            negativeMarksLost: computed.wrongCount * activeTest.markingScheme.wrong,
            timeTakenMinutes: Math.round(timeTakenSec / 60),
            durationMinutes: activeTest.durationMinutes,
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
        if (!res.ok) {
          throw new Error(data.error || 'Could not generate AI diagnosis.');
        }

        const summary: AISummary = data.aiSummary;
        setAiSummary(summary);

        // Cache inside Firestore submission doc so refreshes never re-call Gemini
        if (savedSubmissionId && activeTest.id) {
          await saveSubmissionAiSummary(activeTest.id, savedSubmissionId, summary).catch(() => {});
        }
      } catch (err: unknown) {
        setAiError(err instanceof Error ? err.message : 'AI analysis unavailable right now.');
      } finally {
        setAiLoading(false);
      }
    },
    [aiSummary, aiLoading]
  );

  const handleStartExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!test || !studentName.trim() || !rollNumber.trim()) return;

    const existing = loadLocalAttempt(testId, rollNumber);

    // If student already submitted on this device, load their cached submission scorecard
    if (existing?.submittedSubmissionId) {
      try {
        const sub = await getSubmissionById(testId, existing.submittedSubmissionId);
        if (sub) {
          setFinalAnswers(sub.answers);
          setFinalTimeTaken(sub.timeTakenSeconds);
          setSubmissionId(sub.id || existing.submittedSubmissionId);
          setAiSummary(sub.aiSummary || null);
          setStage('results');
          return;
        }
      } catch {
        // Fallback to showing local summary
      }
      setFinalAnswers(existing.userAnswers);
      setFinalTimeTaken(Math.max(0, test.durationMinutes * 60 - existing.timeRemaining));
      setSubmissionId(existing.submittedSubmissionId);
      setStage('results');
      return;
    }

    if (existing) {
      setStartedAt(existing.startedAt || Date.now());
      setInitialSnapshot({
        currentSubject: existing.currentSubject,
        currentQuestionIndex: existing.currentQuestionIndex,
        userAnswers: existing.userAnswers,
        questionStatus: existing.questionStatus,
        timeRemaining: existing.timeRemaining,
        tabSwitchCount: existing.tabSwitchCount,
      });
    } else {
      const now = Date.now();
      setStartedAt(now);
      setInitialSnapshot(undefined);
    }

    setStage('exam');
  };

  const handlePersist = useCallback(
    (snapshot: ExamSnapshot) => {
      if (!test) return;
      saveLocalAttempt({
        testId,
        studentName: studentName.trim(),
        rollNumber: rollNumber.trim(),
        batchName: batchName.trim(),
        startedAt,
        currentSubject: snapshot.currentSubject,
        currentQuestionIndex: snapshot.currentQuestionIndex,
        userAnswers: snapshot.userAnswers,
        questionStatus: snapshot.questionStatus,
        timeRemaining: snapshot.timeRemaining,
        tabSwitchCount: snapshot.tabSwitchCount,
        lastSavedAt: Date.now(),
      });
    },
    [test, testId, studentName, rollNumber, batchName, startedAt]
  );

  const handleSubmitExam = useCallback(
    async (snapshot: ExamSnapshot) => {
      if (!test) return;
      setSubmitting(true);

      const durationSeconds = test.durationMinutes * 60;
      const timeTakenSeconds = Math.max(0, durationSeconds - snapshot.timeRemaining);
      const computed = computeTestScore(
        test.questions,
        snapshot.userAnswers,
        test.markingScheme
      );

      let createdSubId: string | null = null;
      const payload: Omit<SubmissionDocument, 'id'> = {
        studentName: studentName.trim(),
        rollNumber: rollNumber.trim(),
        batchName: batchName.trim() || 'General',
        startedAt,
        submittedAt: Date.now(),
        timeTakenSeconds,
        tabSwitchCount: snapshot.tabSwitchCount,
        answers: snapshot.userAnswers,
        score: computed.score,
        maxScore: computed.maxScore,
        correctCount: computed.correctCount,
        wrongCount: computed.wrongCount,
        skippedCount: computed.skippedCount,
        pendingKeyCount: computed.pendingKeyCount,
        accuracy: computed.accuracy,
        subjectBreakdown: computed.subjectBreakdown,
        topicStats: computed.topicStats,
        aiSummary: null,
      };

      try {
        createdSubId = await createSubmission(testId, payload);
      } catch (err) {
        console.error('Firestore submission failed:', err);
      }

      // Mark submitted in localStorage so refresh opens scorecard instead of re-taking
      saveLocalAttempt({
        testId,
        studentName: studentName.trim(),
        rollNumber: rollNumber.trim(),
        batchName: batchName.trim(),
        startedAt,
        currentSubject: snapshot.currentSubject,
        currentQuestionIndex: snapshot.currentQuestionIndex,
        userAnswers: snapshot.userAnswers,
        questionStatus: snapshot.questionStatus,
        timeRemaining: snapshot.timeRemaining,
        tabSwitchCount: snapshot.tabSwitchCount,
        submittedSubmissionId: createdSubId || 'local-submitted',
        lastSavedAt: Date.now(),
      });

      setFinalAnswers(snapshot.userAnswers);
      setFinalTimeTaken(timeTakenSeconds);
      setSubmissionId(createdSubId);
      setSubmitting(false);
      setStage('results');

      // Auto-trigger AI diagnosis once per submission and cache in Firestore
      handleGenerateAI(test, snapshot.userAnswers, timeTakenSeconds, createdSubId);
    },
    [test, testId, studentName, rollNumber, batchName, startedAt, handleGenerateAI]
  );

  // ── Loading ──
  if (stage === 'loading') {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex flex-col items-center justify-center p-6">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mb-3" />
        <p className="text-sm font-semibold text-slate-600">Loading exam...</p>
      </div>
    );
  }

  // ── Error ──
  if (stage === 'error' || !test) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center shadow-sm space-y-4">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
          <h1 className="text-xl font-black text-slate-800">Unable to Open Test</h1>
          <p className="text-sm text-slate-600">{error || 'This test could not be found.'}</p>
          <div className="flex justify-center gap-3">
            <Link
              href="/join"
              className="px-4 py-2.5 bg-indigo-600 text-white font-bold text-sm rounded-xl hover:bg-indigo-700"
            >
              Try Join Code
            </Link>
            <Link
              href="/"
              className="px-4 py-2.5 border border-slate-300 text-slate-700 font-bold text-sm rounded-xl hover:bg-slate-50"
            >
              Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ── Closed / Draft ──
  if (stage === 'closed') {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center shadow-sm space-y-4">
          <ShieldCheck className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-xl font-black text-slate-800">{test.title}</h1>
          <p className="text-sm text-slate-600">
            This test is currently <strong>{test.status}</strong> and not accepting student entries.
            Please contact <strong>{test.instituteName}</strong>.
          </p>
          <Link
            href="/"
            className="inline-block px-5 py-2.5 bg-slate-800 text-white font-bold text-sm rounded-xl hover:bg-slate-900"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  // ── Pre-Test Lobby ──
  if (stage === 'lobby') {
    const subjects = Array.from(new Set(test.questions.map((q) => q.subject)));

    return (
      <div className="min-h-screen bg-[#F7F5F0] text-[#0F1115] flex items-center justify-center p-5 md:p-8">
        <div className="w-full max-w-2xl liquid-glass rounded-3xl overflow-hidden">
          {/* Obsidian Institute Header */}
          <div className="px-6 md:px-9 py-7 bg-[#0F1115] text-white">
            <div className="flex items-center gap-4">
              {test.instituteLogo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={test.instituteLogo}
                  alt={test.instituteName}
                  className="w-14 h-14 rounded-2xl object-contain bg-white p-1 shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-2xl border border-[#C6A86B]/50 bg-[#C6A86B]/15 text-[#C6A86B] flex items-center justify-center font-mono font-semibold text-base shrink-0">
                  {test.instituteName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#C6A86B]">
                  {test.instituteName}
                </p>
                <h1 className="font-display text-3xl md:text-4xl leading-tight mt-0.5 text-white">
                  {test.title}
                </h1>
              </div>
            </div>
          </div>

          <div className="p-6 md:p-9 space-y-6 bg-[#FAF9F6]/90">
            {/* Precision Exam Metadata Strip */}
            <div className="grid grid-cols-3 divide-x divide-[#0F1115]/10 border-y border-[#0F1115]/10 py-4 text-center">
              <div>
                <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F1115]">
                  {test.questions.length}
                </p>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#0F1115]/45 mt-0.5">
                  Questions
                </p>
              </div>
              <div>
                <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F1115]">
                  {test.durationMinutes}m
                </p>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#0F1115]/45 mt-0.5">
                  Duration
                </p>
              </div>
              <div>
                <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F1115]">
                  +{test.markingScheme.correct}/{test.markingScheme.wrong > 0 ? `−${test.markingScheme.wrong}` : '0'}
                </p>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#0F1115]/45 mt-0.5">
                  Marking
                </p>
              </div>
            </div>

            {subjects.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="uppercase tracking-[0.14em] text-[#0F1115]/45">Sections:</span>
                {subjects.map((sub) => (
                  <span
                    key={sub}
                    className="px-2.5 py-1 bg-white border border-[#0F1115]/10 text-[#0F1115] font-medium rounded-full"
                  >
                    {sub} ({test.questions.filter((q) => q.subject === sub).length})
                  </span>
                ))}
              </div>
            )}

            {test.instructions && (
              <div className="bg-white border border-[#0F1115]/8 rounded-2xl p-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#B59352] mb-2">
                  Instructions
                </p>
                <p className="text-xs md:text-sm text-[#0F1115]/75 whitespace-pre-line leading-relaxed">
                  {test.instructions}
                </p>
              </div>
            )}

            {resumeCandidate && !resumeCandidate.submittedSubmissionId && (
              <div className="bg-[#0F1115] text-white rounded-2xl p-4 text-xs flex items-center gap-3">
                <RotateCcw className="w-4 h-4 text-[#C6A86B] shrink-0" />
                <span className="leading-relaxed">
                  Saved attempt found for <strong>{resumeCandidate.studentName}</strong> (
                  <code className="font-mono">{resumeCandidate.rollNumber}</code>) —{' '}
                  {Object.keys(resumeCandidate.userAnswers || {}).length} answered,{' '}
                  {Math.ceil(resumeCandidate.timeRemaining / 60)} min remaining.
                </span>
              </div>
            )}

            {/* Candidate Form */}
            <form onSubmit={handleStartExam} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#0F1115]/55 mb-1.5">
                    Full Name *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#0F1115]/35 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={studentName}
                      onChange={(e) => setStudentName(e.target.value)}
                      placeholder="Enter full name"
                      className="w-full pl-10 pr-3 py-2.5 bg-white border border-[#0F1115]/15 focus:border-[#B59352] rounded-xl text-sm text-[#0F1115] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#0F1115]/55 mb-1.5">
                    Roll Number / ID *
                  </label>
                  <div className="relative">
                    <Hash className="w-4 h-4 text-[#0F1115]/35 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={rollNumber}
                      onChange={(e) => handleRollNumberChange(e.target.value)}
                      placeholder="e.g. 26JEE042"
                      className="w-full pl-10 pr-3 py-2.5 bg-white border border-[#0F1115]/15 focus:border-[#B59352] rounded-xl text-sm font-mono text-[#0F1115] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#0F1115]/55 mb-1.5">
                  Batch Name (optional)
                </label>
                <div className="relative">
                  <Users className="w-4 h-4 text-[#0F1115]/35 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={batchName}
                    onChange={(e) => setBatchName(e.target.value)}
                    placeholder="e.g. Morning Star Batch / MPC-A"
                    className="w-full pl-10 pr-3 py-2.5 bg-white border border-[#0F1115]/15 focus:border-[#B59352] rounded-xl text-sm text-[#0F1115] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3.5 bg-[#0F1115] hover:bg-[#1a1e26] text-[#FAF9F6] font-semibold rounded-full text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {resumeCandidate?.submittedSubmissionId
                  ? 'View My Submitted Scorecard'
                  : resumeCandidate
                  ? 'Resume Saved Test'
                  : 'Enter Exam Center'}
                <ArrowRight className="w-4 h-4 text-[#C6A86B]" />
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // ── Active CBT Exam ──
  if (stage === 'exam') {
    return (
      <ExamShell
        examTitle={test.title}
        examSubtitle={`${test.examPreset.replace('_', ' ')} Mock Test`}
        questions={test.questions}
        durationSeconds={test.durationMinutes * 60}
        markingScheme={test.markingScheme}
        instituteName={test.instituteName}
        instituteLogo={test.instituteLogo}
        primaryColor={test.primaryColor || '#4f46e5'}
        studentName={studentName}
        rollNumber={rollNumber}
        initialSnapshot={initialSnapshot}
        enableSoftProctoring
        submitting={submitting}
        onPersist={handlePersist}
        onSubmit={handleSubmitExam}
      />
    );
  }

  // ── Results Screen ──
  return (
    <ResultsScreen
      questions={test.questions}
      userAnswers={finalAnswers}
      examTitle={test.title}
      timeTaken={finalTimeTaken}
      markingScheme={test.markingScheme}
      instituteName={test.instituteName}
      instituteLogo={test.instituteLogo}
      primaryColor={test.primaryColor || '#4f46e5'}
      studentName={studentName}
      rollNumber={rollNumber}
      aiSummary={aiSummary}
      aiLoading={aiLoading}
      aiError={aiError}
      onGenerateAI={() => handleGenerateAI(test, finalAnswers, finalTimeTaken, submissionId)}
      onRestart={() => {
        window.location.href = '/';
      }}
    />
  );
}
