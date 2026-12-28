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
import { formatDurationCompact, isAnswerCorrect, isQuestionKeyed } from '@/lib/scoring';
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
    () => (test ? Array.from(new Set(test.questions.map((q) => q.subject))) : []),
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
        s.studentName.toLowerCase().includes(q) ||
        s.rollNumber.toLowerCase().includes(q);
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
    return test.questions
      .filter((q) => isQuestionKeyed(q))
      .map((q, idx) => {
        let wrong = 0;
        let skipped = 0;
        submissions.forEach((s) => {
          const ans = s.answers?.[q.id];
          if (!ans || !ans.trim()) skipped++;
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
      // Fallback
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
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (error || !test) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md text-center shadow-sm space-y-4">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
          <h1 className="text-lg font-black text-slate-800">{error || 'Test not found'}</h1>
          <Link
            href="/admin"
            className="inline-block bg-indigo-600 text-white font-bold px-5 py-2.5 rounded-xl text-sm"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#0F1115] pb-16">
      {/* Obsidian Results Header */}
      <header className="bg-[#0F1115] text-white sticky top-0 z-30 border-b border-white/10">
        <div className="max-w-7xl mx-auto px-5 md:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="p-2 rounded-full bg-white/10 hover:bg-white/15 text-white/75 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#C6A86B]">
                {test.instituteName} · Results Center
              </p>
              <h1 className="font-display text-2xl md:text-3xl leading-tight">{test.title}</h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={ranked.length === 0 || exportingPdf}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 bg-[#C6A86B] hover:bg-[#B59352] disabled:opacity-40 text-[#0F1115] font-bold text-xs px-4 py-2 rounded-full transition-colors cursor-pointer"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Rank List PDF
            </button>

            <button
              type="button"
              disabled={ranked.length === 0}
              onClick={handleCopyWhatsApp}
              className="inline-flex items-center gap-1.5 bg-[#15803D] hover:bg-[#166534] disabled:opacity-40 text-white font-semibold text-xs px-4 py-2 rounded-full transition-colors cursor-pointer"
            >
              {copiedWa ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied for WhatsApp
                </>
              ) : (
                <>
                  <MessageSquareShare className="w-3.5 h-3.5" />
                  Copy WhatsApp
                </>
              )}
            </button>

            <button
              type="button"
              disabled={ranked.length === 0}
              onClick={() => downloadFullCsv(test, ranked)}
              className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/15 disabled:opacity-40 border border-white/15 text-white font-semibold text-xs px-4 py-2 rounded-full transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              CSV
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-5 md:px-8 py-8 space-y-6">
        {/* Precision Batch KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[#0F1115]/10 bg-[#FAF9F6] border border-[#0F1115]/10 rounded-2xl overflow-hidden">
          {[
            { label: 'Students', val: kpis.total, accent: 'text-[#0F1115]' },
            {
              label: 'Highest',
              val: kpis.total > 0 ? `${kpis.highest}/${kpis.maxScore}` : '—',
              accent: 'text-[#B59352]',
            },
            { label: 'Average', val: kpis.avgScore, accent: 'text-[#0F1115]' },
            { label: 'Avg Accuracy', val: `${kpis.avgAcc}%`, accent: 'text-[#15803D]' },
            {
              label: 'Tab Flags',
              val: kpis.flagged,
              accent: kpis.flagged > 0 ? 'text-[#BE123C]' : 'text-[#0F1115]/50',
            },
          ].map((k) => (
            <div key={k.label} className="p-5">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#0F1115]/45">
                {k.label}
              </p>
              <p className={`font-mono text-2xl font-semibold tabular-nums mt-1 ${k.accent}`}>
                {k.val}
              </p>
            </div>
          ))}
        </div>

        {/* Most-Missed Questions */}
        {mostMissedQuestions.length > 0 && (
          <div className="bg-[#FAF9F6] border border-[#0F1115]/10 rounded-2xl p-6">
            <div className="flex items-center gap-2 mb-4">
              <AlertTriangle className="w-4 h-4 text-[#B59352]" />
              <h2 className="font-semibold text-sm text-[#0F1115]">
                Top 5 Most-Missed Questions
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {mostMissedQuestions.map((mq) => (
                <div
                  key={`${mq.subject}-${mq.qNum}`}
                  className="border border-[#0F1115]/8 bg-white rounded-xl p-3.5 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-[#0F1115]">
                      {mq.subject.slice(0, 4)} Q{mq.qNum}
                    </span>
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[#BE123C]">
                      {mq.missPct}% miss
                    </span>
                  </div>
                  <p className="text-[11px] text-[#0F1115]/55 truncate">{mq.topic}</p>
                  <p className="font-mono text-[10px] text-[#0F1115]/45 tabular-nums">
                    {mq.wrong}W · {mq.skipped}S
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Ranked Leaderboard Table */}
        <div className="bg-[#FAF9F6] border border-[#0F1115]/10 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#0F1115]/8 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-2xl text-[#0F1115]">
              Ranked Leaderboard ({filteredRanked.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#0F1115]/35 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name or roll..."
                  className="pl-8 pr-3 py-1.5 bg-white border border-[#0F1115]/15 rounded-full text-xs text-[#0F1115] focus:outline-none focus:border-[#B59352]"
                />
              </div>
              {batches.length > 1 && (
                <select
                  value={batchFilter}
                  onChange={(e) => setBatchFilter(e.target.value)}
                  className="border border-[#0F1115]/15 rounded-full px-3 py-1.5 text-xs font-semibold text-[#0F1115] bg-white"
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
            <div className="p-12 text-center text-[#0F1115]/55">
              <Users className="w-8 h-8 text-[#0F1115]/25 mx-auto mb-2" />
              <p className="font-semibold text-sm text-[#0F1115]">No submissions yet</p>
              <p className="text-xs mt-1 font-mono">
                Share Join Code <strong>{test.joinCode}</strong> to start collecting attempts.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#F7F5F0] border-b border-[#0F1115]/8">
                  <tr>
                    <th className="py-2.5 px-4 text-left font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/50">Rank</th>
                    <th className="py-2.5 px-4 text-left font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/50">Student</th>
                    <th className="py-2.5 px-4 text-left font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/50">Roll No</th>
                    <th className="py-2.5 px-4 text-left font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/50">Batch</th>
                    {subjects.map((sub) => (
                      <th
                        key={sub}
                        className="py-2.5 px-3 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/50"
                      >
                        {sub.slice(0, 4)}
                      </th>
                    ))}
                    <th className="py-2.5 px-4 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/50">Score</th>
                    <th className="py-2.5 px-4 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/50">Acc %</th>
                    <th className="py-2.5 px-4 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/50">Time</th>
                    <th className="py-2.5 px-4 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/50">Flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0F1115]/6">
                  {filteredRanked.map((s) => (
                    <tr key={s.id || s.rollNumber} className="hover:bg-white transition-colors">
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-full font-mono tabular-nums font-semibold text-xs ${
                            s.rank === 1
                              ? 'bg-[#C6A86B]/25 text-[#0F1115] border border-[#B59352]/60'
                              : s.rank === 2 || s.rank === 3
                              ? 'bg-[#0F1115]/8 text-[#0F1115]'
                              : 'text-[#0F1115]/50'
                          }`}
                        >
                          {s.rank}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#0F1115]">{s.studentName}</td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#0F1115]/60">{s.rollNumber}</td>
                      <td className="py-3 px-4 text-xs text-[#0F1115]/50">{s.batchName || 'General'}</td>
                      {subjects.map((sub) => {
                        const subScore =
                          s.subjectBreakdown?.find((b) => b.subject === sub)?.score ?? 0;
                        return (
                          <td key={sub} className="py-3 px-3 text-center font-mono text-xs tabular-nums text-[#0F1115]/80">
                            {subScore}
                          </td>
                        );
                      })}
                      <td className="py-3 px-4 text-center font-mono text-xs tabular-nums font-semibold text-[#0F1115]">
                        {s.score}/{s.maxScore}
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-xs tabular-nums font-semibold text-[#15803D]">
                        {s.accuracy}%
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-xs tabular-nums text-[#0F1115]/55">
                        {formatDurationCompact(s.timeTakenSeconds)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {(s.tabSwitchCount || 0) > 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#BE123C]/10 text-[#BE123C] font-mono text-[10px] font-semibold">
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
