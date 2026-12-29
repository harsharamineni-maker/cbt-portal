'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTeacherAuth } from '@/lib/useTeacherAuth';
import {
  deleteApprovedTeacher,
  formatExpiryDate,
  getPlanLabel,
  listApprovedTeachers,
  renewTeacherOneMonth,
  setTeacherStatus,
  TEACHER_PLAN_PRESETS,
  upsertApprovedTeacher,
} from '@/lib/approvedTeachers';
import {
  ApprovedTeacherRecord,
  TeacherAccessStatus,
  TeacherPlan,
} from '@/lib/types';
import { InstitutionalNav } from '@/components/institutional/InstitutionalNav';
import {
  AlertCircle,
  ArrowLeft,
  CalendarPlus,
  CheckCircle2,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

function toDateInputValue(ms: number | null): string {
  if (!ms) return '';
  try {
    return new Date(ms).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

export default function SuperAdminPage() {
  const router = useRouter();
  const { user, loading: authLoading, isFirebaseConfigured, isSuperAdmin } = useTeacherAuth();

  const [clients, setClients] = useState<ApprovedTeacherRecord[]>([]);
  const [loadingClients, setLoadingClients] = useState(true);
  const [nowMs, setNowMs] = useState(0);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Form state
  const [email, setEmail] = useState('');
  const [instituteName, setInstituteName] = useState('');
  const [plan, setPlan] = useState<TeacherPlan>('monthly');
  const [status, setStatus] = useState<TeacherAccessStatus>('active');
  const [maxPdfs, setMaxPdfs] = useState(8);
  const [expiryDate, setExpiryDate] = useState(() =>
    toDateInputValue(Date.now() + 30 * 24 * 60 * 60 * 1000)
  );
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadClients = useCallback(async () => {
    setLoadingClients(true);
    setError('');
    try {
      const list = await listApprovedTeachers();
      setClients(list);
      setNowMs(Date.now());
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load approved teachers. Check Firestore rules.'
      );
    } finally {
      setLoadingClients(false);
    }
  }, []);

  // Redirect anyone who isn't the Super Admin
  useEffect(() => {
    if (authLoading || !isFirebaseConfigured) return;
    if (!user) {
      router.replace('/admin/login');
      return;
    }
    if (!isSuperAdmin) {
      router.replace('/admin');
    }
  }, [authLoading, isFirebaseConfigured, user, isSuperAdmin, router]);

  useEffect(() => {
    if (!user || !isSuperAdmin) return;
    let cancelled = false;
    async function init() {
      try {
        const list = await listApprovedTeachers();
        if (cancelled) return;
        setClients(list);
        setNowMs(Date.now());
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load approved teachers. Check Firestore rules.'
          );
        }
      } finally {
        if (!cancelled) setLoadingClients(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [user, isSuperAdmin]);

  const handlePlanChange = (nextPlan: TeacherPlan) => {
    setPlan(nextPlan);
    const preset = TEACHER_PLAN_PRESETS.find((p) => p.id === nextPlan);
    if (preset && nextPlan !== 'custom') {
      setMaxPdfs(preset.maxPdfs);
      setStatus(preset.defaultStatus);
      setExpiryDate(toDateInputValue(Date.now() + preset.durationDays * 24 * 60 * 60 * 1000));
    }
  };

  const handleAddOrUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!email.trim() || !email.includes('@')) {
      setError('Enter a valid Gmail / teacher email address.');
      return;
    }

    setSaving(true);
    try {
      const expiresAt = expiryDate
        ? Date.parse(`${expiryDate}T23:59:59.999Z`)
        : null;
      const existing = clients.find((c) => c.email === email.trim().toLowerCase());
      await upsertApprovedTeacher({
        email: email.trim().toLowerCase(),
        instituteName: instituteName.trim() || 'Coaching Institute',
        plan,
        status,
        maxPdfs,
        pdfsParsed: existing?.pdfsParsed ?? 0,
        expiresAt,
        notes,
        createdAt: existing?.createdAt,
      });

      setSuccessMsg(`Saved ${email.trim().toLowerCase()} successfully.`);
      setEmail('');
      setInstituteName('');
      setNotes('');
      await loadClients();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save institute.');
    } finally {
      setSaving(false);
    }
  };

  const handleRenew = async (rec: ApprovedTeacherRecord) => {
    setError('');
    try {
      await renewTeacherOneMonth(rec);
      setSuccessMsg(`Extended ${rec.email} by +1 month & reset PDF quota to 0.`);
      await loadClients();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Renewal failed.');
    }
  };

  const handleTogglePause = async (rec: ApprovedTeacherRecord) => {
    setError('');
    const nextStatus: TeacherAccessStatus = rec.status === 'paused' ? 'active' : 'paused';
    try {
      await setTeacherStatus(rec.email, nextStatus);
      await loadClients();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleDelete = async (rec: ApprovedTeacherRecord) => {
    if (!window.confirm(`Remove access for ${rec.email} (${rec.instituteName})?`)) return;
    setError('');
    try {
      await deleteApprovedTeacher(rec.email);
      await loadClients();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  if (authLoading || !user || !isSuperAdmin) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#B58A38]" />
      </div>
    );
  }

  const activeCount = clients.filter((c) => c.status === 'active' || c.status === 'trial').length;
  const expiredCount =
    nowMs > 0
      ? clients.filter((c) => c.expiresAt !== null && c.expiresAt < nowMs).length
      : 0;
  const totalPdfs = clients.reduce((sum, c) => sum + (c.pdfsParsed || 0), 0);

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#0F1D3A]">
      <InstitutionalNav
        variant="admin"
        active="admin"
        rightSlot={
          <Link
            href="/admin"
            className="inst-outline-btn inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-lg"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Teacher Dashboard
          </Link>
        }
      />

      <main className="max-w-7xl mx-auto px-4 md:px-8 py-8 space-y-7">
        {/* Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#B58A38] inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              Private Super Admin Console
            </p>
            <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#0F1D3A] mt-0.5">
              Institute License Manager
            </h1>
            <p className="text-xs font-mono text-[#525B70] mt-0.5">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={loadClients}
            className="inst-outline-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingClients ? 'animate-spin' : ''}`} />
            Refresh List
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Total Institutes', value: clients.length, accent: 'text-[#0F1D3A]' },
            { label: 'Active / Trial', value: activeCount, accent: 'text-[#15803D]' },
            { label: 'Expired Plans', value: expiredCount, accent: expiredCount > 0 ? 'text-[#BE123C]' : 'text-[#525B70]' },
            { label: 'PDFs Parsed (All)', value: totalPdfs, accent: 'text-[#B58A38]' },
          ].map((k) => (
            <div key={k.label} className="inst-card rounded-xl p-4">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70]">
                {k.label}
              </p>
              <p className={`font-mono text-2xl font-bold tabular-nums mt-1 ${k.accent}`}>
                {k.value}
              </p>
            </div>
          ))}
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs text-[#BE123C] flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-[#15803D] font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
          {/* Add / Approve Institute Form */}
          <form
            onSubmit={handleAddOrUpdate}
            className="lg:col-span-4 inst-card rounded-2xl p-6 space-y-4 lg:sticky lg:top-24"
          >
            <div className="flex items-center gap-2 pb-3 border-b border-[#E5DFD3]">
              <Plus className="w-4 h-4 text-[#B58A38]" />
              <h2 className="font-semibold text-sm text-[#0F1D3A]">
                Add / Approve Institute
              </h2>
            </div>

            <div>
              <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1">
                Teacher Gmail *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="principal@gmail.com"
                className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1">
                Institute Name *
              </label>
              <input
                type="text"
                required
                value={instituteName}
                onChange={(e) => setInstituteName(e.target.value)}
                placeholder="e.g. Sri Vidya Junior College"
                className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm text-[#0F1D3A] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1">
                Plan Preset
              </label>
              <select
                value={plan}
                onChange={(e) => handlePlanChange(e.target.value as TeacherPlan)}
                className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-medium text-[#0F1D3A] focus:outline-none"
              >
                <option value="trial">Free Trial (1 PDF / 7 days)</option>
                <option value="pay_per_test">Pay-Per-Test (1 PDF / 30 days)</option>
                <option value="monthly">Monthly Batch (8 PDFs / 30 days)</option>
                <option value="exam_season">Exam Season (25 PDFs / 90 days)</option>
                <option value="custom">Custom</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1">
                  Max PDFs
                </label>
                <input
                  type="number"
                  min={0}
                  value={maxPdfs}
                  onChange={(e) => setMaxPdfs(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A] focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TeacherAccessStatus)}
                  className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-medium text-[#0F1D3A] focus:outline-none"
                >
                  <option value="active">active</option>
                  <option value="trial">trial</option>
                  <option value="paused">paused</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1">
                Expires On
              </label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1">
                Admin Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. UPI ₹2999 received 29 Dec"
                className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-xs text-[#0F1D3A] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inst-navy-btn w-full py-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save / Approve Teacher
            </button>
          </form>

          {/* Active Clients Table */}
          <div className="lg:col-span-8 inst-card rounded-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#F3EFE6] border-b border-[#E5DFD3] flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl font-medium text-[#0F1D3A]">
                Approved Teachers ({clients.length})
              </h2>
            </div>

            {loadingClients ? (
              <div className="p-12 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#B58A38] mx-auto mb-2" />
                <p className="text-xs font-mono text-[#525B70]">Loading clients...</p>
              </div>
            ) : clients.length === 0 ? (
              <div className="p-12 text-center bg-white text-[#525B70]">
                <p className="font-semibold text-sm text-[#0F1D3A]">No approved institutes yet</p>
                <p className="text-xs mt-1">Use the form on the left to activate your first client.</p>
              </div>
            ) : (
              <div className="overflow-x-auto bg-white">
                <table className="w-full text-xs">
                  <thead className="bg-[#FAF8F4] border-b border-[#E5DFD3]">
                    <tr>
                      <th className="text-left py-3 px-4 font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">
                        Institute / Email
                      </th>
                      <th className="text-left py-3 px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">
                        Plan
                      </th>
                      <th className="text-center py-3 px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">
                        Quota
                      </th>
                      <th className="text-left py-3 px-3 font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">
                        Expiry
                      </th>
                      <th className="text-right py-3 px-4 font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5DFD3]">
                    {clients.map((rec) => {
                      const isExpired =
                        nowMs > 0 && rec.expiresAt !== null && rec.expiresAt < nowMs;
                      const statusClass =
                        rec.status === 'paused'
                          ? 'bg-rose-50 text-[#BE123C] border-rose-200'
                          : isExpired
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : rec.status === 'trial'
                          ? 'bg-[#FBF6EA] text-[#8F6B24] border-[#C89D46]/45'
                          : 'bg-emerald-50 text-[#15803D] border-emerald-200';

                      return (
                        <tr key={rec.email} className="hover:bg-[#FAF8F4] transition-colors">
                          <td className="py-3.5 px-4">
                            <p className="font-semibold text-[#0F1D3A]">{rec.instituteName}</p>
                            <p className="font-mono text-[11px] text-[#525B70]">{rec.email}</p>
                            {rec.notes && (
                              <p className="text-[10.5px] text-[#8F6B24] mt-0.5">{rec.notes}</p>
                            )}
                          </td>
                          <td className="py-3.5 px-3">
                            <div className="space-y-1">
                              <span className="font-medium text-[#0F1D3A] block">
                                {getPlanLabel(rec.plan)}
                              </span>
                              <span
                                className={`inline-block font-mono text-[9px] font-bold uppercase px-2 py-0.5 rounded-full border ${statusClass}`}
                              >
                                {rec.status === 'paused'
                                  ? 'paused'
                                  : isExpired
                                  ? 'expired'
                                  : rec.status}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-center font-mono tabular-nums font-semibold text-[#0F1D3A]">
                            {rec.pdfsParsed} / {rec.maxPdfs}
                          </td>
                          <td className="py-3.5 px-3 font-mono text-[11px] text-[#525B70] whitespace-nowrap">
                            {formatExpiryDate(rec.expiresAt)}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleRenew(rec)}
                                title="+1 Month & Reset PDF Quota"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FBF6EA] hover:bg-[#f4e9cc] border border-[#C89D46]/50 text-[#8F6B24] font-semibold text-[11px] whitespace-nowrap cursor-pointer"
                              >
                                <CalendarPlus className="w-3.5 h-3.5" />
                                +1 Mo
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTogglePause(rec)}
                                title={rec.status === 'paused' ? 'Activate' : 'Pause'}
                                className="p-1.5 rounded-lg border border-[#E5DFD3] bg-white hover:border-[#0F1D3A] text-[#0F1D3A] cursor-pointer"
                              >
                                {rec.status === 'paused' ? (
                                  <PlayCircle className="w-3.5 h-3.5 text-[#15803D]" />
                                ) : (
                                  <PauseCircle className="w-3.5 h-3.5 text-[#B58A38]" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(rec)}
                                title="Delete institute access"
                                className="p-1.5 rounded-lg border border-[#E5DFD3] bg-white hover:border-rose-300 hover:bg-rose-50 text-[#525B70] hover:text-[#BE123C] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
