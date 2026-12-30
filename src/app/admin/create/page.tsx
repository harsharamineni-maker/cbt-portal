'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTeacherAuth } from '@/lib/useTeacherAuth';
import {
  getInstitute,
  generateUniqueJoinCode,
  createTest,
} from '@/lib/firestoreHelpers';
import { EXAM_PRESETS, PRESET_LIST } from '@/lib/presets';
import { applyAnswerKeyToQuestions } from '@/lib/answerKeyParser';
import { getQuestionType, isQuestionKeyed } from '@/lib/scoring';
import { OPTION_IDS, isRenderableImageUrl, normalizeQuestionForRender } from '@/lib/normalizeQuestion';
import { extractAssetsFromQuestions } from '@/lib/firestoreTests';
import { mockQuestions } from '@/lib/data';
import UploadPage from '@/components/UploadPage';
import { DiagramCropModal } from '@/components/DiagramCropModal';
import { BulkAnswerKeyModal } from '@/components/BulkAnswerKeyModal';
import { TeacherAccessGate } from '@/components/institutional/TeacherAccessGate';
import { Timestamp } from 'firebase/firestore';
import {
  ExamPreset,
  InstituteProfile,
  MarkingScheme,
  OptionId,
  Question,
  ScheduleMode,
  Subject,
} from '@/lib/types';
import { formatTimeShort } from '@/lib/serverTime';
import { MathText } from '@/components/MathText';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Crop,
  KeyRound,
  AlertTriangle,
  Plus,
  Trash2,
  Loader2,
  Rocket,
  Save,
  BookOpen,
  ImageIcon,
} from 'lucide-react';

const FIRESTORE_SAFE_LIMIT = 900 * 1024; // Leave headroom under 1 MB Firestore limit

