'use client';

import React, { useEffect, useState, useCallback, use } from 'react';
import Link from 'next/link';
import {
  loadTestLobby,
  loadTestQuestions,
  createSubmission,
  getSubmissionById,
  saveSubmissionAiSummary,
} from '@/lib/firestoreHelpers';
import {
  loadLocalAttempt,
  saveLocalAttempt,
  findLatestAttemptForTest,
} from '@/lib/attemptStorage';
import {
  fetchServerClockOffset,
  formatCountdown,
  formatScheduleWindow,
  formatTimeShort,
  getSyncedNow,
  timestampToMillis,
} from '@/lib/serverTime';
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
  Clock,
  Lock,
  WifiOff,
  CalendarClock,
} from 'lucide-react';

type StudentStage =
  | 'loading'
  | 'error'
  | 'closed'
  | 'lobby'
  | 'exam'
  | 'retry_submit'
  | 'results';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function StudentTestPage({
  params,
}: {
  params: Promise<{ testId: string }>;
}) {
  const { testId } = use(params);

  const [stage, setStage] = useState<StudentStage>('loading');
  const [test, setTest] = useState<TestDocument | null>(null);
  const [error, setError] = useState('');
  const [lobbyError, setLobbyError] = useState('');
  const [loadingPaper, setLoadingPaper] = useState(false);

  // Server-synced clock state (never trust device clock)
  const [clockOffset, setClockOffset] = useState(0);
  const [syncedNow, setSyncedNow] = useState(0);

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
  const [lateJoinNotice, setLateJoinNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingRetryPayload, setPendingRetryPayload] = useState<{
    snapshot: ExamSnapshot;
    payload: Omit<SubmissionDocument, 'id'>;
  } | null>(null);
  const [retryError, setRetryError] = useState('');

  // Results state
  const [finalAnswers, setFinalAnswers] = useState<Record<string, string>>({});
  const [finalTimeTaken, setFinalTimeTaken] = useState(0);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<AISummary | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  // Fetch server clock offset + lightweight lobby metadata in parallel (NO paper/content read yet!)
  useEffect(() => {
    let cancelled = false;

    async function loadLobbyAndTime() {
      if (!isFirebaseConfigured) {
        setError('Firebase is not configured yet. Please configure .env.local.');
        setStage('error');
        return;
      }

      try {
        const [offset, lobby] = await Promise.all([
          fetchServerClockOffset(),
          loadTestLobby(testId),
        ]);
        if (cancelled) return;
        setClockOffset(offset);
        setSyncedNow(getSyncedNow(offset));

        if (!lobby) {
          setError('Test not found. Please check the link or Join Code.');
          setStage('error');
          return;
        }
        setTest(lobby);

        const saved = findLatestAttemptForTest(testId);
        if (saved) {
          setStudentName(saved.studentName);
          setRollNumber(saved.rollNumber);
          setBatchName(saved.batchName || '');
          setResumeCandidate(saved);
        }

        if (lobby.status !== 'published') {
          setStage('closed');
          return;
        }

        setStage('lobby');
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load test.');
          setStage('error');
        }
      }
    }

    void loadLobbyAndTime();
    return () => {
      cancelled = true;
    };
  }, [testId]);

  // Local 1-second tick ONLY in lobby for scheduled exams (0 Firestore reads)
  useEffect(() => {
    if (stage !== 'lobby' || test?.scheduleMode !== 'scheduled') return;
    const id = setInterval(() => {
      setSyncedNow(getSyncedNow(clockOffset));
    }, 1000);
    return () => clearInterval(id);
  }, [stage, test?.scheduleMode, clockOffset]);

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
        if (!activeTest.id || !savedSubmissionId) {
          throw new Error('Submission record not yet saved. AI diagnosis requires a submitted test.');
        }

        const computed = computeTestScore(
          activeTest.questions,
          answers,
          activeTest.markingScheme
        );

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

  const handleViewSubmittedScorecard = async (existing: LocalAttemptState) => {
    if (!test || !existing.submittedSubmissionId) return;
    setLoadingPaper(true);
    setLobbyError('');
    try {
      const [questions, sub] = await Promise.all([
        test.questions.length > 0 ? Promise.resolve(test.questions) : loadTestQuestions(testId),
        getSubmissionById(testId, existing.submittedSubmissionId).catch(() => null),
      ]);
      const fullTest = { ...test, questions };
      setTest(fullTest);
      if (sub) {
        setFinalAnswers(sub.answers);
        setFinalTimeTaken(sub.timeTakenSeconds);
        setSubmissionId(sub.id || existing.submittedSubmissionId);
        setAiSummary(sub.aiSummary || null);
      } else {
        setFinalAnswers(existing.userAnswers);
        setFinalTimeTaken(Math.max(0, test.durationMinutes * 60 - existing.timeRemaining));
        setSubmissionId(existing.submittedSubmissionId);
      }
      setStage('results');
    } catch (err: unknown) {
      setLobbyError(err instanceof Error ? err.message : 'Could not load scorecard.');
    } finally {
      setLoadingPaper(false);
    }
  };

  const handleStartExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!test || !studentName.trim() || !rollNumber.trim()) return;
    setLobbyError('');

    const existing = loadLocalAttempt(testId, rollNumber);

    // If student already submitted on this device, open their scorecard
    if (existing?.submittedSubmissionId) {
      await handleViewSubmittedScorecard(existing);
      return;
    }

    const isScheduled = test.scheduleMode === 'scheduled';
    const startMs = timestampToMillis(test.scheduledStart);
    const endMs = timestampToMillis(test.scheduledEnd);
    const currentNow = getSyncedNow(clockOffset);

    // Double-check scheduled window boundaries before fetching paper/content
    if (isScheduled && startMs && currentNow < startMs + 1000) {
      setLobbyError('This exam has not unlocked yet. Please wait for the countdown to reach zero.');
      return;
    }
    if (isScheduled && endMs && currentNow >= endMs) {
      setLobbyError('This exam window has closed.');
      return;
    }

    // Now fetch server-locked question paper & chunked assets
    setLoadingPaper(true);
    try {
      const questions =
        test.questions && test.questions.length > 0
          ? test.questions
          : await loadTestQuestions(testId);

      if (questions.length === 0) {
        setLobbyError('Question paper is not ready yet. Please contact your institute.');
        return;
      }

      const fullTest: TestDocument = { ...test, questions };
      setTest(fullTest);

      if (isScheduled && startMs && endMs && currentNow > startMs + 60_000) {
        setLateJoinNotice(
          `Joined in progress — timer synced to official ${formatTimeShort(endMs)} end time.`
        );
      } else {
        setLateJoinNotice(null);
      }

      if (existing) {
        setStartedAt(existing.startedAt || currentNow);
        const computedRemaining =
          isScheduled && endMs
            ? Math.max(
                0,
                Math.min(test.durationMinutes * 60, Math.floor((endMs - currentNow) / 1000))
              )
            : existing.timeRemaining;

        setInitialSnapshot({
          currentSubject: existing.currentSubject,
          currentQuestionIndex: existing.currentQuestionIndex,
          userAnswers: existing.userAnswers,
          questionStatus: existing.questionStatus,
          timeRemaining: computedRemaining,
          tabSwitchCount: existing.tabSwitchCount,
        });
      } else {
        setStartedAt(currentNow);
        setInitialSnapshot(undefined);
      }

      setStage('exam');
    } catch (err: unknown) {
      setLobbyError(
        err instanceof Error
          ? `Could not unlock question paper: ${err.message}`
          : 'Could not unlock question paper. Please try again in a second.'
      );
    } finally {
      setLoadingPaper(false);
    }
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

  const handleCheckExtension = useCallback(async () => {
    const freshLobby = await loadTestLobby(testId);
    if (!freshLobby) {
      return { extended: false };
    }
    setTest((prev) =>
      prev
        ? {
            ...prev,
            scheduleMode: freshLobby.scheduleMode,
            scheduledStart: freshLobby.scheduledStart,
            scheduledEnd: freshLobby.scheduledEnd,
            durationMinutes: freshLobby.durationMinutes,
          }
        : freshLobby
    );

    if (freshLobby.scheduleMode !== 'scheduled') {
      return { extended: true, switchedToFlexible: true };
    }
    const newEndMs = timestampToMillis(freshLobby.scheduledEnd);
    if (newEndMs && newEndMs > getSyncedNow(clockOffset) + 5000) {
      return { extended: true, newEndMs };
    }
    return { extended: false, newEndMs };
  }, [testId, clockOffset]);

  const submitWithRetries = useCallback(
    async (
      snapshot: ExamSnapshot,
      payload: Omit<SubmissionDocument, 'id'>,
      useStampedeJitter: boolean
    ) => {
      setSubmitting(true);
      setRetryError('');

      if (useStampedeJitter) {
        // Random 500ms–4000ms jitter prevents 150+ simultaneous auto-submit write spikes
        const jitterMs = 500 + Math.floor(Math.random() * 3500);
        await sleep(jitterMs);
      }

      let createdSubId: string | null = null;
      let lastErr: Error | null = null;

      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          createdSubId = await createSubmission(testId, payload);
          lastErr = null;
          break;
        } catch (err: unknown) {
          lastErr = err instanceof Error ? err : new Error(String(err));
          if (attempt < 3) {
            await sleep(1000 * Math.pow(2, attempt - 1));
          }
        }
      }

      if (!createdSubId) {
        setSubmitting(false);
        setPendingRetryPayload({ snapshot, payload });
        setRetryError(
          lastErr?.message || 'Unable to reach server. Check your internet connection.'
        );
        setStage('retry_submit');
        return;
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
        submittedSubmissionId: createdSubId,
        lastSavedAt: Date.now(),
      });

      setPendingRetryPayload(null);
      setFinalAnswers(snapshot.userAnswers);
      setFinalTimeTaken(payload.timeTakenSeconds);
      setSubmissionId(createdSubId);
      setSubmitting(false);
      setStage('results');

      if (test) {
        void handleGenerateAI(test, snapshot.userAnswers, payload.timeTakenSeconds, createdSubId);
      }
    },
    [testId, studentName, rollNumber, batchName, startedAt, test, handleGenerateAI]
  );

  const handleSubmitExam = useCallback(
    async (snapshot: ExamSnapshot, meta?: { isAutoSubmit?: boolean }) => {
      if (!test) return;

      // Always persist latest attempt locally first so nothing can ever be lost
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

      const durationSeconds = test.durationMinutes * 60;
      const timeTakenSeconds = Math.max(0, durationSeconds - snapshot.timeRemaining);
      const computed = computeTestScore(
        test.questions,
        snapshot.userAnswers,
        test.markingScheme
      );

      const payload: Omit<SubmissionDocument, 'id'> = {
        studentName: studentName.trim(),
        rollNumber: rollNumber.trim(),
        batchName: batchName.trim() || 'General',
        startedAt,
        submittedAt: getSyncedNow(clockOffset),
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

      const useJitter = Boolean(meta?.isAutoSubmit && test.scheduleMode === 'scheduled');
      await submitWithRetries(snapshot, payload, useJitter);
    },
    [test, testId, studentName, rollNumber, batchName, startedAt, clockOffset, submitWithRetries]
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

  // ── Offline / Retry Submission Screen (Preserves full attempt in localStorage) ──
  if (stage === 'retry_submit' && pendingRetryPayload) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] inst-paper-grid flex items-center justify-center p-6">
        <div className="inst-card rounded-2xl overflow-hidden max-w-md w-full">
          <div className="bg-[#0F1D3A] text-white px-6 py-5 border-b-2 border-[#C89D46] flex items-center gap-3">
            <WifiOff className="w-6 h-6 text-[#E6C77A] shrink-0" />
            <div>
              <h1 className="font-display text-2xl font-medium leading-tight">
                Connection Lost — Retry Submission
              </h1>
              <p className="text-xs text-white/75 mt-0.5">
                All your answers are safely stored on this device.
              </p>
            </div>
          </div>
          <div className="p-6 bg-white space-y-4">
            <p className="text-xs text-[#525B70] leading-relaxed">
              We could not reach the exam server after 3 attempts. Do <strong>not</strong> clear
              browser data — reconnect to the internet and tap Retry Submission below.
            </p>
            {retryError && (
              <p className="text-xs text-[#BE123C] bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 font-mono">
                {retryError}
              </p>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() =>
                void submitWithRetries(
                  pendingRetryPayload.snapshot,
                  pendingRetryPayload.payload,
                  false
                )
              }
              className="inst-navy-btn w-full py-3 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Retrying...
                </>
              ) : (
                'Retry Submission'
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Pre-Test Official Exam Admit Card Lobby ──
  if (stage === 'lobby') {
    const isScheduled = test.scheduleMode === 'scheduled';
    const startMs = timestampToMillis(test.scheduledStart);
    const endMs = timestampToMillis(test.scheduledEnd);
    const qCountDisplay = test.questionCount ?? test.questions?.length ?? 0;
    const subjects =
      test.subjects && test.subjects.length > 0
        ? test.subjects
        : Array.from(new Set((test.questions || []).map((q) => q.subject)));

    const isBeforeStart = Boolean(isScheduled && startMs && syncedNow < startMs + 1000);
    const isAfterEnd = Boolean(isScheduled && endMs && syncedNow >= endMs);
    const unlockSecondsLeft = isBeforeStart && startMs ? Math.ceil((startMs + 1000 - syncedNow) / 1000) : 0;
    const windowSecondsLeft =
      isScheduled && !isBeforeStart && !isAfterEnd && endMs
        ? Math.max(0, Math.floor((endMs - syncedNow) / 1000))
        : 0;

    // If exam window ended and student hasn't submitted locally, show clean closed card
    if (isAfterEnd && !resumeCandidate?.submittedSubmissionId) {
      return (
        <div className="min-h-screen bg-[#FAF8F4] inst-paper-grid flex items-center justify-center p-6">
          <div className="inst-card rounded-2xl overflow-hidden max-w-md w-full">
            <div className="bg-[#0F1D3A] text-white px-6 py-5 border-b-2 border-[#C89D46] text-center space-y-1">
              <CalendarClock className="w-8 h-8 text-[#E6C77A] mx-auto mb-1" />
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#E6C77A]">
                {test.instituteName}
              </p>
              <h1 className="font-display text-3xl font-medium">Exam Window Closed</h1>
            </div>
            <div className="p-6 bg-white text-center space-y-4">
              <p className="text-sm font-semibold text-[#0F1D3A]">{test.title}</p>
              <p className="font-mono text-xs bg-[#FAF8F4] border border-[#E5DFD3] rounded-lg px-3 py-2 text-[#525B70]">
                {formatScheduleWindow(startMs, endMs)}
              </p>
              <p className="text-xs text-[#525B70] leading-relaxed">
                This scheduled exam window has ended. Contact your institute if you need a
                re-opening for absent students.
              </p>
              <Link
                href="/"
                className="inst-outline-btn inline-block px-5 py-2.5 font-semibold text-xs rounded-lg"
              >
                Back to Home
              </Link>
            </div>
          </div>
        </div>
      );
    }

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
              {/* Scheduled Window Live Status Banner */}
              {isScheduled && startMs && endMs && (
                <div
                  className={`rounded-xl px-4 py-3 border flex flex-wrap items-center justify-between gap-2 ${
                    isBeforeStart
                      ? 'bg-[#FBF6EA] border-[#C89D46]/55 text-[#0F1D3A]'
                      : 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    {isBeforeStart ? (
                      <Lock className="w-4 h-4 text-[#B58A38] shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-[#15803D] shrink-0" />
                    )}
                    <span>
                      {isBeforeStart
                        ? 'Questions Server-Locked Until Start'
                        : `Ends at ${formatTimeShort(endMs)}`}
                    </span>
                  </div>
                  <span className="font-mono text-sm font-bold tabular-nums">
                    {isBeforeStart
                      ? `Unlocks In ${formatCountdown(unlockSecondsLeft)}`
                      : `${formatCountdown(windowSecondsLeft)} remaining`}
                  </span>
                </div>
              )}

              {/* Tabular Exam Metadata Strip */}
              <div className="grid grid-cols-3 divide-x divide-[#E5DFD3] rounded-xl bg-[#FAF8F4] border border-[#E5DFD3] text-center">
                <div className="py-3.5 px-2">
                  <p className="font-mono text-xl font-bold tabular-nums text-[#0F1D3A]">
                    {qCountDisplay}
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
                      {sub}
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
                    {Object.keys(resumeCandidate.userAnswers || {}).length} answered.
                  </span>
                </div>
              )}

              {lobbyError && (
                <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-[#BE123C] font-medium flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{lobbyError}</span>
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
                  disabled={loadingPaper || (isBeforeStart && !resumeCandidate?.submittedSubmissionId)}
                  className="inst-navy-btn w-full py-3.5 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {loadingPaper ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[#E6C77A]" />
                      Unlocking Question Paper...
                    </>
                  ) : resumeCandidate?.submittedSubmissionId ? (
                    <>
                      View My Submitted Scorecard
                      <ArrowRight className="w-4 h-4 text-[#E6C77A]" />
                    </>
                  ) : isBeforeStart ? (
                    <>
                      <Lock className="w-4 h-4 text-[#E6C77A]" />
                      Exam Unlocks In {formatCountdown(unlockSecondsLeft)}
                    </>
                  ) : resumeCandidate ? (
                    <>
                      Resume Saved Test
                      <ArrowRight className="w-4 h-4 text-[#E6C77A]" />
                    </>
                  ) : (
                    <>
                      Enter Exam Hall
                      <ArrowRight className="w-4 h-4 text-[#E6C77A]" />
                    </>
                  )}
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
        primaryColor={test.primaryColor || '#0F1D3A'}
        studentName={studentName}
        rollNumber={rollNumber}
        initialSnapshot={initialSnapshot}
        scheduleMode={test.scheduleMode || 'flexible'}
        scheduledEndMs={timestampToMillis(test.scheduledEnd)}
        clockOffset={clockOffset}
        lateJoinNotice={lateJoinNotice}
        onCheckExtension={test.scheduleMode === 'scheduled' ? handleCheckExtension : undefined}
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
      primaryColor={test.primaryColor || '#0F1D3A'}
      studentName={studentName}
      rollNumber={rollNumber}
      aiSummary={aiSummary}
      aiLoading={aiLoading}
      aiError={aiError}
      onGenerateAI={() => void handleGenerateAI(test, finalAnswers, finalTimeTaken, submissionId)}
      onRestart={() => {
        window.location.href = '/';
      }}
    />
  );
}
