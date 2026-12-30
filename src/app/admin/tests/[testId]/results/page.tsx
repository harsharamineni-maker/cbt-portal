'use client';

import React, { useEffect, useMemo, useState, use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTeacherAuth } from '@/lib/useTeacherAuth';
import { getTestById, getTestSubmissions } from '@/lib/firestoreHelpers';
import {
  rankSubmissions,
  downloadRankListPdf,
  buildWhatsAppRankMessage,
  downloadFullCsv,
} from '@/lib/exportUtils';
import { formatDurationCompact, hasValidAnswerForQuestion, isAnswerCorrect, isQuestionKeyed } from '@/lib/scoring';
import { SubmissionDocument, TestDocument } from '@/lib/types';
import {
  ArrowLeft,
  Download,
  MessageSquareShare,
  FileSpreadsheet,
  Users,
  ShieldAlert,
  AlertTriangle,
  Loader2,
  Check,
  Search,
  AlertCircle,
} from 'lucide-react';

export default function TeacherTestResultsPage({
  params,
}: {
  params: Promise<{ testId: string }>;
}) {
  const { testId } = use(params);
  const router = useRouter();
  const { user, loading: authLoading, isFirebaseConfigured } = useTeacherAuth();

  const [test, setTest] = useState<TestDocument | null>(null);
  const [submissions, setSubmissions] = useState<SubmissionDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('ALL');
  const [copiedWa, setCopiedWa] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    if (!authLoading && isFirebaseConfigured && !user) {
      router.replace('/admin/login');
    }
  }, [authLoading, isFirebaseConfigured, user, router]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');
      try {
        const [t, subs] = await Promise.all([
          getTestById(testId),
          getTestSubmissions(testId),
        ]);
        if (cancelled) return;
        if (!t) {
          setError('Test not found.');
          return;
        }
        if (t.teacherUid !== user!.uid) {
          setError('You do not have permission to view results for this test.');
          return;
        }
        setTest(t);
        setSubmissions(subs);
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load test results.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [user, testId]);

  const ranked = useMemo(() => rankSubmissions(submissions), [submissions]);

  const subjects = useMemo(
    () => (test ? Array.from(new Set((test.questions || []).map((q) => q.subject || 'General'))) : []),
    [test]
  );

  const batches = useMemo(
    () =>
      Array.from(
        new Set(submissions.map((s) => (s.batchName || 'General').trim()).filter(Boolean))
      ),
    [submissions]
  );

  const filteredRanked = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ranked.filter((s) => {
      const batchMatch = batchFilter === 'ALL' || (s.batchName || 'General') === batchFilter;
      const textMatch =
        !q ||
        (s.studentName || '').toLowerCase().includes(q) ||
        (s.rollNumber || '').toLowerCase().includes(q);
      return batchMatch && textMatch;
    });
  }, [ranked, search, batchFilter]);

  const kpis = useMemo(() => {
    const total = ranked.length;
    if (total === 0) {
      return { total: 0, avgScore: '0', highest: 0, maxScore: 0, avgAcc: 0, flagged: 0 };
    }
    const maxScore = ranked[0].maxScore || 0;
    const avgScore = (ranked.reduce((s, r) => s + r.score, 0) / total).toFixed(1);
    const highest = ranked[0].score;
    const avgAcc = Math.round(ranked.reduce((s, r) => s + r.accuracy, 0) / total);
    const flagged = ranked.filter((r) => (r.tabSwitchCount || 0) > 0).length;
    return { total, avgScore, highest, maxScore, avgAcc, flagged };
  }, [ranked]);

  const mostMissedQuestions = useMemo(() => {
    if (!test || submissions.length === 0) return [];
    return (test.questions || [])
      .filter((q) => isQuestionKeyed(q))
      .map((q, idx) => {
        let wrong = 0;
        let skipped = 0;
        submissions.forEach((s) => {
          const ans = s.answers?.[q.id];
          if (!hasValidAnswerForQuestion(q, ans)) skipped++;
          else if (!isAnswerCorrect(q, ans)) wrong++;
        });
        const missed = wrong + skipped;
        const missPct = Math.round((missed / submissions.length) * 100);
        return {
          globalIndex: idx + 1,
          subject: q.subject,
          qNum: q.questionNumber,
          topic: q.topic || q.subject,
          wrong,
          skipped,
          missPct,
        };
      })
      .sort((a, b) => b.missPct - a.missPct || b.wrong - a.wrong)
      .slice(0, 5);
  }, [test, submissions]);

  const handleCopyWhatsApp = async () => {
    if (!test) return;
    const msg = buildWhatsAppRankMessage(test, ranked);
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2500);
    } catch {
      // Ignored
    }
  };

  const handleDownloadPdf = async () => {
    if (!test) return;
    setExportingPdf(true);
    try {
      await downloadRankListPdf(test, ranked);
    } finally {
      setExportingPdf(false);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#B58A38]" />
      </div>
    );
  }

  if (error || !test) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center p-6">
        <div className="inst-card rounded-2xl p-8 max-w-md text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-[#BE123C] mx-auto" />
          <h1 className="font-display text-2xl text-[#0F1D3A]">{error || 'Test not found'}</h1>
          <Link href="/admin" className="inst-navy-btn inline-block px-5 py-2.5 rounded-lg text-xs font-semibold">
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const top3 = ranked.slice(0, 3);
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean);

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#0F1D3A] pb-16">
      {/* Institutional Navy Header */}
      <header className="sticky top-0 z-30 bg-[#0F1D3A] text-white border-b-2 border-[#C89D46]">
        <div className="max-w-7xl mx-auto px-4 md:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/admin"
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
              aria-label="Back to dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#E6C77A] truncate">
                {test.instituteName} • Merit List &amp; Analytics
              </p>
              <h1 className="font-display text-xl md:text-2xl font-medium leading-tight truncate text-white">
                {test.title}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={ranked.length === 0 || exportingPdf}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 bg-[#C89D46] hover:bg-[#B58A38] disabled:opacity-40 text-[#0F1D3A] font-bold text-xs px-4 py-2 rounded-lg cursor-pointer transition-colors"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Download Rank PDF
            </button>

            <button
              type="button"
              disabled={ranked.length === 0}
              onClick={handleCopyWhatsApp}
              className="inline-flex items-center gap-1.5 bg-[#15803D] hover:bg-[#166534] disabled:opacity-40 text-white font-semibold text-xs px-4 py-2 rounded-lg transition-colors cursor-pointer"
            >
              {copiedWa ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  WhatsApp Copied
                </>
              ) : (
                <>
                  <MessageSquareShare className="w-3.5 h-3.5" />
                  Copy WhatsApp Summary
                </>
              )}
            </button>

            <button
              type="button"
              disabled={ranked.length === 0}
              onClick={() => downloadFullCsv(test, ranked)}
              className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/20 disabled:opacity-40 border border-white/25 text-white font-semibold text-xs px-4 py-2 rounded-lg transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 md:px-8 pt-8 space-y-7">
        {/* Top 3 Ranker Cards with Subtle Gold / Silver / Bronze Top Rules */}
        {top3.length > 0 && (
          <section className="grid grid-cols-1 md:grid-cols-3 gap-5 items-end">
            {podiumOrder.map((s) => {
              const isGold = s.rank === 1;
              const isSilver = s.rank === 2;
              const topRule = isGold
                ? 'border-t-[4px] border-t-[#C89D46]'
                : isSilver
                ? 'border-t-[4px] border-t-slate-400'
                : 'border-t-[4px] border-t-amber-700';
              const badgeStyle = isGold
                ? 'bg-[#FBF6EA] text-[#8F6B24] border-[#C89D46]/50'
                : isSilver
                ? 'bg-slate-100 text-slate-700 border-slate-300'
                : 'bg-amber-50 text-amber-800 border-amber-300';
              const metalLabel = isGold ? 'Rank #1 • Gold' : isSilver ? 'Rank #2 • Silver' : 'Rank #3 • Bronze';

              return (
                <div
                  key={s.id || s.rollNumber}
                  className={`inst-card rounded-xl p-6 text-center space-y-3 ${topRule} ${
                    isGold ? 'md:-translate-y-2' : ''
                  }`}
                >
                  <span
                    className={`inline-block font-mono text-[10px] uppercase tracking-[0.14em] font-bold px-2.5 py-0.5 rounded border ${badgeStyle}`}
                  >
                    {metalLabel}
                  </span>
                  <div>
                    <h3 className="font-display text-2xl md:text-3xl font-medium text-[#0F1D3A] leading-tight truncate">
                      {s.studentName}
                    </h3>
                    <p className="font-mono text-xs text-[#525B70] mt-0.5">{s.rollNumber}</p>
                  </div>
                  <div className="pt-3 border-t border-[#E5DFD3] flex items-center justify-center gap-6 font-mono tabular-nums">
                    <div>
                      <p className="text-[9px] uppercase tracking-[0.14em] text-[#525B70]">Score</p>
                      <p className="text-xl font-bold text-[#0F1D3A]">
                        {s.score}/{s.maxScore}
                      </p>
                    </div>
                    <div>
                      <p className="text-[9px] uppercase tracking-[0.14em] text-[#525B70]">Accuracy</p>
                      <p className="text-xl font-bold text-[#15803D]">{s.accuracy}%</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* Batch KPI Bar */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: 'Total Students', val: kpis.total, accent: 'text-[#0F1D3A]' },
            {
              label: 'Highest Score',
              val: kpis.total > 0 ? `${kpis.highest}/${kpis.maxScore}` : '—',
              accent: 'text-[#B58A38]',
            },
            { label: 'Average Score', val: kpis.avgScore, accent: 'text-[#0F1D3A]' },
            { label: 'Avg Accuracy', val: `${kpis.avgAcc}%`, accent: 'text-[#15803D]' },
            {
              label: 'Tab Flags',
              val: kpis.flagged,
              accent: kpis.flagged > 0 ? 'text-[#BE123C]' : 'text-[#525B70]',
            },
          ].map((k) => (
            <div key={k.label} className="inst-card rounded-xl p-4">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70]">
                {k.label}
              </p>
              <p className={`font-mono text-2xl font-bold tabular-nums mt-1 ${k.accent}`}>
                {k.val}
              </p>
            </div>
          ))}
        </div>

        {/* Most-Missed Questions */}
        {mostMissedQuestions.length > 0 && (
          <div className="inst-card rounded-2xl p-5 md:p-6">
            <div className="flex items-center gap-2 mb-4">
              <AlertTriangle className="w-4 h-4 text-[#B58A38]" />
              <h2 className="font-semibold text-sm text-[#0F1D3A]">
                Top 5 Most-Missed Questions
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {mostMissedQuestions.map((mq) => (
                <div
                  key={`${mq.subject}-${mq.qNum}`}
                  className="border border-[#E5DFD3] bg-[#FAF8F4] rounded-xl p-3.5 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-[#0F1D3A]">
                      {mq.subject.slice(0, 4)} Q{mq.qNum}
                    </span>
                    <span className="font-mono text-[11px] font-bold tabular-nums text-[#BE123C]">
                      {mq.missPct}% miss
                    </span>
                  </div>
                  <p className="text-[11px] text-[#525B70] truncate">{mq.topic}</p>
                  <p className="font-mono text-[10px] text-[#525B70] tabular-nums">
                    {mq.wrong}W · {mq.skipped}S
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tabular Institutional Rank Table */}
        <div className="inst-card rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5DFD3] bg-[#F3EFE6] flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-2xl font-medium text-[#0F1D3A]">
              Full Merit List ({filteredRanked.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#525B70] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name or roll..."
                  className="pl-8 pr-3 py-1.5 bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg text-xs text-[#0F1D3A] placeholder-[#525B70]/60 focus:outline-none"
                />
              </div>
              {batches.length > 1 && (
                <select
                  value={batchFilter}
                  onChange={(e) => setBatchFilter(e.target.value)}
                  className="border border-[#E5DFD3] rounded-lg px-3 py-1.5 text-xs font-semibold text-[#0F1D3A] bg-white"
                >
                  <option value="ALL">All Batches</option>
                  {batches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {ranked.length === 0 ? (
            <div className="p-12 text-center text-[#525B70] bg-white">
              <Users className="w-8 h-8 text-[#B58A38]/50 mx-auto mb-2" />
              <p className="font-semibold text-sm text-[#0F1D3A]">No submissions yet</p>
              <p className="text-xs mt-1 font-mono">
                Share Join Code <strong className="text-[#0F1D3A]">{test.joinCode}</strong> to start.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto bg-white">
              <table className="w-full text-sm">
                <thead className="bg-[#FAF8F4] border-b border-[#E5DFD3]">
                  <tr>
                    <th className="py-3 px-4 text-left font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">Rank</th>
                    <th className="py-3 px-4 text-left font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">Student</th>
                    <th className="py-3 px-4 text-left font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">Roll No</th>
                    <th className="py-3 px-4 text-left font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">Batch</th>
                    {subjects.map((sub) => (
                      <th
                        key={sub}
                        className="py-3 px-3 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]"
                      >
                        {sub.slice(0, 4)}
                      </th>
                    ))}
                    <th className="py-3 px-4 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">Score</th>
                    <th className="py-3 px-4 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">Acc %</th>
                    <th className="py-3 px-4 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">Time</th>
                    <th className="py-3 px-4 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">Flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5DFD3]">
                  {filteredRanked.map((s) => (
                    <tr
                      key={s.id || s.rollNumber}
                      className={`hover:bg-[#FAF8F4] transition-colors ${
                        s.rank === 1 ? 'bg-[#FBF6EA]/50' : ''
                      }`}
                    >
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-full font-mono tabular-nums font-bold text-xs ${
                            s.rank === 1
                              ? 'bg-[#FBF6EA] text-[#8F6B24] border border-[#C89D46]'
                              : s.rank === 2
                              ? 'bg-slate-100 text-slate-700 border border-slate-300'
                              : s.rank === 3
                              ? 'bg-amber-50 text-amber-800 border border-amber-300'
                              : 'text-[#525B70]'
                          }`}
                        >
                          {s.rank}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#0F1D3A]">{s.studentName}</td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#525B70]">{s.rollNumber}</td>
                      <td className="py-3 px-4 text-xs text-[#525B70]">{s.batchName || 'General'}</td>
                      {subjects.map((sub) => {
                        const subScore =
                          s.subjectBreakdown?.find((b) => b.subject === sub)?.score ?? 0;
                        return (
                          <td key={sub} className="py-3 px-3 text-center font-mono text-xs tabular-nums text-[#334155]">
                            {subScore}
                          </td>
                        );
                      })}
                      <td className="py-3 px-4 text-center font-mono text-xs tabular-nums font-bold text-[#0F1D3A]">
                        {s.score}/{s.maxScore}
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-xs tabular-nums font-bold text-[#15803D]">
                        {s.accuracy}%
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-xs tabular-nums text-[#525B70]">
                        {formatDurationCompact(s.timeTakenSeconds)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {(s.tabSwitchCount || 0) > 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-[#BE123C] font-mono text-[10px] font-bold">
                            <ShieldAlert className="w-3 h-3" /> {s.tabSwitchCount}
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] text-[#15803D] font-semibold">Clean</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
