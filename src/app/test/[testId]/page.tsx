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

        if (!activeTest.id || !savedSubmissionId) {
          throw new Error('Submission record not yet saved. AI diagnosis requires a submitted test.');
        }

        const res = await fetch('/api/analyze-result', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            testId: activeTest.id,
            submissionId: savedSubmissionId,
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
      <div className="min-h-screen bg-[#FAF8F4] flex flex-col items-center justify-center p-6">
        <Loader2 className="w-8 h-8 animate-spin text-[#B58A38] mb-3" />
        <p className="text-xs font-mono uppercase tracking-[0.18em] text-[#525B70]">
          Preparing Admit Card...
        </p>
      </div>
    );
  }

  // ── Error ──
  if (stage === 'error' || !test) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] inst-paper-grid flex items-center justify-center p-6">
        <div className="inst-card rounded-2xl p-8 max-w-md w-full text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-[#BE123C] mx-auto" />
          <h1 className="font-display text-3xl font-medium text-[#0F1D3A]">Unable to Open Test</h1>
          <p className="text-sm text-[#525B70]">{error || 'This test could not be found.'}</p>
          <div className="flex justify-center gap-3 pt-2">
            <Link href="/join" className="inst-navy-btn px-5 py-2.5 text-xs font-semibold rounded-lg">
              Try Join Code
            </Link>
            <Link
              href="/"
              className="inst-outline-btn px-5 py-2.5 font-semibold text-xs rounded-lg"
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
      <div className="min-h-screen bg-[#FAF8F4] inst-paper-grid flex items-center justify-center p-6">
        <div className="inst-card rounded-2xl p-8 max-w-md w-full text-center space-y-4">
          <ShieldCheck className="w-10 h-10 text-[#B58A38] mx-auto" />
          <h1 className="font-display text-3xl font-medium text-[#0F1D3A]">{test.title}</h1>
          <p className="text-sm text-[#525B70]">
            This test is currently <strong className="text-[#0F1D3A]">{test.status}</strong> and not
            accepting entries. Contact <strong className="text-[#0F1D3A]">{test.instituteName}</strong>.
          </p>
          <Link
            href="/"
            className="inst-outline-btn inline-block px-5 py-2.5 font-semibold text-xs rounded-lg"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  // ── Pre-Test Official Exam Admit Card Lobby ──
  if (stage === 'lobby') {
    const subjects = Array.from(new Set(test.questions.map((q) => q.subject)));

    return (
      <div className="min-h-screen bg-[#FAF8F4] inst-paper-grid text-[#0F1D3A] flex items-center justify-center p-4 md:p-8">
        <div className="w-full max-w-xl">
          <div className="inst-card rounded-2xl overflow-hidden">
            {/* Deep Navy Institutional Header + 2px Burnished Gold Rule */}
            <div className="bg-[#0F1D3A] text-white px-6 md:px-8 py-6 border-b-2 border-[#C89D46] flex items-center gap-4">
              {test.instituteLogo ? (
                <div className="w-14 h-14 rounded-xl bg-white p-1 border border-[#C89D46]/50 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={test.instituteLogo}
                    alt={test.instituteName}
                    className="w-full h-full object-contain rounded-lg"
                  />
                </div>
              ) : (
                <div className="w-14 h-14 rounded-xl border border-[#C89D46]/55 bg-white/10 text-[#E6C77A] flex items-center justify-center font-display font-bold text-xl shrink-0">
                  {test.instituteName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#E6C77A] truncate">
                  {test.instituteName} • Official Admit Card
                </p>
                <h1 className="font-display text-2xl md:text-3xl font-medium leading-tight mt-0.5 text-white">
                  {test.title}
                </h1>
              </div>
            </div>

            <div className="p-6 md:p-8 space-y-5 bg-white">
              {/* Tabular Exam Metadata Strip */}
              <div className="grid grid-cols-3 divide-x divide-[#E5DFD3] rounded-xl bg-[#FAF8F4] border border-[#E5DFD3] text-center">
                <div className="py-3.5 px-2">
                  <p className="font-mono text-xl font-bold tabular-nums text-[#0F1D3A]">
                    {test.questions.length}
                  </p>
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#525B70] mt-0.5">
                    Questions
                  </p>
                </div>
                <div className="py-3.5 px-2">
                  <p className="font-mono text-xl font-bold tabular-nums text-[#0F1D3A]">
                    {test.durationMinutes}m
                  </p>
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#525B70] mt-0.5">
                    Duration
                  </p>
                </div>
                <div className="py-3.5 px-2">
                  <p className="font-mono text-xl font-bold tabular-nums text-[#0F1D3A]">
                    +{test.markingScheme.correct}/{test.markingScheme.wrong > 0 ? `−${test.markingScheme.wrong}` : '0'}
                  </p>
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#525B70] mt-0.5">
                    Marking
                  </p>
                </div>
              </div>

              {subjects.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span className="uppercase tracking-[0.12em] text-[#525B70]">Sections:</span>
                  {subjects.map((sub) => (
                    <span
                      key={sub}
                      className="px-2.5 py-0.5 bg-[#F3EFE6] border border-[#E5DFD3] text-[#0F1D3A] font-semibold rounded-full"
                    >
                      {sub} ({test.questions.filter((q) => q.subject === sub).length})
                    </span>
                  ))}
                </div>
              )}

              {test.instructions && (
                <div className="bg-[#FAF8F4] border border-[#E5DFD3] border-l-[3px] border-l-[#C89D46] rounded-lg p-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B58A38] mb-1.5">
                    Examination Instructions
                  </p>
                  <p className="text-xs text-[#334155] whitespace-pre-line leading-relaxed">
                    {test.instructions}
                  </p>
                </div>
              )}

              {resumeCandidate && !resumeCandidate.submittedSubmissionId && (
                <div className="bg-[#FBF6EA] border border-[#C89D46]/50 text-[#0F1D3A] rounded-xl p-3.5 text-xs flex items-center gap-3">
                  <RotateCcw className="w-4 h-4 text-[#B58A38] shrink-0" />
                  <span className="leading-relaxed">
                    Saved attempt found for <strong>{resumeCandidate.studentName}</strong> (
                    <code className="font-mono">{resumeCandidate.rollNumber}</code>) —{' '}
                    {Object.keys(resumeCandidate.userAnswers || {}).length} answered,{' '}
                    {Math.ceil(resumeCandidate.timeRemaining / 60)} min remaining.
                  </span>
                </div>
              )}

              <form onSubmit={handleStartExam} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1.5">
                      Candidate Name *
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#B58A38] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={studentName}
                        onChange={(e) => setStudentName(e.target.value)}
                        placeholder="Enter full name"
                        className="w-full pl-9 pr-3 py-2.5 bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg text-sm text-[#0F1D3A] placeholder-[#525B70]/50 focus:outline-none transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1.5">
                      Roll Number / ID *
                    </label>
                    <div className="relative">
                      <Hash className="w-4 h-4 text-[#B58A38] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={rollNumber}
                        onChange={(e) => handleRollNumberChange(e.target.value)}
                        placeholder="e.g. 26JEE042"
                        className="w-full pl-9 pr-3 py-2.5 bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg text-sm font-mono text-[#0F1D3A] placeholder-[#525B70]/50 focus:outline-none transition-colors"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1.5">
                    Batch Name (optional)
                  </label>
                  <div className="relative">
                    <Users className="w-4 h-4 text-[#B58A38] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={batchName}
                      onChange={(e) => setBatchName(e.target.value)}
                      placeholder="e.g. Morning Star Batch / MPC-A"
                      className="w-full pl-9 pr-3 py-2.5 bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg text-sm text-[#0F1D3A] placeholder-[#525B70]/50 focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="inst-navy-btn w-full py-3.5 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {resumeCandidate?.submittedSubmissionId
                    ? 'View My Submitted Scorecard'
                    : resumeCandidate
                    ? 'Resume Saved Test'
                    : 'Enter Exam Hall'}
                  <ArrowRight className="w-4 h-4 text-[#E6C77A]" />
                </button>
              </form>
            </div>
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
