import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';
import { getFirebaseDb } from './firebase';
import {
  ApprovedTeacherRecord,
  TeacherAccessStatus,
  TeacherGateReason,
  TeacherPlan,
} from './types';

export interface PlanPresetConfig {
  id: TeacherPlan;
  label: string;
  shortLabel: string;
  maxPdfs: number;
  durationDays: number;
  defaultStatus: TeacherAccessStatus;
}

export const TEACHER_PLAN_PRESETS: PlanPresetConfig[] = [
  {
    id: 'trial',
    label: 'Free Trial',
    shortLabel: 'Trial',
    maxPdfs: 1,
    durationDays: 7,
    defaultStatus: 'trial',
  },
  {
    id: 'pay_per_test',
    label: 'Pay-Per-Test',
    shortLabel: 'Pay-Per-Test',
    maxPdfs: 1,
    durationDays: 30,
    defaultStatus: 'active',
  },
  {
    id: 'monthly',
    label: 'Monthly Batch',
    shortLabel: 'Monthly',
    maxPdfs: 8,
    durationDays: 30,
    defaultStatus: 'active',
  },
  {
    id: 'exam_season',
    label: 'Exam Season',
    shortLabel: 'Exam Season',
    maxPdfs: 25,
    durationDays: 90,
    defaultStatus: 'active',
  },
  {
    id: 'custom',
    label: 'Custom',
    shortLabel: 'Custom',
    maxPdfs: 10,
    durationDays: 30,
    defaultStatus: 'active',
  },
];

export function getPlanLabel(plan: TeacherPlan | string): string {
  const found = TEACHER_PLAN_PRESETS.find((p) => p.id === plan);
  return found ? found.shortLabel : plan;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function evaluateTeacherAccess(
  email: string | null | undefined,
  record: ApprovedTeacherRecord | null,
  superAdminEmail: string
): { allowed: boolean; reason: TeacherGateReason; message: string } {
  if (!email) {
    return {
      allowed: false,
      reason: 'unauthenticated',
      message: 'Please sign in with your institute email.',
    };
  }

  const normalized = normalizeEmail(email);
  const admin = normalizeEmail(superAdminEmail);
  if (admin && normalized === admin) {
    return { allowed: true, reason: 'super_admin', message: 'Super Admin — Unlimited Access' };
  }

  if (!record) {
    return {
      allowed: false,
      reason: 'pending',
      message: 'Account not activated yet. Contact admin on WhatsApp.',
    };
  }

  if (record.status !== 'active' && record.status !== 'trial') {
    return {
      allowed: false,
      reason: 'paused',
      message: 'Your subscription is paused.',
    };
  }

  if (record.expiresAt !== null && record.expiresAt < Date.now()) {
    return {
      allowed: false,
      reason: 'expired',
      message: 'Your plan has expired. Renew via UPI to continue.',
    };
  }

  if (record.pdfsParsed >= record.maxPdfs) {
    return {
      allowed: false,
      reason: 'limit_reached',
      message: 'Monthly PDF limit reached for your plan.',
    };
  }

  return { allowed: true, reason: 'ok', message: 'Active' };
}

export async function getApprovedTeacher(email: string): Promise<ApprovedTeacherRecord | null> {
  const key = normalizeEmail(email);
  if (!key) return null;
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, 'approved_teachers', key));
  if (!snap.exists()) return null;
  return { email: key, ...(snap.data() as Omit<ApprovedTeacherRecord, 'email'>) };
}

export async function listApprovedTeachers(): Promise<ApprovedTeacherRecord[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(collection(db, 'approved_teachers'));
  return snap.docs
    .map((d) => ({
      email: d.id,
      ...(d.data() as Omit<ApprovedTeacherRecord, 'email'>),
    }))
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
}

export async function upsertApprovedTeacher(
  record: Omit<ApprovedTeacherRecord, 'createdAt' | 'updatedAt'> & { createdAt?: number }
): Promise<ApprovedTeacherRecord> {
  const key = normalizeEmail(record.email);
  if (!key || !key.includes('@')) {
    throw new Error('Please enter a valid teacher email address.');
  }
  const db = getFirebaseDb();
  const now = Date.now();
  const payload: ApprovedTeacherRecord = {
    email: key,
    instituteName: record.instituteName.trim(),
    plan: record.plan,
    status: record.status,
    maxPdfs: Math.max(0, Math.round(record.maxPdfs)),
    pdfsParsed: Math.max(0, Math.round(record.pdfsParsed)),
    expiresAt: record.expiresAt,
    notes: record.notes.trim(),
    createdAt: record.createdAt || now,
    updatedAt: now,
  };
  await setDoc(doc(db, 'approved_teachers', key), payload, { merge: true });
  return payload;
}

export async function renewTeacherOneMonth(record: ApprovedTeacherRecord): Promise<void> {
  const db = getFirebaseDb();
  const baseMs = record.expiresAt && record.expiresAt > Date.now() ? record.expiresAt : Date.now();
  const nextExpiry = baseMs + 30 * 24 * 60 * 60 * 1000;
  await updateDoc(doc(db, 'approved_teachers', normalizeEmail(record.email)), {
    expiresAt: nextExpiry,
    pdfsParsed: 0,
    status: record.status === 'paused' ? 'active' : record.status,
    updatedAt: Date.now(),
  });
}

export async function setTeacherStatus(
  email: string,
  status: TeacherAccessStatus
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, 'approved_teachers', normalizeEmail(email)), {
    status,
    updatedAt: Date.now(),
  });
}

export async function deleteApprovedTeacher(email: string): Promise<void> {
  const db = getFirebaseDb();
  await deleteDoc(doc(db, 'approved_teachers', normalizeEmail(email)));
}

export function formatExpiryDate(expiresAt: number | null | undefined): string {
  if (!expiresAt) return 'No expiry';
  try {
    return new Date(expiresAt).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}
