'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { signOut } from 'firebase/auth';
import { useRouter } from 'next/navigation';
import { getFirebaseAuth } from '@/lib/firebase';
import { ApprovedTeacherRecord, TeacherGateReason } from '@/lib/types';
import { formatExpiryDate, getPlanLabel } from '@/lib/approvedTeachers';
import { InstitutionalNav } from './InstitutionalNav';
import {
  Clock,
  LogOut,
  MessageCircle,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';

interface TeacherAccessGateProps {
  email: string;
  reason: TeacherGateReason;
  message: string;
  record: ApprovedTeacherRecord | null;
  onRefresh: () => Promise<void>;
}

const REASON_META: Record<
  string,
  { badge: string; title: string; icon: typeof ShieldAlert; badgeClass: string }
> = {
  pending: {
    badge: 'Pending Approval',
    title: 'Access Activation Required',
    icon: ShieldAlert,
    badgeClass: 'bg-[#FBF6EA] border-[#C89D46]/60 text-[#8F6B24]',
  },
  paused: {
    badge: 'Subscription Paused',
    title: 'Account Temporarily Paused',
    icon: PauseCircle,
    badgeClass: 'bg-rose-50 border-rose-200 text-[#BE123C]',
  },
  expired: {
    badge: 'Expired',
    title: 'Plan Renewal Required',
    icon: Clock,
    badgeClass: 'bg-amber-50 border-amber-200 text-amber-800',
  },
  limit_reached: {
    badge: 'Limit Reached',
    title: 'Monthly PDF Quota Reached',
    icon: Clock,
    badgeClass: 'bg-amber-50 border-amber-200 text-amber-800',
  },
};

export function TeacherAccessGate({
  email,
  reason,
  message,
  record,
  onRefresh,
}: TeacherAccessGateProps) {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);

  const meta = REASON_META[reason] || REASON_META.pending;
  const Icon = meta.icon;

  const rawWhatsApp = (process.env.NEXT_PUBLIC_ADMIN_WHATSAPP || '').replace(/\D/g, '');
  const waText = encodeURIComponent(
    `Hello MeritDesk Admin, please activate/renew my Teacher Portal account.\n\nEmail: ${email}\nStatus: ${meta.badge}${
      record?.instituteName ? `\nInstitute: ${record.instituteName}` : ''
    }`
  );
  const waUrl = rawWhatsApp ? `https://wa.me/${rawWhatsApp}?text=${waText}` : `https://wa.me/?text=${waText}`;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(getFirebaseAuth());
    } finally {
      router.replace('/admin/login');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#0F1D3A] flex flex-col">
      <InstitutionalNav
        variant="admin"
        active="admin"
        rightSlot={
          <button
            type="button"
            onClick={handleLogout}
            className="inst-outline-btn inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-lg cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        }
      />

      <main className="flex-1 inst-paper-grid flex items-center justify-center p-5 py-12">
        <div className="w-full max-w-lg inst-card rounded-2xl overflow-hidden">
          <div className="bg-[#0F1D3A] text-white px-7 py-6 border-b-2 border-[#C89D46]">
            <div className="flex items-center justify-between gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 border border-[#C89D46]/50 flex items-center justify-center">
                <Icon className="w-5 h-5 text-[#E6C77A]" />
              </div>
              <span
                className={`font-mono text-[10px] font-bold uppercase tracking-[0.12em] px-2.5 py-1 rounded-full border ${meta.badgeClass}`}
              >
                {meta.badge}
              </span>
            </div>
            <h1 className="font-display text-3xl font-medium text-white mt-4 leading-tight">
              {meta.title}
            </h1>
            <p className="text-xs text-white/75 mt-1 leading-relaxed">{message}</p>
          </div>

          <div className="p-7 bg-white space-y-5">
            {/* Account Summary */}
            <div className="rounded-xl bg-[#FAF8F4] border border-[#E5DFD3] p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">
                  Signed-in Email
                </span>
                <span className="font-mono font-semibold text-[#0F1D3A] truncate">{email}</span>
              </div>
              {record && (
                <>
                  <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-[#E5DFD3]">
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">
                      Current Plan
                    </span>
                    <span className="font-semibold text-[#0F1D3A]">
                      {getPlanLabel(record.plan)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">
                      PDF Usage
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#0F1D3A]">
                      {record.pdfsParsed} / {record.maxPdfs} PDFs used
                    </span>
                  </div>
                  {record.expiresAt && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#525B70]">
                        Valid Till
                      </span>
                      <span className="font-mono font-semibold text-[#0F1D3A]">
                        {formatExpiryDate(record.expiresAt)}
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3.5 px-5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-xs"
            >
              <MessageCircle className="w-4 h-4" />
              Activate via WhatsApp
            </a>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="inst-outline-btn py-2.5 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh Status
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inst-outline-btn py-2.5 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>

            <p className="text-center text-[11px] text-[#525B70]">
              Want to preview first?{' '}
              <Link href="/" className="font-semibold text-[#0F1D3A] underline underline-offset-2">
                Try the Interactive NTA Demo
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
