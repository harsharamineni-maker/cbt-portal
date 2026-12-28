'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getTestByJoinCode } from '@/lib/firestoreHelpers';
import { isFirebaseConfigured } from '@/lib/firebase';
import { ArrowLeft, ArrowRight, Loader2, AlertCircle } from 'lucide-react';

export default function JoinTestPage() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length !== 6) {
      setError('Please enter a valid 6-character Join Code.');
      return;
    }
    if (!isFirebaseConfigured) {
      setError('Firebase is not configured yet. Try the Instant Demo on the home page.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const test = await getTestByJoinCode(clean);
      if (!test || !test.id) {
        setError('No published test found for this Join Code. Please verify with your institute.');
        return;
      }
      router.push(`/test/${test.id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not verify Join Code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#0F1115] flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-md space-y-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F1115]/60 hover:text-[#0F1115] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to ExamPulse
        </Link>

        {/* Centered Glass-Rimmed Admittance Card */}
        <div className="liquid-glass rounded-3xl overflow-hidden">
          <div className="bg-[#0F1115] px-8 py-8 text-white">
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#C6A86B]">
              Student Admittance
            </p>
            <h1 className="font-display text-4xl mt-1.5 leading-tight">Enter Live Test</h1>
            <p className="text-sm text-white/60 mt-1.5">
              Input the 6-character code issued by your coaching institute.
            </p>
          </div>

          <form onSubmit={handleJoin} className="p-8 space-y-5 bg-[#FAF9F6]/85">
            {error && (
              <div className="bg-[#BE123C]/8 border border-[#BE123C]/25 rounded-xl p-3 text-xs text-[#BE123C] font-medium flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="join-code-input"
                className="block font-mono text-[10px] uppercase tracking-[0.2em] text-[#0F1115]/55 mb-2 text-center"
              >
                6-Character Join Code
              </label>
              <input
                id="join-code-input"
                type="text"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="ABC234"
                autoFocus
                className="w-full text-center font-mono text-3xl font-semibold tabular-nums tracking-[0.38em] py-4 bg-white border border-[#0F1115]/15 focus:border-[#B59352] rounded-2xl text-[#0F1115] placeholder-[#0F1115]/20 focus:outline-none uppercase transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={loading || code.trim().length < 6}
              className="w-full py-3.5 bg-[#0F1115] hover:bg-[#1a1e26] disabled:opacity-40 text-[#FAF9F6] font-semibold rounded-full text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#C6A86B]" />
                  Locating Exam...
                </>
              ) : (
                <>
                  Proceed to Lobby
                  <ArrowRight className="w-4 h-4 text-[#C6A86B]" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
