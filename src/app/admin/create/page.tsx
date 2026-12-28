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
import { extractAssetsFromQuestions } from '@/lib/firestoreTests';
import { mockQuestions } from '@/lib/data';
import UploadPage from '@/components/UploadPage';
import { DiagramCropModal } from '@/components/DiagramCropModal';
import { BulkAnswerKeyModal } from '@/components/BulkAnswerKeyModal';
import {
  ExamPreset,
  InstituteProfile,
  MarkingScheme,
  OptionId,
  Question,
  Subject,
} from '@/lib/types';
import { InlineMath } from 'react-katex';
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
  const { user, loading: authLoading, isFirebaseConfigured } = useTeacherAuth();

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
      prev.map((q) =>
        q.id === qId && q.options
          ? {
              ...q,
              options: q.options.map((o) => (o.id === optId ? { ...o, text } : o)),
            }
          : q
      )
    );
  };

  const toggleOptionLatex = (qId: string, optId: string) => {
    setQuestions((prev) =>
      prev.map((q) =>
        q.id === qId && q.options
          ? {
              ...q,
              options: q.options.map((o) =>
                o.id === optId ? { ...o, isLatex: !o.isLatex } : o
              ),
            }
          : q
      )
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

  const handleSaveTest = async (status: 'draft' | 'published') => {
    if (!user) return;
    if (!title.trim()) {
      setError('Please enter a test title.');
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
      await createTest({
        teacherUid: user.uid,
        instituteName: institute?.name || 'Coaching Institute',
        instituteLogo: institute?.logoDataUrl || null,
        primaryColor: institute?.primaryColor || '#4f46e5',
        joinCode,
        title: title.trim(),
        examPreset,
        durationMinutes: Math.max(5, durationMinutes),
        markingScheme,
        status,
        instructions: instructions.trim(),
        questions,
        createdAt: Date.now(),
      });
      router.push('/admin');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save test to Firestore.');
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || (!user && isFirebaseConfigured)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="w-8 h-8 animate-spin text-[#B59352]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#0F1115] pb-28">
      {/* Obsidian Top Bar */}
      <header className="bg-[#0F1115] text-white sticky top-0 z-30 border-b border-white/10">
        <div className="max-w-6xl mx-auto px-5 md:px-8 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="p-2 rounded-full bg-white/10 hover:bg-white/15 text-white/75 hover:text-white transition-colors"
              title="Back to workspace"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-sm md:text-base font-semibold leading-tight">
                Test Builder
              </h1>
              <p className="text-[11px] font-mono text-white/45">
                Step {step} / 3 ·{' '}
                {step === 1
                  ? 'Configuration'
                  : step === 2
                  ? 'Upload Paper PDF'
                  : 'Review & Publish'}
              </p>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono">
            {[
              { n: 1, label: '01 Details' },
              { n: 2, label: '02 Upload' },
              { n: 3, label: '03 Review' },
            ].map((s) => (
              <button
                key={s.n}
                type="button"
                disabled={s.n === 3 && questions.length === 0}
                onClick={() => setStep(s.n as 1 | 2 | 3)}
                className={`px-3 py-1.5 rounded-full transition-colors disabled:opacity-35 cursor-pointer ${
                  step === s.n
                    ? 'bg-[#C6A86B] text-[#0F1115] font-bold'
                    : step > s.n
                    ? 'bg-white/10 text-emerald-300'
                    : 'bg-transparent text-white/45'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 md:px-6 py-6 md:py-8">
        {error && (
          <div className="mb-5 bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* ── STEP 1: Configure Exam Details & Preset ── */}
        {step === 1 && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 md:p-8 space-y-6">
            <div>
              <h2 className="text-xl font-black text-slate-800">1. Exam Details &amp; Pattern</h2>
              <p className="text-sm text-slate-500 mt-1">
                Pick an exam preset or customize duration and marking scheme.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                Test Title *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Sunday JEE Main Full Mock #12"
                className="w-full border border-slate-300 rounded-xl px-4 py-3 text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#B59352]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-2">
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
                      className={`text-left p-4 rounded-xl border-2 transition-all ${
                        active
                          ? 'border-[#0F1115] bg-[#FAF9F6] shadow-xs'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <p className="font-bold text-slate-800 text-sm">{p.label}</p>
                      <p className="text-xs text-[#B59352] font-semibold mt-0.5">{p.shortLabel}</p>
                      <p className="text-[11px] text-slate-500 mt-1.5">{p.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Duration (min)
                </label>
                <input
                  type="number"
                  min={5}
                  max={360}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Math.max(5, Number(e.target.value) || 60))}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-green-700 mb-1">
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
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-red-600 mb-1">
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
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Skipped Marks
                </label>
                <input
                  type="number"
                  value={markingScheme.unattempted}
                  onChange={(e) =>
                    setMarkingScheme((m) => ({ ...m, unattempted: Number(e.target.value) || 0 }))
                  }
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800"
                />
              </div>
            </div>

            {/* Optional Numerical Negative Marking Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
              <div>
                <p className="text-xs font-bold text-slate-700">Numerical Value (Section B) Negative Marking</p>
                <p className="text-[11px] text-slate-500">Choose whether wrong numerical/integer answers deduct −1 or 0.</p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-white text-xs font-bold">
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
                      className={`px-3 py-1 rounded-md transition-colors ${
                        active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                Student Instructions
              </label>
              <textarea
                rows={4}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="w-full border border-slate-300 rounded-xl px-4 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#B59352]"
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
                  setError('');
                  setStep(2);
                }}
                className="inline-flex items-center gap-2 bg-[#0F1115] hover:bg-[#1a1e26] text-[#FAF9F6] font-semibold px-6 py-3 rounded-full text-sm transition-colors cursor-pointer"
              >
                Next: Upload Question PDF
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 2: Upload Question PDF ── */}
        {step === 2 && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 md:p-8 space-y-6">
            <div className="text-center">
              <h2 className="text-xl font-black text-slate-800">2. Upload Question Paper PDF</h2>
              <p className="text-sm text-slate-500 mt-1">
                Gemini AI extracts questions, LaTeX, topics &amp; diagram hints. Attach an optional
                answer key now or paste it in Step 3.
              </p>
            </div>

            <UploadPage
              embedded
              onQuestionsLoaded={(parsedQuestions, pdfFile) => {
                setQuestions(parsedQuestions);
                if (pdfFile) setSourcePdfFile(pdfFile);
                setError('');
                setStep(3);
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-800"
              >
                <ArrowLeft className="w-4 h-4" /> Back to Details
              </button>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setQuestions(mockQuestions.map((q) => ({ ...q })));
                    setStep(3);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#B59352]" />
                  Load Sample Questions
                </button>

                {questions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F1115] text-[#FAF9F6] rounded-full text-xs font-semibold hover:bg-[#1a1e26] cursor-pointer"
                  >
                    Skip to Review ({questions.length} Qs)
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 3: Quick-Edit Review Screen ── */}
        {step === 3 && (
          <div className="space-y-5">
            {/* Sticky Action Summary Bar */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-black text-slate-800 text-lg">{title}</h2>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                    {questions.length} Qs
                  </span>
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      estimatedBytes > FIRESTORE_SAFE_LIMIT
                        ? 'bg-red-100 text-red-700'
                        : 'bg-green-100 text-green-700'
                    }`}
                  >
                    {Math.round(estimatedBytes / 1024)} / 900 KB
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {missingKeyCount > 0 ? (
                    <span className="inline-flex items-center gap-1 font-bold text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {missingKeyCount} missing answer key
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-bold text-green-700 bg-green-100 px-2.5 py-0.5 rounded-full">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      All answers keyed
                    </span>
                  )}
                  {diagramHintCount > 0 && (
                    <span className="inline-flex items-center gap-1 font-bold text-blue-700 bg-blue-100 px-2.5 py-0.5 rounded-full">
                      <ImageIcon className="w-3.5 h-3.5" />
                      {diagramHintCount} diagram{diagramHintCount > 1 ? 's' : ''} to crop
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBulkModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold text-xs rounded-xl transition-colors"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Bulk Paste Answer Key
                </button>
                <button
                  type="button"
                  onClick={handleAddQuestion}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Q
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveTest('draft')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl transition-colors disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveTest('published')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F1115] hover:bg-[#1a1e26] text-[#FAF9F6] font-semibold text-xs rounded-full transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Rocket className="w-3.5 h-3.5" />
                  )}
                  Publish Test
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
                  className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors border ${
                    filterMode === pill.key
                      ? 'bg-[#0F1115] text-[#FAF9F6] border-[#0F1115]'
                      : 'bg-white text-[#0F1115]/70 border-[#0F1115]/12 hover:border-[#0F1115]/35'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {/* Editable Question Cards */}
            <div className="space-y-4">
              {filteredQuestions.map(({ q, globalIdx }) => {
                const qType = getQuestionType(q);
                const isMissing = q.needsAnswerKey || !isQuestionKeyed(q);

                return (
                  <div
                    key={q.id}
                    className={`bg-white rounded-2xl border-2 p-5 shadow-sm space-y-4 ${
                      isMissing ? 'border-amber-300' : 'border-slate-200'
                    }`}
                  >
                    {/* Card Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-slate-800 text-sm">
                          #{globalIdx + 1}
                        </span>
                        <select
                          value={q.subject}
                          onChange={(e) => updateQuestion(q.id, { subject: e.target.value })}
                          className="text-xs font-semibold bg-[#F7F5F0] text-[#0F1115] border border-[#0F1115]/15 rounded-lg px-2 py-1"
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
                          className="w-14 text-xs font-bold border border-slate-200 rounded-lg px-2 py-1"
                          title="Subject question number"
                        />
                        {/* One-Click MCQ / NUMERICAL Toggle */}
                        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold">
                          <button
                            type="button"
                            onClick={() => toggleQuestionType(q, 'MCQ')}
                            className={`px-2 py-0.5 rounded-md transition-colors ${
                              qType === 'MCQ' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                            }`}
                          >
                            MCQ
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleQuestionType(q, 'NUMERICAL')}
                            className={`px-2 py-0.5 rounded-md transition-colors ${
                              qType === 'NUMERICAL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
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
                          className="text-xs border border-slate-200 rounded-lg px-2.5 py-1 text-slate-600 w-40"
                        />
                        {isMissing && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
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
                          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 disabled:opacity-40"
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
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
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
                          <label className="text-[11px] font-bold uppercase text-slate-500">
                            {q.segments && q.segments.length > 0
                              ? 'Question Text (edit overrides segments)'
                              : 'Question Text'}
                          </label>
                          <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(q.isLatex)}
                              onChange={(e) => updateQuestion(q.id, { isLatex: e.target.checked })}
                            />
                            Pure LaTeX
                          </label>
                        </div>
                        <textarea
                          rows={2}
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
                          className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-800 font-mono focus:outline-none focus:ring-2 focus:ring-[#B59352]"
                        />
                      </div>

                      <div>
                        <p className="text-[11px] font-bold uppercase text-slate-500 mb-1">
                          Live Preview
                        </p>
                        <div className="border border-slate-200 bg-slate-50 rounded-xl p-3 text-sm text-slate-800 min-h-[68px] overflow-x-auto">
                          {q.segments && q.segments.length > 0 ? (
                            q.segments.map((seg, i) =>
                              seg.type === 'math' ? (
                                <InlineMath key={i} math={seg.content} />
                              ) : (
                                <span key={i} style={{ whiteSpace: 'pre-wrap' }}>
                                  {seg.content}
                                </span>
                              )
                            )
                          ) : q.isLatex && q.questionText ? (
                            <InlineMath math={q.questionText} />
                          ) : (
                            <span style={{ whiteSpace: 'pre-wrap' }}>
                              {q.questionText || 'Empty question'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Diagram preview or hint */}
                    {(q.imageUrl || (q.hasImage && q.imageDescription)) && (
                      <div className="flex flex-wrap items-center gap-4 bg-blue-50 border border-blue-200 rounded-xl p-3">
                        {q.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={q.imageUrl}
                            alt="Cropped diagram"
                            className="h-20 w-auto object-contain rounded bg-white border border-slate-200 p-1"
                          />
                        ) : (
                          <div className="flex items-center gap-2 text-xs text-blue-800">
                            <ImageIcon className="w-4 h-4 shrink-0" />
                            <span>
                              <strong>Diagram hint:</strong> {q.imageDescription}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Answer Section: MCQ Options OR Numerical Value Key */}
                    {qType === 'NUMERICAL' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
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
                            className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#B59352]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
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
                            className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono text-slate-800"
                          />
                          <p className="text-[10px] text-slate-500 mt-1">
                            0 for exact integer match · 0.01 recommended for decimals
                          </p>
                        </div>
                      </div>
                    ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {(q.options || []).map((opt) => {
                        const isCorrect = q.correctOption === opt.id;
                        const optId = opt.id as OptionId;
                        const optImg = q.optionImages?.[optId];
                        return (
                          <div
                            key={opt.id}
                            className={`flex flex-col gap-2 p-2.5 rounded-xl border ${
                              isCorrect
                                ? 'border-green-400 bg-green-50'
                                : 'border-slate-200 bg-slate-50'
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
                                    ? 'bg-green-600 text-white'
                                    : 'bg-white border border-slate-300 text-slate-600 hover:border-green-500'
                                }`}
                                title={`Mark option ${opt.id} as correct`}
                              >
                                {opt.id}
                              </button>
                              <input
                                type="text"
                                value={opt.text}
                                onChange={(e) => updateOptionText(q.id, opt.id, e.target.value)}
                                placeholder={optImg ? '(Visual option image)' : `Option ${opt.id} text`}
                                className="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-800 min-w-0"
                              />
                              <button
                                type="button"
                                onClick={() => toggleOptionLatex(q.id, opt.id)}
                                className={`text-[10px] font-bold px-1.5 py-1 rounded border shrink-0 cursor-pointer ${
                                  opt.isLatex
                                    ? 'bg-[#0F1115] text-[#C6A86B] border-[#0F1115]'
                                    : 'bg-white text-slate-400 border-slate-200'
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
                                className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-35 shrink-0 cursor-pointer"
                                title={
                                  sourcePdfFile
                                    ? optImg
                                      ? `Adjust crop for Option ${opt.id}`
                                      : `Crop structure for Option ${opt.id}`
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
                                  alt={`Option ${opt.id} structure`}
                                  className="max-h-28 w-auto object-contain bg-white border border-slate-200 rounded p-1"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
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
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F1115]/60 hover:text-[#0F1115] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Re-upload PDF
              </button>
            </div>

            {/* Floating Liquid Glass Publish Dock */}
            <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-4xl">
              <div className="liquid-glass rounded-full px-4 md:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[#0F1115]/75">
                  <span>
                    <strong className="text-[#0F1115]">{questions.length}</strong> Qs
                  </span>
                  <span className="hidden sm:inline text-[#0F1115]/25">|</span>
                  <span className="hidden sm:inline">
                    {Math.round(estimatedBytes / 1024)} KB doc
                    {assetCount > 0 ? ` · ${assetCount} chunked imgs` : ''}
                  </span>
                  {missingKeyCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-semibold text-[10px]">
                      {missingKeyCount} unkeyed
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBulkModalOpen(true)}
                    className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-[#0F1115]/15 bg-white/80 hover:bg-white text-[#0F1115] text-xs font-semibold cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#B59352]" />
                    Paste Keys
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveTest('draft')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#0F1115]/15 bg-white/80 hover:bg-white text-[#0F1115] text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveTest('published')}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#0F1115] hover:bg-[#1a1e26] text-[#FAF9F6] text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C6A86B]" />
                    ) : (
                      <Rocket className="w-3.5 h-3.5 text-[#C6A86B]" />
                    )}
                    Publish Live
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
