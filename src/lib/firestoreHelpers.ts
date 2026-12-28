import {
  collection,
  doc,
  getDoc,
  getDocs,
  getCountFromServer,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
} from 'firebase/firestore';
import { getFirebaseDb } from './firebase';
import {
  AISummary,
  InstituteProfile,
  SubmissionDocument,
  TestDocument,
  TestStatus,
} from './types';

// Unambiguous uppercase chars (excludes 0, O, 1, I, L)
const JOIN_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateJoinCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += JOIN_CODE_CHARS[Math.floor(Math.random() * JOIN_CODE_CHARS.length)];
  }
  return code;
}

export async function generateUniqueJoinCode(): Promise<string> {
  const db = getFirebaseDb();
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = generateJoinCode();
    const q = query(
      collection(db, 'tests'),
      where('joinCode', '==', candidate),
      where('status', '==', 'published'),
      limit(1)
    );
    const snap = await getDocs(q);
    if (snap.empty) return candidate;
  }
  return generateJoinCode();
}

// ── Institute Branding ───────────────────────────────────────────────────────

export async function getInstitute(teacherUid: string): Promise<InstituteProfile | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, 'institutes', teacherUid));
  if (!snap.exists()) return null;
  return snap.data() as InstituteProfile;
}

export async function saveInstitute(
  teacherUid: string,
  profile: Omit<InstituteProfile, 'createdAt'> & { createdAt?: number }
): Promise<InstituteProfile> {
  const db = getFirebaseDb();
  const payload: InstituteProfile = {
    name: profile.name.trim(),
    tagline: profile.tagline.trim(),
    logoDataUrl: profile.logoDataUrl || null,
    primaryColor: profile.primaryColor || '#4f46e5',
    contactWhatsApp: profile.contactWhatsApp.trim(),
    createdAt: profile.createdAt || Date.now(),
  };
  await setDoc(doc(db, 'institutes', teacherUid), payload, { merge: true });
  return payload;
}

import {
  createTestWithAssets,
  updateTestWithAssets,
  getTestWithAssets,
} from './firestoreTests';

// ── Tests (delegates to chunked asset storage for 1 MiB Spark Plan safety) ──

export async function createTest(testData: Omit<TestDocument, 'id'>): Promise<string> {
  return createTestWithAssets(testData);
}

export async function updateTest(
  testId: string,
  patch: Partial<Omit<TestDocument, 'id' | 'teacherUid'>>
): Promise<void> {
  await updateTestWithAssets(testId, patch);
}

export async function updateTestStatus(testId: string, status: TestStatus): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, 'tests', testId), {
    status,
    updatedAt: Date.now(),
  });
}

export async function deleteTest(testId: string): Promise<void> {
  const db = getFirebaseDb();
  await deleteDoc(doc(db, 'tests', testId));
}

export async function getTeacherTests(teacherUid: string): Promise<TestDocument[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, 'tests'),
    where('teacherUid', '==', teacherUid),
    orderBy('createdAt', 'desc')
  );
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TestDocument, 'id'>) }));
  } catch {
    const fallbackQ = query(collection(db, 'tests'), where('teacherUid', '==', teacherUid));
    const snap = await getDocs(fallbackQ);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<TestDocument, 'id'>) }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }
}

export async function getTestById(testId: string): Promise<TestDocument | null> {
  return getTestWithAssets(testId);
}

export async function getTestByJoinCode(rawCode: string): Promise<TestDocument | null> {
  const db = getFirebaseDb();
  const code = rawCode.trim().toUpperCase();
  if (code.length !== 6) return null;
  const q = query(
    collection(db, 'tests'),
    where('joinCode', '==', code),
    where('status', '==', 'published'),
    limit(1)
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...(d.data() as Omit<TestDocument, 'id'>) };
}

// ── Submissions ──────────────────────────────────────────────────────────────

export async function countTestSubmissions(testId: string): Promise<number> {
  const db = getFirebaseDb();
  try {
    const snap = await getCountFromServer(collection(db, 'tests', testId, 'submissions'));
    return snap.data().count;
  } catch {
    return 0;
  }
}

export async function createSubmission(
  testId: string,
  submission: Omit<SubmissionDocument, 'id'>
): Promise<string> {
  const db = getFirebaseDb();
  const docRef = await addDoc(collection(db, 'tests', testId, 'submissions'), submission);
  return docRef.id;
}

export async function getSubmissionById(
  testId: string,
  submissionId: string
): Promise<SubmissionDocument | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, 'tests', testId, 'submissions', submissionId));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as Omit<SubmissionDocument, 'id'>) };
}

export async function getTestSubmissions(testId: string): Promise<SubmissionDocument[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(collection(db, 'tests', testId, 'submissions'));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SubmissionDocument, 'id'>) }));
}

export async function saveSubmissionAiSummary(
  testId: string,
  submissionId: string,
  aiSummary: AISummary
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, 'tests', testId, 'submissions', submissionId), { aiSummary });
}
