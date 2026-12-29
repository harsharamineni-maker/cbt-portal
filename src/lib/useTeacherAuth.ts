'use client';

import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth, isFirebaseConfigured } from './firebase';
import { ApprovedTeacherRecord, TeacherGateReason } from './types';
import {
  evaluateTeacherAccess,
  getApprovedTeacher,
  normalizeEmail,
} from './approvedTeachers';

export interface TeacherAuthState {
  user: User | null;
  loading: boolean;
  isFirebaseConfigured: boolean;
  accessRecord: ApprovedTeacherRecord | null;
  isSuperAdmin: boolean;
  accessAllowed: boolean;
  gateReason: TeacherGateReason;
  gateMessage: string;
  refreshAccess: () => Promise<void>;
}

const SUPER_ADMIN_EMAIL = normalizeEmail(
  process.env.NEXT_PUBLIC_SUPER_ADMIN_EMAIL || ''
);

export function useTeacherAuth(): TeacherAuthState {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [accessRecord, setAccessRecord] = useState<ApprovedTeacherRecord | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [accessAllowed, setAccessAllowed] = useState(false);
  const [gateReason, setGateReason] = useState<TeacherGateReason>('unauthenticated');
  const [gateMessage, setGateMessage] = useState('Please sign in with your institute email.');

  const checkAccess = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      setAccessRecord(null);
      setIsSuperAdmin(false);
      setAccessAllowed(false);
      setGateReason('unauthenticated');
      setGateMessage('Please sign in with your institute email.');
      setLoading(false);
      return;
    }

    const email = normalizeEmail(firebaseUser.email || '');
    if (SUPER_ADMIN_EMAIL && email === SUPER_ADMIN_EMAIL) {
      setAccessRecord(null);
      setIsSuperAdmin(true);
      setAccessAllowed(true);
      setGateReason('super_admin');
      setGateMessage('Super Admin — Unlimited Access');
      setLoading(false);
      return;
    }

    try {
      const record = await getApprovedTeacher(email);
      const evaluation = evaluateTeacherAccess(email, record, SUPER_ADMIN_EMAIL);
      setAccessRecord(record);
      setIsSuperAdmin(false);
      setAccessAllowed(evaluation.allowed);
      setGateReason(evaluation.reason);
      setGateMessage(evaluation.message);
    } catch {
      setAccessRecord(null);
      setIsSuperAdmin(false);
      setAccessAllowed(false);
      setGateReason('pending');
      setGateMessage('Account not activated yet. Contact admin on WhatsApp.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setLoading(true);
      void checkAccess(firebaseUser);
    });
    return () => unsubscribe();
  }, [checkAccess]);

  const refreshAccess = useCallback(async () => {
    setLoading(true);
    await checkAccess(user);
  }, [checkAccess, user]);

  return {
    user,
    loading,
    isFirebaseConfigured,
    accessRecord,
    isSuperAdmin,
    accessAllowed,
    gateReason,
    gateMessage,
    refreshAccess,
  };
}
