'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { onAuthStateChanged } from 'firebase/auth';
import { getFirebaseAuth, isFirebaseConfigured } from '@/lib/firebase';

interface InstitutionalNavProps {
  variant?: 'landing' | 'subpage' | 'admin';
  active?: 'home' | 'join' | 'admin';
  rightSlot?: React.ReactNode;
}

export function MeritDeskCrest({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="36" height="36" rx="8" fill="#0F1D3A" />
      <rect
        x="1.25"
        y="1.25"
        width="33.5"
        height="33.5"
        rx="6.75"
        stroke="#C89D46"
        strokeOpacity="0.6"
        strokeWidth="1"
      />
      <path
        d="M9.5 24.5V12L18 19.5L26.5 12V24.5"
        stroke="#FAF8F4"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 26.5H24"
        stroke="#C89D46"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function InstitutionalNav({
  variant = 'landing',
  active = 'home',
  rightSlot,
}: InstitutionalNavProps) {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const auth = getFirebaseAuth();
    if (!auth) return;
    const unsub = onAuthStateChanged(auth, (u) => setSignedIn(Boolean(u)));
    return () => unsub();
  }, []);

  const teacherHref = signedIn ? '/admin' : '/admin/login';

  return (
    <header className="sticky top-0 z-40 bg-[#FAF8F4]/92 backdrop-blur-md border-b border-[#E5DFD3]">
      <div className="max-w-6xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-4">
        {/* Left: Crest + Wordmark */}
        <Link href="/" className="flex items-center gap-3 min-w-0 group">
          <MeritDeskCrest size={34} />
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5 leading-none">
              <span className="font-display font-semibold text-lg md:text-[20px] tracking-[-0.015em] text-[#0F1D3A]">
                MeritDesk
              </span>
              <span className="font-mono text-[10px] font-bold tracking-[0.14em] uppercase text-[#B58A38]">
                CBT
              </span>
            </div>
            <p className="hidden md:block text-[10px] font-medium tracking-[0.04em] text-[#525B70] mt-0.5 leading-none">
              NTA-Grade Exam Infrastructure
            </p>
          </div>
        </Link>

        {/* Center Links (Landing only) */}
        {variant === 'landing' && (
          <nav className="hidden md:flex items-center gap-7 text-[13px] font-medium text-[#525B70]">
            <a
              href="#proof-console"
              className="hover:text-[#0F1D3A] transition-colors"
            >
              Proof Console
            </a>
            <a
              href="#how-it-works"
              className="hover:text-[#0F1D3A] transition-colors"
            >
              How It Works
            </a>
            <a
              href="#plans"
              className="hover:text-[#0F1D3A] transition-colors"
            >
              Plans
            </a>
          </nav>
        )}

        {/* Right Controls */}
        {rightSlot ? (
          <div className="flex items-center gap-2.5 shrink-0">{rightSlot}</div>
        ) : (
          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              href="/join"
              className={`inst-outline-btn px-3.5 md:px-4 py-2 rounded-lg text-xs font-semibold ${
                active === 'join' ? 'border-[#0F1D3A] bg-[#F3EFE6]' : ''
              }`}
            >
              Join Exam
            </Link>
            <Link
              href={teacherHref}
              className="inst-navy-btn px-3.5 md:px-4 py-2 rounded-lg text-xs font-semibold"
            >
              {signedIn ? 'Dashboard' : 'Teacher Portal'}
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
