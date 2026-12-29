'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface FloatingLuxuryNavProps {
  active?: 'home' | 'join' | 'upload' | 'admin';
  onQuickUpload?: () => void;
}

export function FloatingLuxuryNav({ active = 'home', onQuickUpload }: FloatingLuxuryNavProps) {
  return (
    <div className="sticky top-4 z-50 px-4 flex justify-center pointer-events-none">
      <nav className="pointer-events-auto luxury-glass w-full max-w-5xl rounded-full px-4 md:px-6 py-2.5 flex items-center justify-between gap-4">
        {/* Custom Geometric Gold Monogram */}
        <Link href="/" className="flex items-center gap-2.5 group">
          <span className="w-8 h-8 rounded-full bg-[#0B0D13] border border-[#D4AF37]/45 flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,244,214,0.3)] group-hover:border-[#F6E2B3]/70 transition-colors">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 2.5L21 12L12 21.5L3 12L12 2.5Z"
                stroke="#D4AF37"
                strokeWidth="1.6"
              />
              <path d="M12 7L17 12L12 17L7 12L12 7Z" fill="#F6E2B3" fillOpacity="0.85" />
            </svg>
          </span>
          <div className="flex items-baseline gap-2">
            <span className="font-semibold tracking-tight text-sm text-[#F5F2EB]">ExamPulse</span>
            <span className="hidden sm:inline font-mono text-[10px] uppercase tracking-[0.18em] text-[#D4AF37]/80">
              Showroom
            </span>
          </div>
        </Link>

        {/* Links + Shimmer CTA */}
        <div className="flex items-center gap-1.5 md:gap-2.5 text-xs font-semibold">
          <Link
            href="/join"
            className={cn(
              'hidden sm:inline-flex px-3.5 py-1.5 rounded-full transition-colors',
              active === 'join'
                ? 'bg-white/10 text-[#F6E2B3] border border-[#D4AF37]/30'
                : 'text-[#9E9584] hover:text-[#F5F2EB]'
            )}
          >
            Join Exam
          </Link>

          {onQuickUpload ? (
            <button
              type="button"
              onClick={onQuickUpload}
              className={cn(
                'hidden md:inline-flex px-3.5 py-1.5 rounded-full transition-colors cursor-pointer',
                active === 'upload'
                  ? 'bg-white/10 text-[#F6E2B3] border border-[#D4AF37]/30'
                  : 'text-[#9E9584] hover:text-[#F5F2EB]'
              )}
            >
              PDF Studio
            </button>
          ) : (
            <Link
              href="/admin/create"
              className={cn(
                'hidden md:inline-flex px-3.5 py-1.5 rounded-full transition-colors',
                active === 'upload'
                  ? 'bg-white/10 text-[#F6E2B3] border border-[#D4AF37]/30'
                  : 'text-[#9E9584] hover:text-[#F5F2EB]'
              )}
            >
              PDF Studio
            </Link>
          )}

          <Link
            href="/admin/login"
            className="gold-shimmer-btn inline-flex items-center gap-1 px-4 py-2 rounded-full text-xs"
          >
            Teacher Portal
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </nav>
    </div>
  );
}
