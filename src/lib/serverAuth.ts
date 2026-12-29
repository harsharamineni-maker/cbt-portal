import { createRemoteJWKSet, jwtVerify } from 'jose';

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const firebaseJWKS = createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));

export type VerifiedTeacherResult =
  | {
      authorized: true;
      isSuperAdmin: true;
      uid: string;
      email: string;
      idToken: string;
    }
  | {
      authorized: true;
      isSuperAdmin: false;
      uid: string;
      email: string;
      plan: string;
      maxPdfs: number;
      pdfsParsed: number;
      expiresAt: number | null;
      idToken: string;
    }
  | {
      authorized: false;
      status: 401 | 403 | 500;
      error: string;
    };

type FirestoreValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
};

interface FirestoreRestDoc {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

function readString(fields: Record<string, FirestoreValue> | undefined, key: string): string {
  const v = fields?.[key];
  if (!v) return '';
  if (typeof v.stringValue === 'string') return v.stringValue;
  return '';
}

function readNumber(fields: Record<string, FirestoreValue> | undefined, key: string, fallback = 0): number {
  const v = fields?.[key];
  if (!v) return fallback;
  if (v.integerValue !== undefined) {
    const n = parseInt(v.integerValue, 10);
    return Number.isFinite(n) ? n : fallback;
  }
  if (typeof v.doubleValue === 'number' && Number.isFinite(v.doubleValue)) {
    return v.doubleValue;
  }
  return fallback;
}

function readTimestampMs(fields: Record<string, FirestoreValue> | undefined, key: string): number | null {
  const v = fields?.[key];
  if (!v || v.nullValue !== undefined) return null;
  if (v.integerValue !== undefined) {
    const n = parseInt(v.integerValue, 10);
    return Number.isFinite(n) ? n : null;
  }
  if (typeof v.doubleValue === 'number' && Number.isFinite(v.doubleValue)) {
    return v.doubleValue;
  }
  if (typeof v.timestampValue === 'string') {
    const ms = Date.parse(v.timestampValue);
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof v.stringValue === 'string' && v.stringValue.trim()) {
    const ms = Date.parse(v.stringValue);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function getFirebaseProjectId(): string {
  return (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '').trim();
}

export function getSuperAdminEmail(): string {
  return (
    process.env.SUPER_ADMIN_EMAIL ||
    process.env.NEXT_PUBLIC_SUPER_ADMIN_EMAIL ||
    ''
  )
    .trim()
    .toLowerCase();
}

function firestoreDocUrl(projectId: string, path: string): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${path}`;
}

/**
 * Verifies a Firebase Auth ID Token via `jose` (Web Crypto / Edge-compatible,
 * zero `firebase-admin`) and checks the teacher's `approved_teachers/{email}`
 * whitelist document via the Cloud Firestore REST API.
 */
export async function verifyApprovedTeacher(request: Request): Promise<VerifiedTeacherResult> {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    return {
      authorized: false,
      status: 500,
      error: 'NEXT_PUBLIC_FIREBASE_PROJECT_ID is not configured on the server.',
    };
  }

  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      authorized: false,
      status: 401,
      error: 'Authentication required. Please sign in to your Teacher Portal.',
    };
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    return {
      authorized: false,
      status: 401,
      error: 'Missing Firebase ID token.',
    };
  }

  let uid = '';
  let email = '';
  try {
    const { payload } = await jwtVerify(idToken, firebaseJWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
    });
    uid = typeof payload.sub === 'string' ? payload.sub : '';
    email = String(payload.email || '').trim().toLowerCase();
    if (!uid || !email) {
      return {
        authorized: false,
        status: 401,
        error: 'Invalid Firebase ID token payload (missing uid or email).',
      };
    }
  } catch (err) {
    console.warn('Firebase JWT verification failed:', err instanceof Error ? err.message : err);
    return {
      authorized: false,
      status: 401,
      error: 'Your session expired or is invalid. Please sign in again.',
    };
  }

  // Super Admin has unlimited access
  const superAdminEmail = getSuperAdminEmail();
  if (superAdminEmail && email === superAdminEmail) {
    return {
      authorized: true,
      isSuperAdmin: true,
      uid,
      email,
      idToken,
    };
  }

  // Fetch approved_teachers/{email} via Cloud Firestore REST API
  try {
    const docRes = await fetch(
      firestoreDocUrl(projectId, `approved_teachers/${encodeURIComponent(email)}`),
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        cache: 'no-store',
      }
    );

    if (docRes.status === 404 || docRes.status === 403) {
      return {
        authorized: false,
        status: 403,
        error: 'Account not activated yet. Contact admin on WhatsApp.',
      };
    }

    if (!docRes.ok) {
      const errText = await docRes.text().catch(() => '');
      console.error('Firestore REST lookup failed:', docRes.status, errText);
      return {
        authorized: false,
        status: 403,
        error: 'Unable to verify teacher activation status. Please try again.',
      };
    }

    const doc = (await docRes.json()) as FirestoreRestDoc;
    const fields = doc.fields;

    const status = readString(fields, 'status').toLowerCase();
    const plan = readString(fields, 'plan') || 'trial';
    const maxPdfs = readNumber(fields, 'maxPdfs', 0);
    const pdfsParsed = readNumber(fields, 'pdfsParsed', 0);
    const expiresAt = readTimestampMs(fields, 'expiresAt');

    if (status !== 'active' && status !== 'trial') {
      return {
        authorized: false,
        status: 403,
        error: 'Your subscription is paused.',
      };
    }

    if (expiresAt !== null && expiresAt < Date.now()) {
      return {
        authorized: false,
        status: 403,
        error: 'Your plan has expired. Renew via UPI to continue.',
      };
    }

    if (pdfsParsed >= maxPdfs) {
      return {
        authorized: false,
        status: 403,
        error: 'Monthly PDF limit reached for your plan.',
      };
    }

    return {
      authorized: true,
      isSuperAdmin: false,
      uid,
      email,
      plan,
      maxPdfs,
      pdfsParsed,
      expiresAt,
      idToken,
    };
  } catch (err) {
    console.error('approved_teachers REST fetch error:', err);
    return {
      authorized: false,
      status: 403,
      error: 'Could not verify teacher license status.',
    };
  }
}

/**
 * Increments `pdfsParsed` by 1 on `approved_teachers/{email}` via Firestore REST PATCH.
 */
export async function incrementTeacherPdfCount(
  email: string,
  newCount: number,
  idToken: string
): Promise<boolean> {
  const projectId = getFirebaseProjectId();
  if (!projectId) return false;

  try {
    const patchUrl =
      `${firestoreDocUrl(projectId, `approved_teachers/${encodeURIComponent(email.toLowerCase())}`)}` +
      `?updateMask.fieldPaths=pdfsParsed`;

    const res = await fetch(patchUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          pdfsParsed: { integerValue: String(Math.max(0, Math.round(newCount))) },
        },
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      console.error('Failed to increment pdfsParsed:', res.status, txt);
      return false;
    }
    return true;
  } catch (err) {
    console.error('incrementTeacherPdfCount error:', err);
    return false;
  }
}

/**
 * Verifies that a `testId` exists as a published test and `submissionId` exists
 * in Firestore via REST API (used by `/api/analyze-result` to prevent ungrounded abuse).
 */
export async function verifyPublishedTestAndSubmission(
  testId: string,
  submissionId: string
): Promise<{ ok: boolean; error?: string }> {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    return { ok: false, error: 'Server Firebase project ID is not configured.' };
  }

  const safeTestId = testId.trim();
  const safeSubId = submissionId.trim();
  if (
    !safeTestId ||
    !safeSubId ||
    safeTestId.includes('/') ||
    safeSubId.includes('/')
  ) {
    return { ok: false, error: 'Invalid testId or submissionId.' };
  }

  try {
    const [testRes, subRes] = await Promise.all([
      fetch(firestoreDocUrl(projectId, `tests/${encodeURIComponent(safeTestId)}`), {
        method: 'GET',
        cache: 'no-store',
      }),
      fetch(
        firestoreDocUrl(
          projectId,
          `tests/${encodeURIComponent(safeTestId)}/submissions/${encodeURIComponent(safeSubId)}`
        ),
        {
          method: 'GET',
          cache: 'no-store',
        }
      ),
    ]);

    if (!testRes.ok) {
      return { ok: false, error: 'Test not found or not published.' };
    }
    const testDoc = (await testRes.json()) as FirestoreRestDoc;
    const status = readString(testDoc.fields, 'status');
    if (status !== 'published') {
      return { ok: false, error: 'AI diagnosis is only available for published tests.' };
    }

    if (!subRes.ok) {
      return { ok: false, error: 'Submission record not found.' };
    }

    return { ok: true };
  } catch (err) {
    console.error('verifyPublishedTestAndSubmission error:', err);
    return { ok: false, error: 'Unable to validate test submission.' };
  }
}
