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
  extendTestWindow,
  updateTestSchedule,
} from '@/lib/firestoreHelpers';
import { compressImageFile } from '@/lib/imageCompress';
import { InstituteProfile, ScheduleMode, TestDocument, TestStatus } from '@/lib/types';
import { formatMarkingBadge } from '@/lib/presets';
import { formatExpiryDate, getPlanLabel } from '@/lib/approvedTeachers';
import {
  fetchServerClockOffset,
  getScheduleBadge,
  getSyncedNow,
  timestampToMillis,
} from '@/lib/serverTime';
import { InstitutionalNav } from '@/components/institutional/InstitutionalNav';
import { TeacherAccessGate } from '@/components/institutional/TeacherAccessGate';
import { ScheduleEditModal } from '@/components/institutional/ScheduleEditModal';
import { Timestamp } from 'firebase/firestore';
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
  ShieldCheck,
  CalendarClock,
  TimerReset,
} from 'lucide-react';

const MAX_LOGO_BYTES = 40 * 1024;
const COLOR_SWATCHES = ['#0F1D3A', '#1e40af', '#0284c7', '#15803D', '#991b1b', '#B58A38'];

export default function AdminDashboardPage() {
  const router = useRouter();
  const {
    user,
    loading: authLoading,
    isFirebaseConfigured,
    accessRecord,
    isSuperAdmin,
    accessAllowed,
    gateReason,
    gateMessage,
    refreshAccess,
  } = useTeacherAuth();

  const [institute, setInstitute] = useState<InstituteProfile>({
    name: '',
    tagline: '',
    logoDataUrl: null,
    primaryColor: '#0F1D3A',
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
  const [toastMsg, setToastMsg] = useState('');
  const [clockOffset, setClockOffset] = useState(0);
  const [syncedNowMs, setSyncedNowMs] = useState(0);
  const [editingScheduleTest, setEditingScheduleTest] = useState<TestDocument | null>(null);
  const [extendingId, setExtendingId] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!authLoading && isFirebaseConfigured && !user) {
      router.replace('/admin/login');
    }
  }, [authLoading, isFirebaseConfigured, user, router]);

  useEffect(() => {
    if (!user || !accessAllowed) return;
    let cancelled = false;

    async function fetchAll() {
      try {
        const [inst, teacherTests, offset] = await Promise.all([
          getInstitute(user!.uid),
          getTeacherTests(user!.uid),
          fetchServerClockOffset(),
        ]);
        if (cancelled) return;
        setClockOffset(offset);
        setSyncedNowMs(getSyncedNow(offset));
        if (inst) {
          setInstitute(inst);
          if (inst.logoDataUrl) {
            setLogoSizeKb(+(inst.logoDataUrl.length / 1024).toFixed(1));
          }
        }
        setTests(teacherTests);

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
  }, [user, accessAllowed]);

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

  const handleExtend15Min = async (test: TestDocument) => {
    if (!test.id) return;
    setExtendingId(test.id);
    setError('');
    try {
      const updated = await extendTestWindow(test.id, 15);
      setTests((prev) =>
        prev.map((t) =>
          t.id === test.id
            ? {
                ...t,
                scheduledEnd: updated.scheduledEnd,
                durationMinutes: updated.durationMinutes,
              }
            : t
        )
      );
      setSyncedNowMs(getSyncedNow(clockOffset));
      setToastMsg(`Extended "${test.title}" by +15 minutes.`);
      setTimeout(() => setToastMsg(''), 4000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to extend test time.');
    } finally {
      setExtendingId(null);
    }
  };

  const handleSaveScheduleEdit = async (
    test: TestDocument,
    input: {
      scheduleMode: ScheduleMode;
      scheduledStart: Timestamp | null;
      scheduledEnd: Timestamp | null;
      durationMinutes: number;
    }
  ) => {
    if (!test.id) return;
    await updateTestSchedule(test.id, input);
    setTests((prev) =>
      prev.map((t) =>
        t.id === test.id
          ? {
              ...t,
              scheduleMode: input.scheduleMode,
              scheduledStart: input.scheduledStart,
              scheduledEnd: input.scheduledEnd,
              durationMinutes: input.durationMinutes,
            }
          : t
      )
    );
    setSyncedNowMs(getSyncedNow(clockOffset));
    setToastMsg(`Updated schedule for "${test.title}".`);
    setTimeout(() => setToastMsg(''), 4000);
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
      // Ignored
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
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center p-6">
        <div className="inst-card rounded-2xl p-8 max-w-lg text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-[#B58A38] mx-auto" />
          <h1 className="font-display text-3xl text-[#0F1D3A]">Firebase Setup Required</h1>
          <p className="text-sm text-[#525B70] leading-relaxed">
            Configure your free Firebase Spark Plan credentials in <code>.env.local</code> (see{' '}
            <code>.env.example</code>) to enable Teacher Login, Branding, and Cloud Tests.
          </p>
          <Link href="/" className="inst-navy-btn inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold">
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  if (authLoading || (!user && isFirebaseConfigured)) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#B58A38]" />
      </div>
    );
  }

  // Enforce Approved Teacher Whitelist Gate (unless Super Admin)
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

  const totalSubmissions = Object.values(submissionCounts).reduce((a, b) => a + b, 0);
  const publishedCount = tests.filter((t) => t.status === 'published').length;

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#0F1D3A]">
      <InstitutionalNav
        variant="admin"
        active="admin"
        rightSlot={
          <>
            {isSuperAdmin ? (
              <Link
                href="/superadmin"
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-[#FBF6EA] border border-[#C89D46]/55 text-[#8F6B24] hover:bg-[#f4e9cc] transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Super Admin</span>
              </Link>
            ) : (
              accessRecord && (
                <span
                  className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FBF6EA] border border-[#C89D46]/45 text-[11px] font-mono text-[#0F1D3A] whitespace-nowrap"
                  title="Your current plan and PDF parsing quota"
                >
                  <strong className="text-[#8F6B24]">
                    Plan: {getPlanLabel(accessRecord.plan)}
                  </strong>
                  <span className="text-[#C89D46]">·</span>
                  <span className="tabular-nums">
                    {accessRecord.pdfsParsed} / {accessRecord.maxPdfs} PDFs used
                  </span>
                  {accessRecord.expiresAt && (
                    <>
                      <span className="text-[#C89D46]">·</span>
                      <span>Valid till {formatExpiryDate(accessRecord.expiresAt)}</span>
                    </>
                  )}
                </span>
              )
            )}
            <Link
              href="/admin/create"
              className="inst-navy-btn inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 md:px-4 py-2 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5 text-[#E6C77A]" />
              <span>New Test</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inst-outline-btn inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </>
        }
      />

      <main className="max-w-6xl mx-auto px-4 md:px-8 py-8 md:py-10 space-y-8">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#B58A38]">
              Faculty Command Workspace
            </p>
            <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#0F1D3A] mt-0.5">
              {institute.name || 'Institute Dashboard'}
            </h1>
            <p className="text-xs font-mono text-[#525B70] mt-0.5">{user?.email}</p>
          </div>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs text-[#BE123C] flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {toastMsg && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-[#15803D] font-medium flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{toastMsg}</span>
          </div>
        )}

        {/* 4 Compact Tabular KPI Tiles */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Total Tests', value: tests.length, accent: 'text-[#0F1D3A]' },
            { label: 'Active Published', value: publishedCount, accent: 'text-[#15803D]' },
            { label: 'Total Submissions', value: totalSubmissions, accent: 'text-[#0F1D3A]' },
            {
              label: 'Account Status',
              value: institute.name ? 'VERIFIED' : 'SETUP',
              accent: institute.name ? 'text-[#B58A38]' : 'text-amber-700',
            },
          ].map((kpi) => (
            <div key={kpi.label} className="inst-card rounded-xl p-5 space-y-1">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70]">
                {kpi.label}
              </p>
              <p className={`font-mono text-2xl font-bold tabular-nums ${kpi.accent}`}>
                {kpi.value}
              </p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-7">
          {/* Institute Branding Card + Live Admit Card Mini-Preview */}
          <div className="lg:col-span-1">
            <form
              onSubmit={handleSaveBrand}
              className="inst-card rounded-2xl p-6 space-y-4 sticky top-24"
            >
              <div className="flex items-center gap-2.5 pb-3 border-b border-[#E5DFD3]">
                <Building2 className="w-4 h-4 text-[#B58A38]" />
                <div>
                  <h2 className="font-semibold text-sm text-[#0F1D3A]">Institute Branding</h2>
                  <p className="text-[11px] text-[#525B70]">Displayed on Admit Card &amp; Rank Sheet</p>
                </div>
              </div>

              {/* Mini White-Label Preview Strip */}
              <div className="rounded-lg overflow-hidden border border-[#E5DFD3]">
                <div
                  className="px-3.5 py-2.5 text-white flex items-center gap-2.5 border-b-2 border-[#C89D46]"
                  style={{ backgroundColor: institute.primaryColor || '#0F1D3A' }}
                >
                  {institute.logoDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={institute.logoDataUrl}
                      alt="Preview logo"
                      className="w-7 h-7 rounded bg-white object-contain p-0.5 shrink-0"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded bg-white/15 border border-[#C89D46]/60 flex items-center justify-center font-display font-bold text-xs shrink-0">
                      {(institute.name || 'M').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-display text-sm font-medium leading-tight truncate">
                      {institute.name || 'Your Institute Name'}
                    </p>
                    <p className="font-mono text-[9px] text-[#E6C77A] uppercase tracking-[0.1em] truncate">
                      {institute.tagline || 'Admit Card & Rank Header'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-xl border border-dashed border-[#E5DFD3] bg-[#FAF8F4] flex items-center justify-center overflow-hidden shrink-0">
                  {institute.logoDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={institute.logoDataUrl}
                      alt="Institute Logo"
                      className="w-full h-full object-contain p-1 bg-white"
                    />
                  ) : (
                    <Upload className="w-4 h-4 text-[#525B70]" />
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
                    className="inst-outline-btn text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
                  >
                    {institute.logoDataUrl ? 'Change Logo' : 'Upload Logo'}
                  </button>
                  <p className="text-[10px] font-mono text-[#525B70] mt-1">
                    Auto &le; 40 KB
                    {logoSizeKb !== null && (
                      <span className="ml-1 font-semibold text-[#15803D]">({logoSizeKb} KB)</span>
                    )}
                  </p>
                </div>
              </div>

              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1">
                  Institute Name *
                </label>
                <input
                  type="text"
                  required
                  value={institute.name}
                  onChange={(e) => setInstitute((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Sri Vidya Junior College"
                  className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm text-[#0F1D3A] placeholder-[#525B70]/50 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1">
                  Tagline
                </label>
                <input
                  type="text"
                  value={institute.tagline}
                  onChange={(e) => setInstitute((p) => ({ ...p, tagline: e.target.value }))}
                  placeholder="e.g. JEE Main & EAPCET"
                  className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm text-[#0F1D3A] placeholder-[#525B70]/50 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1">
                  WhatsApp Contact
                </label>
                <input
                  type="text"
                  value={institute.contactWhatsApp}
                  onChange={(e) => setInstitute((p) => ({ ...p, contactWhatsApp: e.target.value }))}
                  placeholder="+91 98765 43210"
                  className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A] placeholder-[#525B70]/50 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1.5">
                  Rank PDF Header Color
                </label>
                <div className="flex items-center gap-2">
                  {COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setInstitute((p) => ({ ...p, primaryColor: c }))}
                      className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                        institute.primaryColor === c
                          ? 'border-[#0F1D3A] scale-110 ring-1 ring-[#C89D46]'
                          : 'border-white'
                      }`}
                      style={{ backgroundColor: c }}
                      title={c}
                    />
                  ))}
                  <input
                    type="color"
                    value={institute.primaryColor || '#0F1D3A'}
                    onChange={(e) => setInstitute((p) => ({ ...p, primaryColor: e.target.value }))}
                    className="w-7 h-7 rounded border border-[#E5DFD3] bg-white cursor-pointer"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingBrand}
                className="inst-navy-btn w-full py-2.5 text-xs font-semibold rounded-lg disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                {savingBrand && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Branding
              </button>

              {brandSavedMsg && (
                <p className="text-[11px] text-[#15803D] bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 font-medium">
                  ✓ {brandSavedMsg}
                </p>
              )}
            </form>
          </div>

          {/* Tests List */}
          <div className="lg:col-span-2 space-y-5">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-3xl font-semibold text-[#0F1D3A]">
                Your Examinations
              </h2>
              <Link
                href="/admin/create"
                className="text-xs font-semibold text-[#B58A38] hover:text-[#0F1D3A] inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Create Test
              </Link>
            </div>

            {loadingData ? (
              <div className="inst-card rounded-2xl p-12 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#B58A38] mx-auto mb-2" />
                <p className="text-xs font-mono text-[#525B70]">Loading tests...</p>
              </div>
            ) : tests.length === 0 ? (
              <div className="inst-card rounded-2xl p-12 text-center space-y-3 border-dashed">
                <FileText className="w-8 h-8 text-[#B58A38]/60 mx-auto" />
                <h3 className="font-display text-2xl text-[#0F1D3A]">No tests published yet</h3>
                <p className="text-xs text-[#525B70] max-w-sm mx-auto">
                  Upload any mock paper PDF and launch a 6-character exam code in minutes.
                </p>
                <Link
                  href="/admin/create"
                  className="inst-navy-btn inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold mt-2"
                >
                  <Plus className="w-3.5 h-3.5 text-[#E6C77A]" />
                  Create First Test
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {tests.map((t) => {
                  const testId = t.id || '';
                  const studentUrl =
                    typeof window !== 'undefined'
                      ? `${window.location.origin}/test/${testId}`
                      : `/test/${testId}`;
                  const count = submissionCounts[testId] ?? 0;

                  const badgeColor =
                    t.status === 'published'
                      ? 'text-[#15803D] bg-emerald-50 border-emerald-200'
                      : t.status === 'closed'
                      ? 'text-[#BE123C] bg-rose-50 border-rose-200'
                      : 'text-[#525B70] bg-[#F3EFE6] border-[#E5DFD3]';

                  const startMs = timestampToMillis(t.scheduledStart);
                  const endMs = timestampToMillis(t.scheduledEnd);
                  const schedBadge = getScheduleBadge(t.scheduleMode, startMs, endMs, syncedNowMs);
                  const schedBadgeClass =
                    schedBadge.state === 'live'
                      ? 'bg-emerald-50 text-[#15803D] border-emerald-200'
                      : schedBadge.state === 'upcoming'
                      ? 'bg-[#FBF6EA] text-[#8F6B24] border-[#C89D46]/50'
                      : schedBadge.state === 'ended'
                      ? 'bg-rose-50 text-[#BE123C] border-rose-200'
                      : 'bg-[#F3EFE6] text-[#525B70] border-[#E5DFD3]';
                  const qCountDisplay = t.questionCount ?? t.questions?.length ?? 0;

                  return (
                    <div
                      key={testId}
                      className="inst-card rounded-2xl p-5 md:p-6 hover:border-[#C89D46]/60 transition-colors space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 mb-1.5">
                            <span
                              className={`font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border ${badgeColor}`}
                            >
                              {t.status}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 font-mono text-[10px] font-semibold px-2.5 py-0.5 rounded-full border ${schedBadgeClass}`}
                            >
                              <CalendarClock className="w-3 h-3" />
                              {schedBadge.label}
                            </span>
                            <span className="font-mono text-[10px] text-[#525B70]">
                              {t.examPreset.replace('_', ' ')} · {formatMarkingBadge(t.markingScheme)}
                            </span>
                          </div>
                          <h3 className="font-semibold text-[#0F1D3A] text-base md:text-lg">
                            {t.title}
                          </h3>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-[#525B70] mt-1">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3 text-[#B58A38]" /> {t.durationMinutes}m
                            </span>
                            <span>{qCountDisplay} Qs</span>
                            <span className="inline-flex items-center gap-1 text-[#0F1D3A] font-semibold">
                              <Users className="w-3 h-3 text-[#B58A38]" /> {count} submitted
                            </span>
                          </div>
                        </div>

                        <div className="bg-[#FAF8F4] border border-[#E5DFD3] rounded-xl px-3.5 py-2 text-center">
                          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#525B70]">
                            Join Code
                          </p>
                          <button
                            type="button"
                            onClick={() => copyText(`code-${testId}`, t.joinCode)}
                            className="font-mono font-bold text-base tabular-nums tracking-[0.16em] text-[#0F1D3A] hover:text-[#B58A38] inline-flex items-center gap-1.5 cursor-pointer"
                            title="Copy join code"
                          >
                            {t.joinCode}
                            {copiedId === `code-${testId}` ? (
                              <Check className="w-3.5 h-3.5 text-[#15803D]" />
                            ) : (
                              <Copy className="w-3 h-3 opacity-55" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E5DFD3]">
                        <button
                          type="button"
                          onClick={() => copyText(`link-${testId}`, studentUrl)}
                          className="inst-outline-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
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
                          className="inst-outline-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Preview
                        </Link>

                        <Link
                          href={`/admin/tests/${testId}/results`}
                          className="inst-navy-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold"
                        >
                          <BarChart3 className="w-3.5 h-3.5 text-[#E6C77A]" /> View Results
                        </Link>

                        {t.scheduleMode === 'scheduled' && (
                          <button
                            type="button"
                            disabled={extendingId === testId}
                            onClick={() => handleExtend15Min(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[#C89D46]/55 bg-[#FBF6EA] hover:bg-[#f4e9cc] text-[#8F6B24] disabled:opacity-50 cursor-pointer"
                            title="Push scheduled end time forward by 15 minutes"
                          >
                            {extendingId === testId ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <TimerReset className="w-3 h-3" />
                            )}
                            +15 Min
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setEditingScheduleTest(t)}
                          className="inst-outline-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                          title="Edit exam schedule or switch to Flexible"
                        >
                          <CalendarClock className="w-3 h-3 text-[#B58A38]" />
                          Schedule
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleStatus(t)}
                          className={`ml-auto px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            t.status === 'published'
                              ? 'border-[#C89D46]/60 bg-[#FBF6EA] text-[#8F6B24] hover:bg-[#f4e9cc]'
                              : 'border-emerald-200 bg-emerald-50 text-[#15803D] hover:bg-emerald-100'
                          }`}
                        >
                          {t.status === 'published' ? 'Close' : 'Publish'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteTest(t)}
                          className="p-1.5 text-[#525B70] hover:text-[#BE123C] rounded-lg transition-colors cursor-pointer"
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

      {editingScheduleTest && (
        <ScheduleEditModal
          test={editingScheduleTest}
          onClose={() => setEditingScheduleTest(null)}
          onSave={(input) => handleSaveScheduleEdit(editingScheduleTest, input)}
        />
      )}
    </div>
  );
}
