'use client';

import React, { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { signOut } from 'firebase/auth';
import { getFirebaseAuth } from '@/lib/firebase';
import { useTeacherAuth } from '@/lib/useTeacherAuth';
import {
  getInstitute,
  saveInstitute,
  getTeacherTests,
  countTestSubmissions,
  updateTestStatus,
  deleteTest,
} from '@/lib/firestoreHelpers';
import { compressImageFile } from '@/lib/imageCompress';
import { InstituteProfile, TestDocument, TestStatus } from '@/lib/types';
import { formatMarkingBadge } from '@/lib/presets';
import {
  Plus,
  Copy,
  Check,
  LogOut,
  Building2,
  Upload,
  BarChart3,
  Clock,
  Users,
  Trash2,
  ExternalLink,
  Loader2,
  AlertCircle,
  FileText,
} from 'lucide-react';

const MAX_LOGO_BYTES = 40 * 1024;
const COLOR_SWATCHES = ['#4f46e5', '#0f172a', '#0284c7', '#059669', '#dc2626', '#7c3aed'];

export default function AdminDashboardPage() {
  const router = useRouter();
  const { user, loading: authLoading, isFirebaseConfigured } = useTeacherAuth();

  const [institute, setInstitute] = useState<InstituteProfile>({
    name: '',
    tagline: '',
    logoDataUrl: null,
    primaryColor: '#4f46e5',
    contactWhatsApp: '',
    createdAt: 0,
  });
  const [logoSizeKb, setLogoSizeKb] = useState<number | null>(null);
  const [savingBrand, setSavingBrand] = useState(false);
  const [brandSavedMsg, setBrandSavedMsg] = useState('');

  const [tests, setTests] = useState<TestDocument[]>([]);
  const [submissionCounts, setSubmissionCounts] = useState<Record<string, number>>({});
  const [loadingData, setLoadingData] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!authLoading && isFirebaseConfigured && !user) {
      router.replace('/admin/login');
    }
  }, [authLoading, isFirebaseConfigured, user, router]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    async function fetchAll() {
      try {
        const [inst, teacherTests] = await Promise.all([
          getInstitute(user!.uid),
          getTeacherTests(user!.uid),
        ]);
        if (cancelled) return;
        if (inst) {
          setInstitute(inst);
          if (inst.logoDataUrl) {
            setLogoSizeKb(+(inst.logoDataUrl.length / 1024).toFixed(1));
          }
        }
        setTests(teacherTests);

        // Use getCountFromServer (1 read per 1,000 submissions!)
        const counts: Record<string, number> = {};
        await Promise.all(
          teacherTests.map(async (t) => {
            if (t.id) counts[t.id] = await countTestSubmissions(t.id);
          })
        );
        if (!cancelled) setSubmissionCounts(counts);
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
        }
      } finally {
        if (!cancelled) setLoadingData(false);
      }
    }

    fetchAll();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, MAX_LOGO_BYTES, 280);
      setInstitute((prev) => ({ ...prev, logoDataUrl: compressed.dataUrl }));
      setLogoSizeKb(+(compressed.sizeBytes / 1024).toFixed(1));
      setBrandSavedMsg('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not process logo image.');
    }
  };

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !institute.name.trim()) return;
    setSavingBrand(true);
    setBrandSavedMsg('');
    setError('');
    try {
      const saved = await saveInstitute(user.uid, institute);
      setInstitute(saved);
      setBrandSavedMsg('Branding saved! New tests will use this logo & color.');
      setTimeout(() => setBrandSavedMsg(''), 4000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save branding.');
    } finally {
      setSavingBrand(false);
    }
  };

  const handleToggleStatus = async (test: TestDocument) => {
    if (!test.id) return;
    const nextStatus: TestStatus = test.status === 'published' ? 'closed' : 'published';
    try {
      await updateTestStatus(test.id, nextStatus);
      setTests((prev) =>
        prev.map((t) => (t.id === test.id ? { ...t, status: nextStatus } : t))
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleDeleteTest = async (test: TestDocument) => {
    if (!test.id) return;
    const ok = window.confirm(
      `Delete "${test.title}"? This removes the test document (student submissions stay archived in Firestore).`
    );
    if (!ok) return;
    try {
      await deleteTest(test.id);
      setTests((prev) => prev.filter((t) => t.id !== test.id));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete test.');
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(getFirebaseAuth());
      router.replace('/admin/login');
    } catch {
      router.replace('/admin/login');
    }
  };

  if (!isFirebaseConfigured) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-amber-200 rounded-2xl p-8 max-w-lg text-center shadow-sm space-y-4">
          <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-xl font-black text-slate-800">Firebase Setup Required</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Configure your free Firebase Spark Plan credentials in <code>.env.local</code> (see{' '}
            <code>.env.example</code>) to enable Teacher Login, Institute Branding, and Cloud Tests.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 bg-indigo-600 text-white font-bold px-5 py-2.5 rounded-xl text-sm hover:bg-indigo-700"
          >
            Back to Home / Instant Demo
          </Link>
        </div>
      </div>
    );
  }

  if (authLoading || (!user && isFirebaseConfigured)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
      </div>
    );
  }

  const totalSubmissions = Object.values(submissionCounts).reduce((a, b) => a + b, 0);
  const publishedCount = tests.filter((t) => t.status === 'published').length;

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#0F1115]">
      {/* Obsidian Header */}
      <header className="bg-[#0F1115] text-white sticky top-0 z-30 border-b border-white/10">
        <div className="max-w-6xl mx-auto px-5 md:px-8 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {institute.logoDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={institute.logoDataUrl}
                alt="Institute logo"
                className="w-9 h-9 rounded-lg object-contain bg-white p-0.5 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-lg border border-[#C6A86B]/50 bg-[#C6A86B]/15 text-[#C6A86B] flex items-center justify-center font-mono font-semibold text-xs shrink-0">
                CBT
              </div>
            )}
            <div>
              <h1 className="text-sm md:text-base font-semibold leading-tight text-white">
                {institute.name || 'Teacher Workspace'}
              </h1>
              <p className="text-[11px] font-mono text-white/45 truncate max-w-[200px] sm:max-w-none">
                {user?.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/admin/create"
              className="inline-flex items-center gap-1.5 bg-[#C6A86B] hover:bg-[#B59352] text-[#0F1115] font-bold text-xs px-4 py-2 rounded-full transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Test</span>
            </Link>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/15 border border-white/10 text-white/80 hover:text-white text-xs font-semibold px-3 py-2 rounded-full transition-colors cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 md:px-8 py-8 md:py-10 space-y-8">
        {error && (
          <div className="bg-[#BE123C]/8 border border-[#BE123C]/25 rounded-xl p-4 text-xs text-[#BE123C] flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Precision Tabular Metrics Strip */}
        <div className="grid grid-cols-3 divide-x divide-[#0F1115]/10 bg-[#FAF9F6] border border-[#0F1115]/10 rounded-2xl py-5 px-2">
          {[
            { label: 'Total Tests', value: tests.length },
            { label: 'Published Live', value: publishedCount },
            { label: 'Total Submissions', value: totalSubmissions },
          ].map((kpi) => (
            <div key={kpi.label} className="px-4 md:px-8">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#0F1115]/45">
                {kpi.label}
              </p>
              <p className="font-mono text-2xl md:text-3xl font-semibold tabular-nums text-[#0F1115] mt-1">
                {kpi.value}
              </p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Institute Branding Card */}
          <div className="lg:col-span-1">
            <form
              onSubmit={handleSaveBrand}
              className="bg-[#FAF9F6] border border-[#0F1115]/10 rounded-2xl p-6 space-y-4 sticky top-24"
            >
              <div className="flex items-center gap-2.5 pb-3 border-b border-[#0F1115]/8">
                <Building2 className="w-4 h-4 text-[#B59352]" />
                <div>
                  <h2 className="font-semibold text-sm text-[#0F1115]">Institute Identity</h2>
                  <p className="text-[11px] text-[#0F1115]/45">Shown on exams &amp; rank PDFs</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-16 h-16 rounded-xl border border-dashed border-[#0F1115]/20 bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {institute.logoDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={institute.logoDataUrl}
                      alt="Institute Logo"
                      className="w-full h-full object-contain p-1"
                    />
                  ) : (
                    <Upload className="w-5 h-5 text-[#0F1115]/30" />
                  )}
                </div>
                <div className="flex-1">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleLogoUpload}
                  />
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="text-xs font-semibold px-3 py-1.5 rounded-full border border-[#0F1115]/15 bg-white hover:border-[#0F1115]/35 text-[#0F1115] cursor-pointer"
                  >
                    {institute.logoDataUrl ? 'Change Logo' : 'Upload Logo'}
                  </button>
                  <p className="text-[10px] font-mono text-[#0F1115]/45 mt-1">
                    Compressed &le; 40 KB
                    {logoSizeKb !== null && (
                      <span className="ml-1 font-semibold text-[#15803D]">({logoSizeKb} KB)</span>
                    )}
                  </p>
                </div>
              </div>

              <div>
                <label className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/55 mb-1">
                  Institute Name *
                </label>
                <input
                  type="text"
                  required
                  value={institute.name}
                  onChange={(e) => setInstitute((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Apex Academy"
                  className="w-full bg-white border border-[#0F1115]/15 focus:border-[#B59352] rounded-xl px-3 py-2 text-sm text-[#0F1115] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/55 mb-1">
                  Tagline
                </label>
                <input
                  type="text"
                  value={institute.tagline}
                  onChange={(e) => setInstitute((p) => ({ ...p, tagline: e.target.value }))}
                  placeholder="e.g. JEE Main & EAPCET Coaching"
                  className="w-full bg-white border border-[#0F1115]/15 focus:border-[#B59352] rounded-xl px-3 py-2 text-sm text-[#0F1115] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/55 mb-1">
                  WhatsApp Contact
                </label>
                <input
                  type="text"
                  value={institute.contactWhatsApp}
                  onChange={(e) => setInstitute((p) => ({ ...p, contactWhatsApp: e.target.value }))}
                  placeholder="+91 98765 43210"
                  className="w-full bg-white border border-[#0F1115]/15 focus:border-[#B59352] rounded-xl px-3 py-2 text-sm font-mono text-[#0F1115] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#0F1115]/55 mb-1.5">
                  PDF Accent
                </label>
                <div className="flex items-center gap-2">
                  {COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setInstitute((p) => ({ ...p, primaryColor: c }))}
                      className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                        institute.primaryColor === c
                          ? 'border-[#0F1115] scale-110'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                      title={c}
                    />
                  ))}
                  <input
                    type="color"
                    value={institute.primaryColor || '#0F1115'}
                    onChange={(e) => setInstitute((p) => ({ ...p, primaryColor: e.target.value }))}
                    className="w-7 h-7 rounded border border-[#0F1115]/15 cursor-pointer"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingBrand}
                className="w-full py-2.5 bg-[#0F1115] hover:bg-[#1b1f27] text-[#FAF9F6] font-semibold text-xs rounded-full transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                {savingBrand && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C6A86B]" />}
                Save Identity
              </button>

              {brandSavedMsg && (
                <p className="text-[11px] text-[#15803D] bg-[#15803D]/8 border border-[#15803D]/20 rounded-xl px-3 py-2 font-medium">
                  ✓ {brandSavedMsg}
                </p>
              )}
            </form>
          </div>

          {/* Tests List */}
          <div className="lg:col-span-2 space-y-5">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-3xl text-[#0F1115]">Your Examinations</h2>
              <Link
                href="/admin/create"
                className="text-xs font-semibold text-[#B59352] hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Create Test
              </Link>
            </div>

            {loadingData ? (
              <div className="bg-[#FAF9F6] border border-[#0F1115]/10 rounded-2xl p-12 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#B59352] mx-auto mb-2" />
                <p className="text-xs font-mono text-[#0F1115]/50">Loading tests...</p>
              </div>
            ) : tests.length === 0 ? (
              <div className="bg-[#FAF9F6] border border-dashed border-[#0F1115]/20 rounded-2xl p-12 text-center space-y-3">
                <FileText className="w-8 h-8 text-[#0F1115]/25 mx-auto" />
                <h3 className="font-display text-2xl text-[#0F1115]">No tests published yet</h3>
                <p className="text-xs text-[#0F1115]/55 max-w-sm mx-auto">
                  Upload any Sunday mock paper PDF and share a live 6-character code in under two minutes.
                </p>
                <Link
                  href="/admin/create"
                  className="inline-flex items-center gap-2 bg-[#0F1115] text-[#FAF9F6] font-semibold px-5 py-2.5 rounded-full text-xs mt-2"
                >
                  <Plus className="w-3.5 h-3.5 text-[#C6A86B]" />
                  Create First Test
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-[#0F1115]/10 bg-[#FAF9F6] border border-[#0F1115]/10 rounded-2xl overflow-hidden">
                {tests.map((t) => {
                  const testId = t.id || '';
                  const studentUrl =
                    typeof window !== 'undefined'
                      ? `${window.location.origin}/test/${testId}`
                      : `/test/${testId}`;
                  const count = submissionCounts[testId] ?? 0;

                  const badgeColor =
                    t.status === 'published'
                      ? 'text-[#15803D] bg-[#15803D]/10 border-[#15803D]/20'
                      : t.status === 'closed'
                      ? 'text-[#BE123C] bg-[#BE123C]/10 border-[#BE123C]/20'
                      : 'text-[#0F1115]/60 bg-[#0F1115]/5 border-[#0F1115]/10';

                  return (
                    <div
                      key={testId}
                      className="p-5 md:p-6 hover:bg-white transition-colors space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 mb-1.5">
                            <span
                              className={`font-mono text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full border ${badgeColor}`}
                            >
                              {t.status}
                            </span>
                            <span className="font-mono text-[10px] text-[#0F1115]/50">
                              {t.examPreset.replace('_', ' ')} · {formatMarkingBadge(t.markingScheme)}
                            </span>
                          </div>
                          <h3 className="font-semibold text-[#0F1115] text-base md:text-lg">
                            {t.title}
                          </h3>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-[#0F1115]/55 mt-1">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {t.durationMinutes}m
                            </span>
                            <span>{t.questions?.length || 0} Qs</span>
                            <span className="inline-flex items-center gap-1 text-[#0F1115] font-semibold">
                              <Users className="w-3 h-3" /> {count} submitted
                            </span>
                          </div>
                        </div>

                        <div className="bg-white border border-[#0F1115]/12 rounded-xl px-3.5 py-2 text-center">
                          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-[#0F1115]/40">
                            Join Code
                          </p>
                          <button
                            type="button"
                            onClick={() => copyText(`code-${testId}`, t.joinCode)}
                            className="font-mono font-semibold text-base tabular-nums tracking-[0.18em] text-[#0F1115] hover:text-[#B59352] inline-flex items-center gap-1.5 cursor-pointer"
                            title="Copy join code"
                          >
                            {t.joinCode}
                            {copiedId === `code-${testId}` ? (
                              <Check className="w-3.5 h-3.5 text-[#15803D]" />
                            ) : (
                              <Copy className="w-3 h-3 opacity-40" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#0F1115]/6">
                        <button
                          type="button"
                          onClick={() => copyText(`link-${testId}`, studentUrl)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#0F1115]/12 hover:border-[#0F1115]/30 text-[#0F1115] rounded-full text-xs font-semibold transition-colors cursor-pointer"
                        >
                          {copiedId === `link-${testId}` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#15803D]" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy Link
                            </>
                          )}
                        </button>

                        <Link
                          href={`/test/${testId}`}
                          target="_blank"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#0F1115]/12 hover:border-[#0F1115]/30 text-[#0F1115] rounded-full text-xs font-semibold transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Preview
                        </Link>

                        <Link
                          href={`/admin/tests/${testId}/results`}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0F1115] hover:bg-[#1a1e26] text-[#FAF9F6] rounded-full text-xs font-semibold transition-colors"
                        >
                          <BarChart3 className="w-3.5 h-3.5 text-[#C6A86B]" /> Results
                        </Link>

                        <button
                          type="button"
                          onClick={() => handleToggleStatus(t)}
                          className={`ml-auto px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                            t.status === 'published'
                              ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                              : 'border-[#15803D]/30 bg-[#15803D]/10 text-[#15803D] hover:bg-[#15803D]/15'
                          }`}
                        >
                          {t.status === 'published' ? 'Close' : 'Publish'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteTest(t)}
                          className="p-1.5 text-[#0F1115]/35 hover:text-[#BE123C] rounded-full transition-colors cursor-pointer"
                          title="Delete test"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
