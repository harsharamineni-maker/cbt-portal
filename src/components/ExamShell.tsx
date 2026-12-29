'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Header, SectionTabInfo } from '@/components/Header';
import { QuestionArea } from '@/components/QuestionArea';
import { ActionDock } from '@/components/ActionDock';
import { QuestionPalette } from '@/components/QuestionPalette';
import { SubmitModal } from '@/components/SubmitModal';
import { MarkingScheme, Question, QuestionStatus, Subject } from '@/lib/types';
import { getQuestionType } from '@/lib/scoring';
import { ShieldAlert, X } from 'lucide-react';

export interface ExamSnapshot {
  currentSubject: Subject;
  currentQuestionIndex: number;
  userAnswers: Record<string, string>;
  questionStatus: Record<string, QuestionStatus>;
  timeRemaining: number;
  tabSwitchCount: number;
}

interface ExamShellProps {
  examTitle: string;
  examSubtitle?: string;
  questions: Question[];
  durationSeconds: number;
  markingScheme: MarkingScheme;
  instituteName?: string;
  instituteLogo?: string | null;
  primaryColor?: string;
  studentName?: string;
  rollNumber?: string;
  initialSnapshot?: Partial<ExamSnapshot>;
  enableSoftProctoring?: boolean;
  submitting?: boolean;
  onPersist?: (snapshot: ExamSnapshot) => void;
  onSubmit: (snapshot: ExamSnapshot) => void;
}

