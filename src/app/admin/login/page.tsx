'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { getFirebaseAuth, googleProvider, isFirebaseConfigured } from '@/lib/firebase';
import { useTeacherAuth } from '@/lib/useTeacherAuth';
import { InstitutionalNav } from '@/components/institutional/InstitutionalNav';
import { Mail, Lock, Loader2, AlertCircle, ArrowLeft } from 'lucide-react';

export default function AdminLoginPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useTeacherAuth();

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!authLoading && user) {
      router.replace('/admin');
    }
  }, [user, authLoading, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const auth = getFirebaseAuth();
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else {
        await createUserWithEmailAndPassword(auth, email.trim(), password);
      }
      router.replace('/admin');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setError(msg.replace(/^Firebase:\s*/i, ''));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setSubmitting(true);
    try {
      const auth = getFirebaseAuth();
      await signInWithPopup(auth, googleProvider);
      router.replace('/admin');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setError(msg.replace(/^Firebase:\s*/i, ''));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#0F1D3A] flex flex-col">
      <InstitutionalNav variant="subpage" active="admin" />

      <main className="flex-1 inst-paper-grid flex flex-col items-center justify-center p-5 py-12">
        <div className="w-full max-w-md space-y-5">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#525B70] hover:text-[#0F1D3A] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to MeritDesk CBT
          </Link>

          <div className="inst-card rounded-2xl overflow-hidden">
            <div className="bg-[#0F1D3A] text-white px-7 py-6 border-b-2 border-[#C89D46] text-center space-y-1">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#E6C77A]">
                Faculty Console
              </p>
              <h1 className="font-display text-3xl font-medium text-white">
                Teacher Portal
              </h1>
              <p className="text-xs text-white/70">
                Digitize papers, brand your institute &amp; publish rank sheets.
              </p>
            </div>

            <div className="p-7 space-y-5 bg-white">
              {!isFirebaseConfigured && (
                <div className="bg-[#FBF6EA] border border-[#C89D46]/45 rounded-xl p-3.5 flex gap-3 text-[#0F1D3A]">
                  <AlertCircle className="w-4 h-4 text-[#B58A38] shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed">
                    Configure <code>NEXT_PUBLIC_FIREBASE_*</code> from <code>.env.example</code> in{' '}
                    <code>.env.local</code>, enable Email/Password &amp; Google Auth + Firestore,
                    then restart.
                  </p>
                </div>
              )}

              {error && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-[#BE123C] font-medium flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-2 border border-[#E5DFD3] bg-[#F3EFE6] p-1 rounded-lg text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                  className={`py-2 rounded-md transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-[#0F1D3A] text-white'
                      : 'text-[#525B70] hover:text-[#0F1D3A]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError('');
                  }}
                  className={`py-2 rounded-md transition-colors cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-[#0F1D3A] text-white'
                      : 'text-[#525B70] hover:text-[#0F1D3A]'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1.5">
                    Institute Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#B58A38] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="principal@college.in"
                      className="w-full pl-9 pr-4 py-2.5 bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg text-sm text-[#0F1D3A] placeholder-[#525B70]/50 focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70] mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#B58A38] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full pl-9 pr-4 py-2.5 bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg text-sm text-[#0F1D3A] placeholder-[#525B70]/50 focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !isFirebaseConfigured}
                  className="inst-navy-btn w-full py-3 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {mode === 'login' ? 'Sign In to Workspace' : 'Create Faculty Account'}
                </button>
              </form>

              <div className="flex items-center gap-3">
                <div className="flex-1 h-px bg-[#E5DFD3]" />
                <span className="font-mono text-[10px] text-[#525B70] tracking-widest">OR</span>
                <div className="flex-1 h-px bg-[#E5DFD3]" />
              </div>

              <button
                type="button"
                onClick={handleGoogle}
                disabled={submitting || !isFirebaseConfigured}
                className="inst-outline-btn w-full py-2.5 px-4 disabled:opacity-45 rounded-lg font-semibold text-xs flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                Continue with Google
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