export default function AdminCreateTestPage() {
  const router = useRouter();
  const {
    user,
    loading: authLoading,
    isFirebaseConfigured,
    accessRecord,
    accessAllowed,
    gateReason,
    gateMessage,
    refreshAccess,
  } = useTeacherAuth();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [institute, setInstitute] = useState<InstituteProfile | null>(null);

  // Step 1: Config
  const [title, setTitle] = useState('Sunday Grand Mock Test');
  const [examPreset, setExamPreset] = useState<ExamPreset>('JEE_MAIN');
  const [durationMinutes, setDurationMinutes] = useState(180);
  const [markingScheme, setMarkingScheme] = useState<MarkingScheme>({
    correct: 4,
    wrong: 1,
    unattempted: 0,
  });
  const [instructions, setInstructions] = useState(EXAM_PRESETS.JEE_MAIN.defaultInstructions);

  // Step 1: Scheduling Mode
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('flexible');
  const [examDate, setExamDate] = useState(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  });
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('12:00');

  // Step 2 & 3: Questions + source PDF File in memory for cropping
  const [questions, setQuestions] = useState<Question[]>([]);
  const [sourcePdfFile, setSourcePdfFile] = useState<File | null>(null);

  // Review filters & modals
  const [filterMode, setFilterMode] = useState<'all' | 'missing_key' | 'diagrams' | string>('all');
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [cropQuestion, setCropQuestion] = useState<Question | null>(null);
  const [cropTargetOption, setCropTargetOption] = useState<OptionId | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!authLoading && isFirebaseConfigured && !user) {
      router.replace('/admin/login');
    }
  }, [authLoading, isFirebaseConfigured, user, router]);

  useEffect(() => {
    if (user) {
      getInstitute(user.uid)
        .then((inst) => setInstitute(inst))
        .catch(() => {});
    }
  }, [user]);

  const handleSelectPreset = (presetId: ExamPreset) => {
    const p = EXAM_PRESETS[presetId];
    setExamPreset(presetId);
    setDurationMinutes(p.durationMinutes);
    setMarkingScheme({ ...p.markingScheme });
    setInstructions(p.defaultInstructions);
  };

  const subjects = useMemo(
    () => Array.from(new Set(questions.map((q) => q.subject))) as Subject[],
    [questions]
  );

  const missingKeyCount = useMemo(
    () => questions.filter((q) => q.needsAnswerKey || !isQuestionKeyed(q)).length,
    [questions]
  );

  const numericalCount = useMemo(
    () => questions.filter((q) => getQuestionType(q) === 'NUMERICAL').length,
    [questions]
  );

  const diagramHintCount = useMemo(
    () => questions.filter((q) => q.hasImage && !q.imageUrl).length,
    [questions]
  );

  const { leanEstimatedBytes, assetCount } = useMemo(() => {
    try {
      const { leanQuestions, assets } = extractAssetsFromQuestions(questions);
      return {
        leanEstimatedBytes: new TextEncoder().encode(JSON.stringify(leanQuestions)).length,
        assetCount: Object.keys(assets).length,
      };
    } catch {
      return { leanEstimatedBytes: 0, assetCount: 0 };
    }
  }, [questions]);
  const estimatedBytes = leanEstimatedBytes;

  const filteredQuestions = useMemo(() => {
    return questions
      .map((q, globalIdx) => ({ q, globalIdx }))
      .filter(({ q }) => {
        if (filterMode === 'all') return true;
        if (filterMode === 'missing_key') return q.needsAnswerKey || !isQuestionKeyed(q);
        if (filterMode === 'numerical') return getQuestionType(q) === 'NUMERICAL';
        if (filterMode === 'diagrams') return q.hasImage || Boolean(q.imageUrl);
        return q.subject === filterMode;
      });
  }, [questions, filterMode]);

  const updateQuestion = (id: string, patch: Partial<Question>) => {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const toggleQuestionType = (q: Question, nextType: 'MCQ' | 'NUMERICAL') => {
    if (nextType === 'NUMERICAL') {
      updateQuestion(q.id, {
        questionType: 'NUMERICAL',
        section: q.section || 'Section B',
        options: null,
        correctOption: null,
        correctAnswer: q.correctAnswer ?? null,
        answerTolerance: typeof q.answerTolerance === 'number' ? q.answerTolerance : 0,
        needsAnswerKey: !(q.correctAnswer && q.correctAnswer.trim()),
      });
    } else {
      updateQuestion(q.id, {
        questionType: 'MCQ',
        section: q.section || 'Section A',
        options: q.options && q.options.length === 4 ? q.options : [
          { id: 'A', text: '', isLatex: false },
          { id: 'B', text: '', isLatex: false },
          { id: 'C', text: '', isLatex: false },
          { id: 'D', text: '', isLatex: false },
        ],
        correctAnswer: null,
        needsAnswerKey: !q.correctOption,
      });
    }
  };

  const updateOptionText = (qId: string, optId: string, text: string) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId) return q;
        const norm = normalizeQuestionForRender(q);
        const nextOptions = OPTION_IDS.map((id) => ({
          id,
          text: id === optId ? text : norm.optionsMap[id] || '',
          isLatex: norm.optionsLatexMap[id] || false,
        }));
        return { ...q, options: nextOptions };
      })
    );
  };

  const toggleOptionLatex = (qId: string, optId: string) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId) return q;
        const norm = normalizeQuestionForRender(q);
        const nextOptions = OPTION_IDS.map((id) => ({
          id,
          text: norm.optionsMap[id] || '',
          isLatex: id === optId ? !norm.optionsLatexMap[id] : Boolean(norm.optionsLatexMap[id]),
        }));
        return { ...q, options: nextOptions };
      })
    );
  };

  const handleAddQuestion = () => {
    const nextSubject: Subject = subjects[0] || 'Physics';
    const nextNum = questions.filter((q) => q.subject === nextSubject).length + 1;
    const newQ: Question = {
      id: `q_${Date.now()}`,
      subject: nextSubject,
      section: 'Section A',
      questionType: 'MCQ',
      topic: `${nextSubject} General`,
      questionNumber: nextNum,
      questionText: '',
      isLatex: false,
      hasImage: false,
      imageDescription: null,
      segments: null,
      imageUrl: null,
      options: [
        { id: 'A', text: '', isLatex: false },
        { id: 'B', text: '', isLatex: false },
        { id: 'C', text: '', isLatex: false },
        { id: 'D', text: '', isLatex: false },
      ],
      correctOption: null,
      correctAnswer: null,
      needsAnswerKey: true,
    };
    setQuestions((prev) => [...prev, newQ]);
  };

  const handleDeleteQuestion = (id: string) => {
    setQuestions((prev) => prev.filter((q) => q.id !== id));
  };

  const handleBulkApply = (
    answerMap: Record<number, string>,
    options: { mode: 'global' | 'per_subject'; subjectFilter?: string }
  ) => {
    const { updated } = applyAnswerKeyToQuestions(questions, answerMap, options);
    setQuestions(updated);
  };

  const scheduledRange = useMemo(() => {
    if (scheduleMode !== 'scheduled' || !examDate || !startTime || !endTime) {
      return { start: null, end: null, minutes: 0, valid: false };
    }
    const start = new Date(`${examDate}T${startTime}:00`);
    const end = new Date(`${examDate}T${endTime}:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return { start: null, end: null, minutes: 0, valid: false };
    }
    const minutes = Math.round((end.getTime() - start.getTime()) / 60000);
    return { start, end, minutes, valid: minutes >= 5 };
  }, [scheduleMode, examDate, startTime, endTime]);

  const handleSaveTest = async (status: 'draft' | 'published') => {
    if (!user) return;
    if (!title.trim()) {
      setError('Please enter a test title.');
      return;
    }
    if (scheduleMode === 'scheduled' && (!scheduledRange.valid || !scheduledRange.start || !scheduledRange.end)) {
      setError('Invalid exam schedule: end time must be at least 5 minutes after start time.');
      setStep(1);
      return;
    }
    if (questions.length === 0) {
      setError('Please add at least one question before saving.');
      return;
    }
    if (estimatedBytes > FIRESTORE_SAFE_LIMIT) {
      setError(
        `Test document size (${Math.round(estimatedBytes / 1024)} KB) exceeds the safe 900 KB Firestore limit. Remove or re-crop large diagrams.`
      );
      return;
    }

    setSaving(true);
    setError('');
    try {
      const joinCode = await generateUniqueJoinCode();
      const effectiveDuration =
        scheduleMode === 'scheduled' ? scheduledRange.minutes : Math.max(5, durationMinutes);

      await createTest({
        teacherUid: user.uid,
        instituteName: institute?.name || 'Coaching Institute',
        instituteLogo: institute?.logoDataUrl || null,
        primaryColor: institute?.primaryColor || '#0F1D3A',
        joinCode,
        title: title.trim(),
        examPreset,
        durationMinutes: effectiveDuration,
        markingScheme,
        status,
        instructions: instructions.trim(),
        questions,
        scheduleMode,
        scheduledStart:
          scheduleMode === 'scheduled' && scheduledRange.start
            ? Timestamp.fromDate(scheduledRange.start)
            : null,
        scheduledEnd:
          scheduleMode === 'scheduled' && scheduledRange.end
            ? Timestamp.fromDate(scheduledRange.end)
            : null,
        createdAt: Date.now(),
      });
      router.push('/admin');
    } catch (err: unknown) {
      console.error('Publish failed:', err);
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const rawMsg = err instanceof Error ? err.message : String(err || 'Failed to save test.');
      if (code === 'permission-denied' || rawMsg.toLowerCase().includes('permission-denied') || rawMsg.toLowerCase().includes('insufficient permissions')) {
        setError(
          'Firebase rejected the write — check that your Firestore Rules are published and your email is approved.'
        );
      } else {
        setError(rawMsg || 'Failed to save test to Firestore.');
      }
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || (!user && isFirebaseConfigured)) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#B58A38]" />
      </div>
    );
  }

  // Enforce Approved Teacher Whitelist Gate before creating/uploading PDFs
  if (user && !accessAllowed) {
    return (
      <TeacherAccessGate
        email={user.email || ''}
        reason={gateReason}
        message={gateMessage}
        record={accessRecord}
        onRefresh={refreshAccess}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#0F1D3A] pb-24">
      {/* Sticky Daylight Header + Clean 3-Step Academic Rail */}
      <header className="sticky top-0 z-30 bg-[#FAF8F4]/95 backdrop-blur-md border-b border-[#E5DFD3]">
        <div className="max-w-6xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="p-2 rounded-lg border border-[#E5DFD3] bg-white hover:border-[#0F1D3A] text-[#525B70] hover:text-[#0F1D3A] transition-colors"
              title="Back to dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="font-display text-lg md:text-xl font-semibold leading-tight text-[#0F1D3A]">
                Test Builder
              </h1>
              <p className="text-[10px] font-mono text-[#525B70]">
                Step {step} of 3 · {step === 1 ? 'Exam Setup' : step === 2 ? 'PDF & AI Parse' : 'Review & Publish'}
              </p>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs font-semibold">
            {[
              { n: 1, label: '1. Exam Setup' },
              { n: 2, label: '2. PDF & AI Parse' },
              { n: 3, label: '3. Review & Publish' },
            ].map((s, idx) => (
              <React.Fragment key={s.n}>
                <button
                  type="button"
                  disabled={s.n === 3 && questions.length === 0}
                  onClick={() => setStep(s.n as 1 | 2 | 3)}
                  className={`px-3.5 py-1.5 rounded-lg transition-all disabled:opacity-40 cursor-pointer border ${
                    step === s.n
                      ? 'bg-[#0F1D3A] text-white border-[#0F1D3A]'
                      : step > s.n
                      ? 'bg-emerald-50 text-[#15803D] border-emerald-200'
                      : 'bg-white text-[#525B70] border-[#E5DFD3] hover:border-[#0F1D3A]'
                  }`}
                >
                  {s.label}
                </button>
                {idx < 2 && <span className="w-4 h-[1px] bg-[#C89D46]" />}
              </React.Fragment>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 md:px-6 pt-8">
        {error && (
          <div className="mb-5 bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs text-[#BE123C] flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* ── STEP 1: Configure Exam Details & Preset ── */}
        {step === 1 && (
          <div className="inst-card rounded-2xl p-6 md:p-8 space-y-6">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#B58A38]">
                Step 01 • Exam Setup
              </p>
              <h2 className="font-display text-3xl font-semibold text-[#0F1D3A] mt-0.5">
                Exam Details &amp; Pattern
              </h2>
            </div>

            <div>
              <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1.5">
                Test Title *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Sunday JEE Main Full Mock #12"
                className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-4 py-3 text-sm font-medium text-[#0F1D3A] placeholder-[#525B70]/50 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-2">
                Exam Preset
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {PRESET_LIST.map((p) => {
                  const active = examPreset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPreset(p.id)}
                      className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'border-[#0F1D3A] border-t-[3px] border-t-[#C89D46] bg-[#FBF6EA]/60'
                          : 'border-[#E5DFD3] hover:border-[#C89D46] bg-white'
                      }`}
                    >
                      <p className="font-semibold text-[#0F1D3A] text-sm">{p.label}</p>
                      <p className="font-mono text-[11px] font-semibold text-[#B58A38] mt-0.5">{p.shortLabel}</p>
                      <p className="text-[11px] text-[#525B70] mt-1.5">{p.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase text-[#525B70] mb-1">
                  Duration (min)
                </label>
                <input
                  type="number"
                  min={5}
                  max={360}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Math.max(5, Number(e.target.value) || 60))}
                  className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase text-[#15803D] mb-1">
                  Correct (+Marks)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={markingScheme.correct}
                  onChange={(e) =>
                    setMarkingScheme((m) => ({ ...m, correct: Math.max(0, Number(e.target.value)) }))
                  }
                  className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase text-[#BE123C] mb-1">
                  Wrong (−Penalty)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.25"
                  value={markingScheme.wrong}
                  onChange={(e) =>
                    setMarkingScheme((m) => ({ ...m, wrong: Math.max(0, Number(e.target.value)) }))
                  }
                  className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase text-[#525B70] mb-1">
                  Skipped Marks
                </label>
                <input
                  type="number"
                  value={markingScheme.unattempted}
                  onChange={(e) =>
                    setMarkingScheme((m) => ({ ...m, unattempted: Number(e.target.value) || 0 }))
                  }
                  className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FAF8F4] border border-[#E5DFD3] rounded-xl px-4 py-3.5">
              <div>
                <p className="text-xs font-semibold text-[#0F1D3A]">
                  Numerical Value (Section B) Negative Marking
                </p>
                <p className="text-[11px] text-[#525B70]">
                  Choose whether wrong numerical/integer answers deduct −1 or 0.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[#E5DFD3] p-0.5 bg-[#F3EFE6] text-xs font-semibold">
                {[
                  { label: '−1 Penalty', val: 1 },
                  { label: '0 (No Neg)', val: 0 },
                ].map((opt) => {
                  const active = (markingScheme.numericalWrong ?? markingScheme.wrong) === opt.val;
                  return (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setMarkingScheme((m) => ({ ...m, numericalWrong: opt.val }))}
                      className={`px-3.5 py-1 rounded-md transition-colors cursor-pointer ${
                        active ? 'bg-[#0F1D3A] text-white' : 'text-[#525B70] hover:text-[#0F1D3A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Exam Window Mode Toggle: Flexible vs Strict Scheduled Slot */}
            <div className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-4 md:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#0F1D3A]">
                    Exam Timing Mode
                  </p>
                  <p className="text-[11px] text-[#525B70]">
                    Choose open access anytime or a server-locked Sunday exam slot.
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-[#E5DFD3] p-0.5 bg-[#F3EFE6] text-xs font-semibold shrink-0">
                  <button
                    type="button"
                    onClick={() => setScheduleMode('flexible')}
                    className={`px-3.5 py-1.5 rounded-md transition-colors cursor-pointer ${
                      scheduleMode === 'flexible'
                        ? 'bg-[#0F1D3A] text-white'
                        : 'text-[#525B70] hover:text-[#0F1D3A]'
                    }`}
                  >
                    Flexible (Anytime)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScheduleMode('scheduled');
                      const s = new Date(`${examDate}T${startTime}:00`);
                      const e = new Date(`${examDate}T${endTime}:00`);
                      if (e.getTime() > s.getTime()) {
                        setDurationMinutes(Math.round((e.getTime() - s.getTime()) / 60000));
                      }
                    }}
                    className={`px-3.5 py-1.5 rounded-md transition-colors cursor-pointer ${
                      scheduleMode === 'scheduled'
                        ? 'bg-[#0F1D3A] text-white'
                        : 'text-[#525B70] hover:text-[#0F1D3A]'
                    }`}
                  >
                    Strict Scheduled Slot
                  </button>
                </div>
              </div>

              {scheduleMode === 'scheduled' && (
                <div className="pt-3 border-t border-[#E5DFD3] space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">
                      Presets:
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setStartTime('09:00');
                        setEndTime('12:00');
                        setDurationMinutes(180);
                      }}
                      className="text-[11px] font-semibold px-3 py-1 rounded-full bg-white border border-[#E5DFD3] hover:border-[#0F1D3A] text-[#0F1D3A] cursor-pointer"
                    >
                      9:00 AM – 12:00 PM (Shift 1)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStartTime('15:00');
                        setEndTime('18:00');
                        setDurationMinutes(180);
                      }}
                      className="text-[11px] font-semibold px-3 py-1 rounded-full bg-white border border-[#E5DFD3] hover:border-[#0F1D3A] text-[#0F1D3A] cursor-pointer"
                    >
                      3:00 PM – 6:00 PM (Shift 2)
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-mono text-[10px] font-semibold uppercase text-[#525B70] mb-1">
                        Exam Date
                      </label>
                      <input
                        type="date"
                        value={examDate}
                        onChange={(e) => setExamDate(e.target.value)}
                        className="w-full bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
                      />
                    </div>
                    <div>
                      <label className="block font-mono text-[10px] font-semibold uppercase text-[#525B70] mb-1">
                        Start Time
                      </label>
                      <input
                        type="time"
                        value={startTime}
                        onChange={(e) => {
                          setStartTime(e.target.value);
                          const s = new Date(`${examDate}T${e.target.value}:00`);
                          const end = new Date(`${examDate}T${endTime}:00`);
                          if (end.getTime() > s.getTime()) {
                            setDurationMinutes(Math.round((end.getTime() - s.getTime()) / 60000));
                          }
                        }}
                        className="w-full bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
                      />
                    </div>
                    <div>
                      <label className="block font-mono text-[10px] font-semibold uppercase text-[#525B70] mb-1">
                        End Time
                      </label>
                      <input
                        type="time"
                        value={endTime}
                        onChange={(e) => {
                          setEndTime(e.target.value);
                          const s = new Date(`${examDate}T${startTime}:00`);
                          const end = new Date(`${examDate}T${e.target.value}:00`);
                          if (end.getTime() > s.getTime()) {
                            setDurationMinutes(Math.round((end.getTime() - s.getTime()) / 60000));
                          }
                        }}
                        className="w-full bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
                      />
                    </div>
                  </div>

                  {scheduledRange.valid && scheduledRange.start && scheduledRange.end ? (
                    <div className="bg-[#FBF6EA] border border-[#C89D46]/50 rounded-lg px-3.5 py-2.5 text-xs text-[#0F1D3A]">
                      Questions stay server-locked until{' '}
                      <strong>{formatTimeShort(scheduledRange.start.getTime())}</strong>. Late
                      joiners receive remaining time until{' '}
                      <strong>{formatTimeShort(scheduledRange.end.getTime())}</strong> (
                      <span className="font-mono font-semibold">{scheduledRange.minutes} min</span>{' '}
                      slot).
                    </div>
                  ) : (
                    <p className="text-xs font-medium text-[#BE123C]">
                      End time must be at least 5 minutes after start time.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1.5">
                Student Instructions
              </label>
              <textarea
                rows={4}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-4 py-2.5 text-sm text-[#0F1D3A] focus:outline-none"
              />
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => {
                  if (!title.trim()) {
                    setError('Please enter a test title.');
                    return;
                  }
                  if (scheduleMode === 'scheduled' && !scheduledRange.valid) {
                    setError('Please choose a valid scheduled start and end time.');
                    return;
                  }
                  setError('');
                  setStep(2);
                }}
                className="inst-navy-btn inline-flex items-center gap-2 px-7 py-3 rounded-lg text-sm font-semibold cursor-pointer"
              >
                Next: PDF &amp; AI Parse
                <ArrowRight className="w-4 h-4 text-[#E6C77A]" />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 2: Upload Question PDF ── */}
        {step === 2 && (
          <div className="inst-card rounded-2xl p-6 md:p-8 space-y-6">
            <div className="text-center">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#B58A38]">
                Step 02 • PDF &amp; AI Parse
              </p>
              <h2 className="font-display text-3xl font-semibold text-[#0F1D3A] mt-0.5">
                Upload Question Paper PDF
              </h2>
              <p className="text-xs md:text-sm text-[#525B70] mt-1">
                Pages render at 2.0× locally. Diagrams &amp; Organic Chemistry options auto-crop in seconds.
              </p>
            </div>

            <UploadPage
              embedded
              onQuestionsLoaded={(parsedQuestions, pdfFile) => {
                setQuestions(parsedQuestions);
                if (pdfFile) setSourcePdfFile(pdfFile);
                setError('');
                setStep(3);
                void refreshAccess();
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E5DFD3]">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525B70] hover:text-[#0F1D3A] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" /> Back to Setup
              </button>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setQuestions(mockQuestions.map((q) => ({ ...q })));
                    setStep(3);
                  }}
                  className="inst-outline-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#B58A38]" />
                  Load Sample Questions
                </button>

                {questions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inst-navy-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    Skip to Review ({questions.length} Qs)
                    <ArrowRight className="w-3.5 h-3.5 text-[#E6C77A]" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 3: Quick-Edit Review Screen (crisp white cards for Chemistry & KaTeX) ── */}
        {step === 3 && (
          <div className="space-y-5">
            <div className="inst-card rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-2xl font-semibold text-[#0F1D3A]">
                    {title}
                  </h2>
                  <span className="font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#F3EFE6] border border-[#E5DFD3] text-[#0F1D3A]">
                    {questions.length} Qs
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {missingKeyCount > 0 ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {missingKeyCount} missing answer key
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#15803D] bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      All answers keyed
                    </span>
                  )}
                  {diagramHintCount > 0 && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#8F6B24] bg-[#FBF6EA] border border-[#C89D46]/45 px-2.5 py-0.5 rounded-full">
                      <ImageIcon className="w-3.5 h-3.5" />
                      {diagramHintCount} diagram{diagramHintCount > 1 ? 's' : ''} to check
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBulkModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FBF6EA] hover:bg-[#f4e9cc] border border-[#C89D46]/50 text-[#8F6B24] font-semibold text-xs rounded-lg cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Bulk Paste Keys
                </button>
                <button
                  type="button"
                  onClick={handleAddQuestion}
                  className="inst-outline-btn inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-xs rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Q
                </button>
              </div>
            </div>

            {/* Filter Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {[
                { key: 'all', label: `All (${questions.length})` },
                { key: 'numerical', label: `Numerical (${numericalCount})` },
                { key: 'missing_key', label: `Missing Key (${missingKeyCount})` },
                {
                  key: 'diagrams',
                  label: `Diagrams (${questions.filter((q) => q.hasImage || q.imageUrl).length})`,
                },
                ...subjects.map((sub) => ({
                  key: sub,
                  label: `${sub} (${questions.filter((q) => q.subject === sub).length})`,
                })),
              ].map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setFilterMode(pill.key)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors border cursor-pointer ${
                    filterMode === pill.key
                      ? 'bg-[#0F1D3A] text-white border-[#0F1D3A]'
                      : 'bg-white text-[#525B70] border-[#E5DFD3] hover:border-[#0F1D3A] hover:text-[#0F1D3A]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {/* Editable White Question Cards */}
            <div className="space-y-4">
              {filteredQuestions.map(({ q, globalIdx }) => {
                const qType = getQuestionType(q);
                const isMissing = q.needsAnswerKey || !isQuestionKeyed(q);

                return (
                  <div
                    key={q.id}
                    className={`inst-card rounded-2xl p-5 space-y-4 ${
                      isMissing ? 'border-amber-300 ring-1 ring-amber-200' : ''
                    }`}
                  >
                    {/* Card Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5DFD3]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[#0F1D3A] text-sm tabular-nums">
                          #{globalIdx + 1}
                        </span>
                        <select
                          value={q.subject}
                          onChange={(e) => updateQuestion(q.id, { subject: e.target.value })}
                          className="text-xs font-semibold bg-[#FAF8F4] text-[#0F1D3A] border border-[#E5DFD3] rounded-lg px-2 py-1 focus:outline-none focus:border-[#0F1D3A]"
                        >
                          {['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Botany', 'Zoology', 'General'].map(
                            (sub) => (
                              <option key={sub} value={sub}>
                                {sub}
                              </option>
                            )
                          )}
                        </select>
                        <input
                          type="number"
                          min={1}
                          value={q.questionNumber}
                          onChange={(e) =>
                            updateQuestion(q.id, {
                              questionNumber: Math.max(1, parseInt(e.target.value, 10) || 1),
                            })
                          }
                          className="w-14 text-xs font-mono font-bold bg-[#FAF8F4] text-[#0F1D3A] border border-[#E5DFD3] rounded-lg px-2 py-1 focus:outline-none focus:border-[#0F1D3A] tabular-nums"
                          title="Subject question number"
                        />
                        {/* One-Click MCQ / NUMERICAL Toggle */}
                        <div className="inline-flex rounded-lg border border-[#E5DFD3] bg-[#F3EFE6] p-0.5 text-[11px] font-bold">
                          <button
                            type="button"
                            onClick={() => toggleQuestionType(q, 'MCQ')}
                            className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                              qType === 'MCQ'
                                ? 'bg-[#0F1D3A] text-white'
                                : 'text-[#525B70] hover:text-[#0F1D3A]'
                            }`}
                          >
                            MCQ
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleQuestionType(q, 'NUMERICAL')}
                            className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                              qType === 'NUMERICAL'
                                ? 'bg-[#0F1D3A] text-white'
                                : 'text-[#525B70] hover:text-[#0F1D3A]'
                            }`}
                          >
                            NUMERICAL
                          </button>
                        </div>
                        <input
                          type="text"
                          value={q.topic || ''}
                          onChange={(e) => updateQuestion(q.id, { topic: e.target.value })}
                          placeholder="Topic (e.g. Electrostatics)"
                          className="text-xs bg-[#FAF8F4] border border-[#E5DFD3] rounded-lg px-2.5 py-1 text-[#0F1D3A] placeholder:text-[#525B70]/55 w-40 focus:outline-none focus:border-[#0F1D3A]"
                        />
                        {isMissing && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full">
                            <AlertTriangle className="w-3 h-3" /> Needs Answer Key
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!sourcePdfFile}
                          onClick={() => {
                            setCropTargetOption(null);
                            setCropQuestion(q);
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-[#FBF6EA] hover:bg-[#f4e9cc] text-[#8F6B24] border border-[#C89D46]/50 disabled:opacity-40 cursor-pointer"
                          title={
                            sourcePdfFile
                              ? 'Open PDF diagram cropper'
                              : 'Upload a PDF in Step 2 to crop diagrams'
                          }
                        >
                          <Crop className="w-3.5 h-3.5" />
                          {q.imageUrl ? 'Adjust Crop' : 'Crop Image'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteQuestion(q.id)}
                          className="p-1.5 text-[#525B70] hover:text-[#BE123C] hover:bg-rose-50 rounded-lg cursor-pointer"
                          title="Delete question"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Question text + live KaTeX preview */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold uppercase text-[#525B70]">
                            {q.segments && q.segments.length > 0
                              ? 'Question Text (edit overrides segments)'
                              : 'Question Text'}
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#525B70] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(q.isLatex)}
                              onChange={(e) => updateQuestion(q.id, { isLatex: e.target.checked })}
                              className="accent-[#0F1D3A]"
                            />
                            Pure LaTeX
                          </label>
                        </div>
                        <textarea
                          rows={5}
                          value={
                            q.segments && q.segments.length > 0 && !q.questionText
                              ? q.segments
                                  .map((s) => (s.type === 'math' ? `$${s.content}$` : s.content))
                                  .join('')
                              : q.questionText
                          }
                          onChange={(e) =>
                            updateQuestion(q.id, {
                              questionText: e.target.value,
                              segments: null,
                            })
                          }
                          className="w-full min-h-[130px] bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] rounded-lg px-3 py-2 text-sm text-[#0F1D3A] font-mono leading-relaxed focus:outline-none focus:border-[#0F1D3A]"
                        />
                      </div>

                      <div>
                        <p className="text-[11px] font-bold uppercase text-[#525B70] mb-1">
                          Live Preview
                        </p>
                        <div className="border border-[#E5DFD3] bg-white rounded-lg p-3 text-sm text-slate-900 min-h-[130px] overflow-x-auto">
                          {q.questionText || (q.segments && q.segments.length > 0) ? (
                            <MathText
                              text={q.questionText}
                              isLatex={q.isLatex}
                              segments={q.segments}
                            />
                          ) : (
                            <span className="text-slate-400 italic">Empty question</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Diagram preview or hint */}
                    {(isRenderableImageUrl(q.imageUrl) || (q.hasImage && q.imageDescription)) && (
                      <div className="flex flex-wrap items-center gap-4 bg-[#FAF8F4] border border-[#E5DFD3] rounded-lg p-3">
                        {isRenderableImageUrl(q.imageUrl) ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={q.imageUrl}
                            alt="Cropped diagram"
                            className="h-20 w-auto object-contain rounded bg-white border border-slate-200 p-1"
                          />
                        ) : (
                          <div className="flex items-center gap-2 text-xs text-[#334155]">
                            <ImageIcon className="w-4 h-4 shrink-0 text-[#B58A38]" />
                            <span>
                              <strong className="text-[#0F1D3A]">Diagram hint:</strong>{' '}
                              {q.imageDescription}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Answer Section: MCQ Options OR Numerical Value Key */}
                    {qType === 'NUMERICAL' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#FAF8F4] border border-[#E5DFD3] rounded-lg p-3.5">
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-[#525B70] mb-1">
                            Correct Numeric Answer
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={q.correctAnswer ?? ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              const valid = /^-?\d+(?:\.\d+)?$/.test(val.trim());
                              updateQuestion(q.id, {
                                correctAnswer: val,
                                correctOption: null,
                                needsAnswerKey: !valid,
                              });
                            }}
                            placeholder="e.g. 15, 2.5, -4"
                            className="w-full bg-white border border-[#E5DFD3] rounded-lg px-3 py-2 text-sm font-mono font-bold text-[#0F1D3A] placeholder:text-[#525B70]/50 focus:outline-none focus:border-[#0F1D3A]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-[#525B70] mb-1">
                            Decimal Tolerance (±)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={q.answerTolerance ?? 0}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                answerTolerance: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full bg-white border border-[#E5DFD3] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A] focus:outline-none focus:border-[#0F1D3A]"
                          />
                          <p className="text-[10px] text-[#525B70] mt-1">
                            0 for exact integer match · 0.01 recommended for decimals
                          </p>
                        </div>
                      </div>
                    ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {(() => {
                        const normQ = normalizeQuestionForRender(q);
                        return OPTION_IDS.map((optId) => {
                          const isCorrect = q.correctOption === optId;
                          const optText = normQ.optionsMap[optId] || '';
                          const optIsLatex = normQ.optionsLatexMap[optId];
                          const optImg = normQ.optionImages[optId];
                          return (
                            <div
                              key={optId}
                              className={`flex flex-col gap-2 p-2.5 rounded-lg border transition-colors ${
                                isCorrect
                                  ? 'border-emerald-300 bg-emerald-50/70'
                                  : 'border-[#E5DFD3] bg-[#FAF8F4]'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateQuestion(q.id, {
                                      correctOption: optId,
                                      correctAnswer: null,
                                      needsAnswerKey: false,
                                    })
                                  }
                                  className={`w-7 h-7 rounded-full text-xs font-black shrink-0 transition-colors cursor-pointer ${
                                    isCorrect
                                      ? 'bg-[#15803D] text-white'
                                      : 'bg-white border border-[#E5DFD3] text-[#525B70] hover:border-[#15803D]'
                                  }`}
                                  title={`Mark option ${optId} as correct`}
                                >
                                  {optId}
                                </button>
                                <input
                                  type="text"
                                  value={optText}
                                  onChange={(e) => updateOptionText(q.id, optId, e.target.value)}
                                  placeholder={optImg ? '(Visual option image)' : `Option ${optId} text`}
                                  className="flex-1 bg-white border border-[#E5DFD3] rounded-lg px-2.5 py-1 text-xs text-[#0F1D3A] placeholder:text-[#525B70]/50 min-w-0 focus:outline-none focus:border-[#0F1D3A]"
                                />
                                <button
                                  type="button"
                                  onClick={() => toggleOptionLatex(q.id, optId)}
                                  className={`text-[10px] font-bold px-1.5 py-1 rounded border shrink-0 cursor-pointer ${
                                    optIsLatex
                                      ? 'bg-[#0F1D3A] text-[#E6C77A] border-[#0F1D3A]'
                                      : 'bg-white text-[#525B70] border-[#E5DFD3] hover:text-[#0F1D3A]'
                                  }`}
                                  title="Toggle LaTeX rendering for this option"
                                >
                                  fx
                                </button>
                                <button
                                  type="button"
                                  disabled={!sourcePdfFile}
                                  onClick={() => {
                                    setCropTargetOption(optId);
                                    setCropQuestion(q);
                                  }}
                                  className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded border border-[#C89D46]/50 bg-[#FBF6EA] text-[#8F6B24] hover:bg-[#f4e9cc] disabled:opacity-35 shrink-0 cursor-pointer"
                                  title={
                                    sourcePdfFile
                                      ? optImg
                                        ? `Adjust crop for Option ${optId}`
                                        : `Crop structure for Option ${optId}`
                                      : 'Upload a PDF to crop options'
                                  }
                                >
                                  <Crop className="w-3 h-3" />
                                  {optImg ? 'Adjust' : 'Crop'}
                                </button>
                              </div>
                              {optImg && (
                                <div className="pl-9">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={optImg}
                                    alt={`Option ${optId} structure`}
                                    className="max-h-28 w-auto object-contain bg-white border border-slate-200 rounded p-1"
                                  />
                                </div>
                              )}
                            </div>
                          );
                        });
                      })()}
                    </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-between pt-4">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525B70] hover:text-[#0F1D3A] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Re-upload PDF
              </button>
            </div>

            {/* Sticky White Bottom Action Bar */}
            <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E5DFD3] shadow-[0_-4px_20px_rgba(15,29,58,0.06)]">
              {error && (
                <div className="bg-rose-50 border-b border-rose-200 px-4 md:px-6 py-2">
                  <div className="max-w-5xl mx-auto flex items-center gap-2 text-xs font-medium text-[#BE123C]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="break-words">{error}</span>
                  </div>
                </div>
              )}
              <div className="max-w-5xl mx-auto px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[#334155]">
                  <span>
                    <strong className="text-[#0F1D3A]">{questions.length}</strong> Qs
                  </span>
                  <span className="hidden sm:inline text-[#E5DFD3]">|</span>
                  <span className="hidden sm:inline text-[#525B70]">
                    {Math.round(estimatedBytes / 1024)} KB doc
                    {assetCount > 0 ? ` · ${assetCount} chunked imgs` : ''}
                  </span>
                  {missingKeyCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-semibold text-[10px]">
                      {missingKeyCount} unkeyed
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBulkModalOpen(true)}
                    className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#C89D46]/50 bg-[#FBF6EA] hover:bg-[#f4e9cc] text-[#8F6B24] text-xs font-semibold cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Paste Keys
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveTest('draft')}
                    className="inst-outline-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveTest('published')}
                    className="inst-navy-btn inline-flex items-center gap-1.5 px-5 py-2 rounded-lg text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Rocket className="w-3.5 h-3.5 text-[#E6C77A]" />
                    )}
                    Publish Test
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Modals */}
      <BulkAnswerKeyModal
        isOpen={bulkModalOpen}
        subjects={subjects}
        totalQuestions={questions.length}
        onClose={() => setBulkModalOpen(false)}
        onApply={handleBulkApply}
      />

      <DiagramCropModal
        key={cropQuestion ? `${cropQuestion.id}-${cropTargetOption || 'stem'}` : 'closed'}
        isOpen={Boolean(cropQuestion)}
        pdfFile={sourcePdfFile}
        question={cropQuestion}
        targetOption={cropTargetOption}
        initialBox={
          cropQuestion
            ? cropTargetOption
              ? cropQuestion.optionDiagramBoxes?.[cropTargetOption] ?? null
              : cropQuestion.diagramBox ?? null
            : null
        }
        initialImageUrl={
          cropQuestion
            ? cropTargetOption
              ? cropQuestion.optionImages?.[cropTargetOption] ?? null
              : cropQuestion.imageUrl ?? null
            : null
        }
        onClose={() => {
          setCropQuestion(null);
          setCropTargetOption(null);
        }}
        onSave={(qId, dataUrl, optTarget) => {
          if (optTarget) {
            setQuestions((prev) =>
              prev.map((item) => {
                if (item.id !== qId) return item;
                const nextOpts = { ...(item.optionImages || {}) };
                if (dataUrl) {
                  nextOpts[optTarget] = dataUrl;
                } else {
                  delete nextOpts[optTarget];
                }
                return {
                  ...item,
                  optionImages: Object.keys(nextOpts).length > 0 ? nextOpts : undefined,
                };
              })
            );
          } else {
            updateQuestion(qId, {
              imageUrl: dataUrl,
              hasImage:
                Boolean(dataUrl) || Boolean(questions.find((x) => x.id === qId)?.imageDescription),
            });
          }
        }}
      />
    </div>
  );
}
