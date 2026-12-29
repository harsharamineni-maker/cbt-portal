'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getTestByJoinCode } from '@/lib/firestoreHelpers';
import { isFirebaseConfigured } from '@/lib/firebase';
import { InstitutionalNav } from '@/components/institutional/InstitutionalNav';
import { ArrowLeft, ArrowRight, Loader2, AlertCircle, ShieldCheck } from 'lucide-react';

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
      setError('Firebase is not configured yet. Try the Instant NTA Demo on the home page.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const test = await getTestByJoinCode(clean);
      if (!test || !test.id) {
        setError('No published test found for this Join Code. Verify with your institute.');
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
    <div className="min-h-screen bg-[#FAF8F4] text-[#0F1D3A] flex flex-col">
      <InstitutionalNav variant="subpage" active="join" />

      <main className="flex-1 inst-paper-grid flex flex-col items-center justify-center p-5 py-12">
        <div className="w-full max-w-md space-y-5">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525B70] hover:text-[#0F1D3A] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to MeritDesk CBT
          </Link>

          {/* Official Exam Admit Card Entry */}
          <div className="inst-card rounded-2xl overflow-hidden">
            <div className="bg-[#0F1D3A] text-white px-7 py-6 border-b-2 border-[#C89D46] text-center space-y-1">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#E6C77A]">
                Official Candidate Entry
              </p>
              <h1 className="font-display text-3xl font-medium text-white">
                Enter Exam Hall
              </h1>
              <p className="text-xs text-white/70">
                Input the 6-character code issued by your coaching institute.
              </p>
            </div>

            <form onSubmit={handleJoin} className="p-7 space-y-5 bg-white">
              {error && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-[#BE123C] font-medium flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="join-code-input"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#525B70] mb-2 text-center"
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
                  className="w-full text-center font-mono text-3xl font-semibold tabular-nums tracking-[0.36em] py-4 bg-[#FAF8F4] border border-[#E5DFD3] focus:border-[#0F1D3A] focus:bg-white rounded-xl text-[#0F1D3A] placeholder-[#525B70]/30 uppercase focus:outline-none transition-all"
                />
              </div>

              <button
                type="submit"
                disabled={loading || code.trim().length < 6}
                className="inst-navy-btn w-full py-3.5 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Locating Exam...
                  </>
                ) : (
                  <>
                    Proceed to Admit Card
                    <ArrowRight className="w-4 h-4 text-[#E6C77A]" />
                  </>
                )}
              </button>

              <p className="text-[11px] text-[#525B70] flex items-center justify-center gap-1.5 pt-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[#B58A38]" />
                Progress is auto-saved safely in your browser.
              </p>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