export function ExamShell({
  examTitle,
  examSubtitle,
  questions,
  durationSeconds,
  markingScheme,
  instituteName,
  instituteLogo,
  primaryColor = '#2563eb',
  studentName,
  rollNumber,
  initialSnapshot,
  enableSoftProctoring = true,
  submitting = false,
  onPersist,
  onSubmit,
}: ExamShellProps) {
  const subjects = useMemo(
    () => Array.from(new Set(questions.map((q) => q.subject))) as Subject[],
    [questions]
  );

  const defaultSubject = (
    initialSnapshot?.currentSubject && subjects.includes(initialSnapshot.currentSubject)
      ? initialSnapshot.currentSubject
      : subjects[0] ?? 'Mathematics'
  ) as Subject;

  const firstQuestionInDefault = useMemo(
    () => questions.find((q) => q.subject === defaultSubject),
    [questions, defaultSubject]
  );

  const [currentSubject, setCurrentSubject] = useState<Subject>(defaultSubject);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState<number>(
    initialSnapshot?.currentQuestionIndex ?? 0
  );
  const [userAnswers, setUserAnswers] = useState<Record<string, string>>(
    initialSnapshot?.userAnswers ?? {}
  );
  const [questionStatus, setQuestionStatus] = useState<Record<string, QuestionStatus>>(() => {
    if (initialSnapshot?.questionStatus && Object.keys(initialSnapshot.questionStatus).length > 0) {
      return initialSnapshot.questionStatus;
    }
    return firstQuestionInDefault ? { [firstQuestionInDefault.id]: 'unanswered' } : {};
  });
  const [timeRemaining, setTimeRemaining] = useState<number>(
    typeof initialSnapshot?.timeRemaining === 'number' && initialSnapshot.timeRemaining > 0
      ? initialSnapshot.timeRemaining
      : durationSeconds
  );
  const [tabSwitchCount, setTabSwitchCount] = useState<number>(
    initialSnapshot?.tabSwitchCount ?? 0
  );

  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const [paletteCollapsed, setPaletteCollapsed] = useState(false);
  const [warningToast, setWarningToast] = useState<string | null>(null);

  const hasSubmittedRef = useRef(false);
  const snapshotRef = useRef<ExamSnapshot>({
    currentSubject,
    currentQuestionIndex,
    userAnswers,
    questionStatus,
    timeRemaining,
    tabSwitchCount,
  });

  useEffect(() => {
    snapshotRef.current = {
      currentSubject,
      currentQuestionIndex,
      userAnswers,
      questionStatus,
      timeRemaining,
      tabSwitchCount,
    };
  }, [
    currentSubject,
    currentQuestionIndex,
    userAnswers,
    questionStatus,
    timeRemaining,
    tabSwitchCount,
  ]);

  // Persist to localStorage on state changes
  useEffect(() => {
    if (!onPersist || hasSubmittedRef.current) return;
    onPersist({
      currentSubject,
      currentQuestionIndex,
      userAnswers,
      questionStatus,
      timeRemaining,
      tabSwitchCount,
    });
  }, [
    onPersist,
    currentSubject,
    currentQuestionIndex,
    userAnswers,
    questionStatus,
    timeRemaining,
    tabSwitchCount,
  ]);

  const triggerSubmit = useCallback(() => {
    if (hasSubmittedRef.current) return;
    hasSubmittedRef.current = true;
    setIsSubmitModalOpen(false);
    onSubmit(snapshotRef.current);
  }, [onSubmit]);

  // Countdown Timer (auto-submit at 00:00:00)
  useEffect(() => {
    const id = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (timeRemaining <= 0 && !hasSubmittedRef.current) {
      triggerSubmit();
    }
  }, [timeRemaining, triggerSubmit]);

  // Soft Proctoring: visibilitychange listener
  useEffect(() => {
    if (!enableSoftProctoring) return;

    const handleVisibilityChange = () => {
      if (document.hidden && !hasSubmittedRef.current) {
        setTabSwitchCount((prev) => {
          const next = prev + 1;
          setWarningToast(
            `Tab switch detected (#${next}). Please stay on the exam window — this event is logged.`
          );
          return next;
        });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [enableSoftProctoring]);

  useEffect(() => {
    if (!warningToast) return;
    const t = setTimeout(() => setWarningToast(null), 6000);
    return () => clearTimeout(t);
  }, [warningToast]);

  const activeQuestions = useMemo(
    () => questions.filter((q) => q.subject === currentSubject),
    [questions, currentSubject]
  );

  const currentQuestion = activeQuestions[currentQuestionIndex];

  // Build section pills (Section A (MCQ) / Section B (Numerical)) when active subject has multiple
  const sections: SectionTabInfo[] = useMemo(() => {
    const seen: Record<string, { firstIdx: number; count: number; types: Set<string> }> = {};
    activeQuestions.forEach((q, idx) => {
      const qType = getQuestionType(q);
      const secKey = q.section || (qType === 'NUMERICAL' ? 'Section B' : 'Section A');
      if (!seen[secKey]) {
        seen[secKey] = { firstIdx: idx, count: 0, types: new Set() };
      }
      seen[secKey].count++;
      seen[secKey].types.add(qType);
    });

    const activeSecKey = currentQuestion
      ? currentQuestion.section || (getQuestionType(currentQuestion) === 'NUMERICAL' ? 'Section B' : 'Section A')
      : '';

    return Object.entries(seen).map(([key, info]) => {
      const typeSuffix =
        info.types.size === 1
          ? info.types.has('NUMERICAL')
            ? ' (Numerical)'
            : ' (MCQ)'
          : '';
      return {
        label: `${key}${typeSuffix}`,
        count: info.count,
        firstIndexInSubject: info.firstIdx,
        active: key === activeSecKey,
      };
    });
  }, [activeQuestions, currentQuestion]);

  const visitQuestion = useCallback(
    (index: number, qs = activeQuestions) => {
      const q = qs[index];
      if (!q) return;
      setCurrentQuestionIndex(index);
      setQuestionStatus((prev) => ({
        ...prev,
        [q.id]: prev[q.id] ?? 'unanswered',
      }));
    },
    [activeQuestions]
  );

  const handleSubjectChange = useCallback(
    (subject: Subject) => {
      const newQuestions = questions.filter((q) => q.subject === subject);
      const firstQ = newQuestions[0];
      setCurrentSubject(subject);
      setCurrentQuestionIndex(0);
      if (firstQ) {
        setQuestionStatus((prev) => ({
          ...prev,
          [firstQ.id]: prev[firstQ.id] ?? 'unanswered',
        }));
      }
    },
    [questions]
  );

  const handleOptionSelect = useCallback(
    (value: string) => {
      if (!currentQuestion) return;
      setUserAnswers((prev) => ({ ...prev, [currentQuestion.id]: value }));
    },
    [currentQuestion]
  );

  const advanceQuestion = useCallback(() => {
    const nextIdx = currentQuestionIndex + 1;
    if (nextIdx < activeQuestions.length) {
      visitQuestion(nextIdx);
    }
  }, [currentQuestionIndex, activeQuestions, visitQuestion]);

  const hasValidAnswer = (qId: string) => {
    const v = userAnswers[qId];
    return typeof v === 'string' && v.trim().length > 0 && v.trim() !== '-';
  };

  // NTA Green: Save & Next
  const handleSaveAndNext = useCallback(() => {
    if (!currentQuestion) return;
    const answered = hasValidAnswer(currentQuestion.id);
    setQuestionStatus((prev) => ({
      ...prev,
      [currentQuestion.id]: answered ? 'answered' : 'unanswered',
    }));
    advanceQuestion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentQuestion, userAnswers, advanceQuestion]);

  // NTA Amber: Save & Mark for Review (saves answer + sets answered_and_review + advances)
  const handleSaveAndMarkForReview = useCallback(() => {
    if (!currentQuestion) return;
    const answered = hasValidAnswer(currentQuestion.id);
    setQuestionStatus((prev) => ({
      ...prev,
      [currentQuestion.id]: answered ? 'answered_and_review' : 'review',
    }));
    advanceQuestion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentQuestion, userAnswers, advanceQuestion]);

  // NTA Blue: Mark for Review & Next (marks review without clearing response + advances)
  const handleMarkForReviewAndNext = useCallback(() => {
    if (!currentQuestion) return;
    setQuestionStatus((prev) => ({
      ...prev,
      [currentQuestion.id]: 'review',
    }));
    advanceQuestion();
  }, [currentQuestion, advanceQuestion]);

  const handleClearResponse = useCallback(() => {
    if (!currentQuestion) return;
    setUserAnswers((prev) => {
      const next = { ...prev };
      delete next[currentQuestion.id];
      return next;
    });
    setQuestionStatus((prev) => ({
      ...prev,
      [currentQuestion.id]: 'unanswered',
    }));
  }, [currentQuestion]);

  const handleBack = useCallback(() => {
    if (currentQuestionIndex > 0) {
      visitQuestion(currentQuestionIndex - 1);
    }
  }, [currentQuestionIndex, visitQuestion]);

  const handleNext = useCallback(() => {
    if (currentQuestionIndex < activeQuestions.length - 1) {
      visitQuestion(currentQuestionIndex + 1);
    }
  }, [currentQuestionIndex, activeQuestions.length, visitQuestion]);

  const calculateStats = useCallback(() => {
    let answered = 0;
    let unanswered = 0;
    let review = 0;
    let notVisited = 0;
    questions.forEach((q) => {
      const st: QuestionStatus = questionStatus[q.id] ?? 'not_visited';
      if (st === 'answered') answered++;
      else if (st === 'answered_and_review') {
        answered++;
        review++;
      } else if (st === 'unanswered') unanswered++;
      else if (st === 'review') review++;
      else notVisited++;
    });
    return { total: questions.length, answered, unanswered, review, notVisited };
  }, [questions, questionStatus]);

  return (
    <div className="flex flex-col h-dvh max-h-dvh w-full max-w-full bg-white overflow-hidden relative">
      {/* Soft Proctoring Warning Toast */}
      {warningToast && (
        <div className="fixed top-20 right-4 z-50 max-w-sm bg-amber-50 border border-amber-500 text-amber-900 rounded shadow-lg p-3 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p className="text-xs font-semibold leading-snug flex-1">{warningToast}</p>
          <button
            type="button"
            onClick={() => setWarningToast(null)}
            className="text-amber-700 hover:text-amber-950"
            aria-label="Dismiss warning"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <Header
        examTitle={examTitle}
        examSubtitle={examSubtitle}
        subjects={subjects}
        currentSubject={currentSubject}
        onSubjectChange={handleSubjectChange}
        sections={sections}
        onSectionJump={(idx) => visitQuestion(idx)}
        timeRemaining={timeRemaining}
        instituteName={instituteName}
        instituteLogo={instituteLogo}
        primaryColor={primaryColor}
        studentName={studentName}
        rollNumber={rollNumber}
        tabSwitchCount={tabSwitchCount}
        onOpenPalette={() => setMobilePaletteOpen(true)}
      />

      <div className="flex-1 min-h-0 w-full flex overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          {currentQuestion ? (
            <QuestionArea
              question={currentQuestion}
              displayQuestionNumber={currentQuestion.questionNumber}
              selectedOptionId={userAnswers[currentQuestion.id]}
              onOptionSelect={handleOptionSelect}
              markingScheme={markingScheme}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-slate-400">
              No questions in this section.
            </div>
          )}
          <ActionDock
            onSaveAndNext={handleSaveAndNext}
            onClearResponse={handleClearResponse}
            onSaveAndMarkForReview={handleSaveAndMarkForReview}
            onMarkForReviewAndNext={handleMarkForReviewAndNext}
            onBack={handleBack}
            onNext={handleNext}
            onSubmitTest={() => setIsSubmitModalOpen(true)}
            canGoBack={currentQuestionIndex > 0}
            canGoNext={currentQuestionIndex < activeQuestions.length - 1}
          />
        </div>

        <QuestionPalette
          questions={activeQuestions}
          currentQuestionIndex={currentQuestionIndex}
          onQuestionSelect={visitQuestion}
          questionStatus={questionStatus}
          subjectName={currentSubject}
          studentName={studentName}
          rollNumber={rollNumber}
          collapsed={paletteCollapsed}
          onToggleCollapse={() => setPaletteCollapsed((c) => !c)}
          mobileOpen={mobilePaletteOpen}
          onMobileClose={() => setMobilePaletteOpen(false)}
        />
      </div>

      <SubmitModal
        isOpen={isSubmitModalOpen}
        onClose={() => setIsSubmitModalOpen(false)}
        onConfirm={triggerSubmit}
        timeRemaining={timeRemaining}
        tabSwitchCount={tabSwitchCount}
        submitting={submitting}
        stats={calculateStats()}
      />
    </div>
  );
}
