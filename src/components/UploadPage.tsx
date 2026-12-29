'use client';

import { useState, useCallback, useRef } from 'react';
import {
  Upload,
  FileText,
  AlertCircle,
  CheckCircle2,
  Loader2,
  BookOpen,
  KeyRound,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';
import { Question } from '@/lib/types';
import { renderPdfPages, autoCropQuestionsFromPdf } from '@/lib/pdfAutoCrop';
import { parseBulkAnswerKey, applyAnswerKeyToQuestions } from '@/lib/answerKeyParser';
import { auth } from '@/lib/firebase';

export interface ParsePdfMeta {
  count: number;
  numericalCount?: number;
  modelUsed?: string;
  missingKeyCount?: number;
  diagramHintCount?: number;
  croppedStemCount?: number;
  croppedOptionCount?: number;
  answerKeyFileApplied?: number;
  answerKeyTextApplied?: number;
}

interface UploadPageProps {
  onQuestionsLoaded: (questions: Question[], pdfFile?: File, meta?: ParsePdfMeta) => void;
  onUseMockData?: () => void;
  embedded?: boolean;
  initialAnswerKeyText?: string;
}

type UploadState = 'idle' | 'dragging' | 'uploading' | 'success' | 'error';

const PAGES_PER_BATCH = 3;

export default function UploadPage({
  onQuestionsLoaded,
  onUseMockData,
  embedded = false,
  initialAnswerKeyText = '',
}: UploadPageProps) {
  const [uploadState, setUploadState] = useState<UploadState>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [fileName, setFileName] = useState('');
  const [questionCount, setQuestionCount] = useState(0);
  const [parseMeta, setParseMeta] = useState<ParsePdfMeta | null>(null);
  const [progress, setProgress] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [apiKeyMissing, setApiKeyMissing] = useState(false);

  const [showAnswerKeyOptions, setShowAnswerKeyOptions] = useState(Boolean(initialAnswerKeyText));
  const [answerKeyText, setAnswerKeyText] = useState(initialAnswerKeyText);
  const [answerKeyFile, setAnswerKeyFile] = useState<File | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const answerKeyInputRef = useRef<HTMLInputElement>(null);

  const processFile = useCallback(
    async (file: File) => {
      if (!file || file.type !== 'application/pdf') {
        setErrorMessage('Please upload a valid PDF file.');
        setUploadState('error');
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        setErrorMessage('PDF must be under 20 MB.');
        setUploadState('error');
        return;
      }

      setFileName(file.name);
      setUploadState('uploading');
      setProgress('Rendering PDF pages at high resolution (2.0×) for crisp structures...');
      setProgressPct(10);
      setErrorMessage('');
      setApiKeyMissing(false);

      try {
        const currentUser = auth?.currentUser;
        if (!currentUser) {
          throw new Error('Please sign in to your Teacher Portal before uploading a PDF.');
        }
        const idToken = await currentUser.getIdToken();

        // 1. Render all PDF pages client-side via pdfjs-dist
        const rendered = await renderPdfPages(file, (pg, total) => {
          setProgress(`Rendering page ${pg} of ${total}...`);
          setProgressPct(Math.round(5 + (pg / total) * 25));
        });

        // 2. Send lightweight 1.0x page images to Gemini in batches of 3 pages for accurate box_2d
        const allQuestions: Question[] = [];
        let lastModelUsed = '';
        const totalBatches = Math.ceil(rendered.previewImages.length / PAGES_PER_BATCH);

        for (let b = 0; b < totalBatches; b++) {
          const slice = rendered.previewImages.slice(
            b * PAGES_PER_BATCH,
            (b + 1) * PAGES_PER_BATCH
          );
          const startPg = slice[0].page;
          const endPg = slice[slice.length - 1].page;
          setProgress(
            `Analyzing pages ${startPg}${endPg > startPg ? `–${endPg}` : ''} of ${rendered.numPages} with Gemini...`
          );
          setProgressPct(Math.round(30 + ((b + 0.3) / totalBatches) * 50));

          const res = await fetch('/api/parse-pdf', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              pageImages: slice,
              pageNumbers: slice.map((s) => s.page),
              finalizeQuota: b === totalBatches - 1,
            }),
          });

          const data = await res.json();
          if (!res.ok) {
            if (typeof data.error === 'string' && data.error.includes('GEMINI_API_KEY')) {
              setApiKeyMissing(true);
            }
            throw new Error(data.error || `Failed analyzing pages ${startPg}–${endPg}.`);
          }

          if (data.modelUsed) lastModelUsed = data.modelUsed;
          if (Array.isArray(data.questions)) {
            allQuestions.push(...data.questions);
          }
        }

        if (allQuestions.length === 0) {
          throw new Error('No questions could be extracted from this PDF.');
        }

        // Re-index question IDs sequentially and per-subject numbers cleanly
        const subjectCounters: Record<string, number> = {};
        let normalizedQuestions: Question[] = allQuestions.map((q, idx) => {
          const nextNum = (subjectCounters[q.subject] ?? 0) + 1;
          subjectCounters[q.subject] = nextNum;
          return {
            ...q,
            id: `q${idx + 1}`,
            questionNumber: nextNum,
          };
        });

        // 3. Apply optional Answer Key PDF/Image file
        let answerKeyFileApplied = 0;
        if (answerKeyFile) {
          setProgress('Parsing attached answer key file...');
          setProgressPct(84);
          try {
            const fd = new FormData();
            fd.append('answerKeyOnly', 'true');
            fd.append('answerKeyFile', answerKeyFile);
            const kRes = await fetch('/api/parse-pdf', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${idToken}`,
              },
              body: fd,
            });
            if (kRes.ok) {
              const kData = await kRes.json();
              if (kData.answerKeyMap && Object.keys(kData.answerKeyMap).length > 0) {
                const merged = applyAnswerKeyToQuestions(
                  normalizedQuestions,
                  kData.answerKeyMap,
                  { mode: 'global' }
                );
                normalizedQuestions = merged.updated;
                answerKeyFileApplied = merged.appliedCount;
              }
            }
          } catch {
            // Non-fatal
          }
        }

        // 4. Apply optional pasted bulk answer key text
        let answerKeyTextApplied = 0;
        if (answerKeyText.trim()) {
          const parsedTextKey = parseBulkAnswerKey(answerKeyText);
          if (parsedTextKey.parsedCount > 0) {
            const merged = applyAnswerKeyToQuestions(
              normalizedQuestions,
              parsedTextKey.map,
              { mode: 'global' }
            );
            normalizedQuestions = merged.updated;
            answerKeyTextApplied = merged.appliedCount;
          }
        }

        // 5. Auto-crop ALL stem diagrams & option chemical structures client-side!
        setProgress('Auto-cropping diagrams & chemical structures...');
        setProgressPct(92);
        const cropped = autoCropQuestionsFromPdf(normalizedQuestions, rendered.canvases);
        normalizedQuestions = cropped.questions;

        const meta: ParsePdfMeta = {
          count: normalizedQuestions.length,
          numericalCount: normalizedQuestions.filter((q) => q.questionType === 'NUMERICAL').length,
          modelUsed: lastModelUsed || undefined,
          missingKeyCount: normalizedQuestions.filter((q) => q.needsAnswerKey).length,
          diagramHintCount: normalizedQuestions.filter((q) => q.hasImage && !q.imageUrl).length,
          croppedStemCount: cropped.croppedStemCount,
          croppedOptionCount: cropped.croppedOptionCount,
          answerKeyFileApplied,
          answerKeyTextApplied,
        };

        setQuestionCount(meta.count);
        setParseMeta(meta);
        setProgressPct(100);
        setUploadState('success');
        setProgress('');

        setTimeout(() => {
          onQuestionsLoaded(normalizedQuestions, file, meta);
        }, embedded ? 700 : 1100);
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Network error. Is the server running?'
        );
        setUploadState('error');
      }
    },
    [answerKeyFile, answerKeyText, onQuestionsLoaded, embedded]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setUploadState('idle');
      const file = e.dataTransfer.files[0];
      if (file) processFile(file);
    },
    [processFile]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = '';
  };

  const handleAnswerKeyFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setAnswerKeyFile(file);
    e.target.value = '';
  };

  const isUploading = uploadState === 'uploading';
  const isSuccess = uploadState === 'success';
  const isError = uploadState === 'error';
  const isDragging = uploadState === 'dragging';

  const uploaderContent = (
    <div className="w-full max-w-2xl mx-auto space-y-4">
      {/* Optional Answer Key Accordion */}
      <div className="inst-card rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAnswerKeyOptions((prev) => !prev)}
          className="w-full flex items-center justify-between px-5 py-3.5 text-left text-xs font-semibold text-[#0F1D3A] hover:bg-[#FAF8F4] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#B58A38]" />
            Optional: Attach Answer Key (PDF / Image or Bulk Paste)
            {(answerKeyFile || answerKeyText.trim()) && (
              <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-[#15803D] border border-emerald-200">
                Attached
              </span>
            )}
          </span>
          {showAnswerKeyOptions ? (
            <ChevronUp className="w-4 h-4 text-[#525B70]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#525B70]" />
          )}
        </button>

        {showAnswerKeyOptions && (
          <div className="px-5 pb-4 pt-3 space-y-3 border-t border-[#E5DFD3] bg-[#FAF8F4]">
            <div>
              <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1.5">
                Mixed MCQ &amp; Numerical Key (e.g. 1-A, 2-C, 21-15, 22-2.5, 23--4)
              </label>
              <textarea
                rows={2}
                value={answerKeyText}
                onChange={(e) => setAnswerKeyText(e.target.value)}
                placeholder="1-A, 2-C, 3-B, ..., 21-15, 22-2.5"
                className="w-full rounded-lg border border-[#E5DFD3] bg-white px-3.5 py-2 text-xs font-mono text-[#0F1D3A] placeholder-[#525B70]/50 focus:outline-none focus:border-[#0F1D3A]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={answerKeyInputRef}
                type="file"
                accept="application/pdf,image/*"
                className="hidden"
                onChange={handleAnswerKeyFileChange}
              />
              <button
                type="button"
                onClick={() => answerKeyInputRef.current?.click()}
                className="inst-outline-btn inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-lg cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#B58A38]" />
                {answerKeyFile ? 'Replace Key File' : 'Upload Answer Key PDF / Image'}
              </button>
              {answerKeyFile && (
                <span className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-full bg-white border border-[#E5DFD3] text-[#0F1D3A]">
                  {answerKeyFile.name}
                  <button
                    type="button"
                    onClick={() => setAnswerKeyFile(null)}
                    className="hover:text-[#BE123C] cursor-pointer"
                    aria-label="Remove answer key file"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Drag-and-Drop PDF Upload Vault */}
      <div
        onDrop={handleDrop}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isUploading && !isSuccess) setUploadState('dragging');
        }}
        onDragLeave={() => {
          if (uploadState === 'dragging') setUploadState('idle');
        }}
        onClick={() => !isUploading && !isSuccess && fileInputRef.current?.click()}
        className={`relative rounded-2xl border-2 border-dashed p-10 md:p-12 text-center cursor-pointer transition-all bg-white shadow-xs
          ${isDragging ? 'border-[#0F1D3A] bg-[#FBF6EA]/60 scale-[1.01]' : ''}
          ${isUploading ? 'border-[#C89D46] cursor-not-allowed' : ''}
          ${isSuccess ? 'border-[#15803D] cursor-default' : ''}
          ${isError ? 'border-[#BE123C]' : ''}
          ${!isDragging && !isUploading && !isSuccess && !isError ? 'border-[#E5DFD3] hover:border-[#C89D46]' : ''}
        `}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={handleFileChange}
        />

        <div
          className={`mx-auto w-14 h-14 rounded-xl flex items-center justify-center mb-4 border ${
            isSuccess
              ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
              : isError
              ? 'bg-rose-50 border-rose-200 text-[#BE123C]'
              : 'bg-[#FBF6EA] border-[#C89D46]/45 text-[#B58A38]'
          }`}
        >
          {isUploading && <Loader2 className="w-6 h-6 animate-spin text-[#B58A38]" />}
          {isSuccess && <CheckCircle2 className="w-6 h-6" />}
          {isError && <AlertCircle className="w-6 h-6" />}
          {!isUploading && !isSuccess && !isError && <Upload className="w-6 h-6" />}
        </div>

        {isUploading && (
          <div className="space-y-2">
            <p className="font-semibold text-base text-[#0F1D3A]">
              Digitizing &amp; Auto-Cropping Structures...
            </p>
            <p className="text-xs text-[#525B70]">{progress}</p>
            <div className="mt-4 h-1.5 bg-[#F3EFE6] rounded-full overflow-hidden w-64 mx-auto">
              <div
                className="h-full bg-[#0F1D3A] rounded-full transition-all duration-300"
                style={{ width: `${Math.max(8, progressPct)}%` }}
              />
            </div>
            <p className="font-mono text-[10px] font-semibold tabular-nums text-[#B58A38]">
              {progressPct}%
            </p>
          </div>
        )}

        {isSuccess && (
          <div className="space-y-2">
            <p className="font-display text-3xl md:text-4xl font-semibold text-[#15803D]">
              {questionCount} Questions Ready
            </p>
            <p className="text-xs font-mono text-[#525B70]">{fileName}</p>
            {parseMeta && (
              <div className="pt-1 flex flex-wrap justify-center gap-2 text-[11px] font-mono">
                {(parseMeta.croppedStemCount ?? 0) > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#FBF6EA] border border-[#C89D46]/40 text-[#8F6B24]">
                    {parseMeta.croppedStemCount} stem diagrams cropped
                  </span>
                )}
                {(parseMeta.croppedOptionCount ?? 0) > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#FBF6EA] border border-[#C89D46]/40 text-[#8F6B24]">
                    {parseMeta.croppedOptionCount} option structures cropped
                  </span>
                )}
                {(parseMeta.numericalCount ?? 0) > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#F3EFE6] text-[#0F1D3A]">
                    {parseMeta.numericalCount} numerical
                  </span>
                )}
                {(parseMeta.missingKeyCount ?? 0) > 0 ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
                    {parseMeta.missingKeyCount} missing key
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[#15803D]">
                    all keys mapped
                  </span>
                )}
              </div>
            )}
            <p className="text-xs text-[#525B70] pt-1">
              {embedded ? 'Opening question review editor...' : 'Launching NTA exam hall...'}
            </p>
          </div>
        )}

        {isError && (
          <div className="space-y-2">
            <p className="font-semibold text-base text-[#BE123C]">Upload Failed</p>
            <p className="text-xs text-[#BE123C]/90 max-w-md mx-auto">{errorMessage}</p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setUploadState('idle');
              }}
              className="mt-2 underline text-xs font-semibold text-[#0F1D3A] cursor-pointer"
            >
              Try again
            </button>
          </div>
        )}

        {!isUploading && !isSuccess && !isError && (
          <div>
            <p className="font-display text-3xl font-medium text-[#0F1D3A] mb-1.5">
              {isDragging ? 'Release to ingest PDF' : 'Drop your question PDF'}
            </p>
            <p className="text-xs text-[#525B70] mb-6">
              Auto-crops circuits, graphs &amp; Organic Chemistry structures · Max 20 MB
            </p>
            <div className="inst-navy-btn inline-flex items-center gap-2 px-6 py-2.5 rounded-lg text-xs font-semibold">
              <FileText className="w-3.5 h-3.5 text-[#E6C77A]" />
              Choose Question PDF
            </div>
          </div>
        )}
      </div>

      {apiKeyMissing && (
        <div className="bg-[#FBF6EA] border border-[#C89D46]/45 rounded-xl p-4 flex gap-3 items-start text-[#0F1D3A]">
          <AlertCircle className="w-4 h-4 text-[#B58A38] shrink-0 mt-0.5" />
          <p className="text-xs leading-relaxed">
            Set <code>GEMINI_API_KEY</code> in <code>.env.local</code> (free key from{' '}
            <a
              href="https://aistudio.google.com/app/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold"
            >
              aistudio.google.com
            </a>
            ) and restart the server.
          </p>
        </div>
      )}

      {onUseMockData && !embedded && (
        <div className="pt-2">
          <button
            type="button"
            onClick={onUseMockData}
            className="inst-outline-btn w-full flex items-center justify-center gap-2 py-3 px-6 rounded-lg font-semibold text-xs cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#B58A38]" />
            Skip Upload — Try Sample JEE Main Paper (MCQ + Numerical)
          </button>
        </div>
      )}
    </div>
  );

  if (embedded) return uploaderContent;

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#FAF8F4] inst-paper-grid text-[#0F1D3A] flex flex-col items-center justify-center px-5 py-14">
      <div className="text-center mb-8 max-w-xl">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[#B58A38] mb-2">
          AI PDF-to-CBT Studio
        </p>
        <h1 className="font-display text-3xl md:text-5xl font-semibold text-[#0F1D3A] leading-tight">
          Convert a PDF into an{' '}
          <em className="italic font-medium text-[#B58A38]">NTA-grade</em> exam.
        </h1>
        <p className="text-sm text-[#525B70] mt-3 leading-relaxed">
          Renders pages in-browser, detects MCQs and Section B numericals, and automatically crops
          chemical structures &amp; diagrams.
        </p>
      </div>
      <div className="w-full">{uploaderContent}</div>
    </div>
  );
}
