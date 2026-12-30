import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  Timestamp,
} from 'firebase/firestore';
import { getFirebaseDb } from './firebase';
import { stripUndefined } from './firestoreUtils';
import { isRenderableImageUrl, normalizeQuestionForRender } from './normalizeQuestion';
import { OptionId, Question, ScheduleMode, TestDocument } from './types';
import { timestampToMillis } from './serverTime';

/**
 * Firestore Spark Plan 1 MiB safety budget:
 * - Lobby metadata (`tests/{testId}`) stores everything EXCEPT `questions`.
 * - Actual question paper sits in `tests/{testId}/paper/content`.
 * - Base64 diagram/structure data URLs are packed into `tests/{testId}/assets/chunk_*`
 *   each capped at ~650 KB.
 * - Parent `tests/{testId}` is ALWAYS written FIRST before subcollection docs so
 *   Firestore Security Rules `get()` calls on the parent never hit a race condition.
 */
const ASSET_PREFIX = 'asset:';
const MAX_CHUNK_BYTES = 650 * 1024;
const SAFE_PAPER_BYTES = 900 * 1024;
const OPTION_IDS: OptionId[] = ['A', 'B', 'C', 'D'];

interface ExtractedAssets {
  leanQuestions: Question[];
  assets: Record<string, string>;
}

export function extractAssetsFromQuestions(questions: Question[]): ExtractedAssets {
  const assets: Record<string, string> = {};

  const leanQuestions: Question[] = (questions || []).map((q) => {
    const cleanQ: Question = { ...q };

    // Strip transient optionDiagramBoxes before saving to Firestore
    delete cleanQ.optionDiagramBoxes;

    // Extract stem diagram data URL if inline base64
    if (cleanQ.imageUrl && cleanQ.imageUrl.startsWith('data:')) {
      const refKey = `${ASSET_PREFIX}${cleanQ.id}_stem`;
      assets[refKey] = cleanQ.imageUrl;
      cleanQ.imageUrl = refKey;
    }

    // Extract option image data URLs (organic chemistry structures, visual options)
    if (cleanQ.optionImages) {
      const leanOptionImages: Partial<Record<OptionId, string>> = {};
      for (const optId of OPTION_IDS) {
        const val = cleanQ.optionImages[optId];
        if (!val) continue;
        if (val.startsWith('data:')) {
          const refKey = `${ASSET_PREFIX}${cleanQ.id}_opt_${optId}`;
          assets[refKey] = val;
          leanOptionImages[optId] = refKey;
        } else {
          leanOptionImages[optId] = val;
        }
      }
      if (Object.keys(leanOptionImages).length > 0) {
        cleanQ.optionImages = leanOptionImages;
      } else {
        delete cleanQ.optionImages;
      }
    }

    return cleanQ;
  });

  return { leanQuestions, assets };
}

export function rehydrateQuestionsWithAssets(
  questions: Question[],
  assetMap: Record<string, string>
): Question[] {
  const map = assetMap && typeof assetMap === 'object' ? assetMap : {};
  const missingRefs: string[] = [];

  return (questions || []).map((rawQ) => {
    const q = rawQ || ({} as Question);

    let imageUrl: string | null = q.imageUrl ?? null;
    if (typeof imageUrl === 'string' && imageUrl.startsWith(ASSET_PREFIX)) {
      const resolved = map[imageUrl];
      if (resolved && isRenderableImageUrl(resolved)) {
        imageUrl = resolved;
      } else {
        missingRefs.push(`${q.id}:stem(${imageUrl})`);
        imageUrl = null;
      }
    } else if (!isRenderableImageUrl(imageUrl)) {
      imageUrl = null;
    }

    let optionImages: Partial<Record<OptionId, string>> | undefined = undefined;
    if (q.optionImages && typeof q.optionImages === 'object') {
      const hydratedOpts: Partial<Record<OptionId, string>> = {};
      for (const optId of OPTION_IDS) {
        const val = (q.optionImages as Record<string, unknown>)[optId];
        if (typeof val !== 'string' || !val.trim()) continue;
        if (val.startsWith(ASSET_PREFIX)) {
          const resolved = map[val];
          if (resolved && isRenderableImageUrl(resolved)) {
            hydratedOpts[optId] = resolved;
          } else {
            missingRefs.push(`${q.id}:opt_${optId}(${val})`);
          }
        } else if (isRenderableImageUrl(val)) {
          hydratedOpts[optId] = val.trim();
        }
      }
      if (Object.keys(hydratedOpts).length > 0) {
        optionImages = hydratedOpts;
      }
    }

    return normalizeQuestionForRender({
      ...q,
      imageUrl,
      optionImages,
    });
  }).map((q, idx, arr) => {
    if (idx === arr.length - 1 && missingRefs.length > 0) {
      console.warn(
        `[firestoreTests] Stripped ${missingRefs.length} unhydrated asset reference(s):`,
        missingRefs.slice(0, 10)
      );
    }
    return q;
  });
}

function packAssetChunks(assets: Record<string, string>): Array<Record<string, string>> {
  const entries = Object.entries(assets);
  if (entries.length === 0) return [];

  const chunks: Array<Record<string, string>> = [];
  let current: Record<string, string> = {};
  let currentBytes = 0;

  for (const [key, dataUrl] of entries) {
    const entryBytes = key.length + dataUrl.length + 12;
    if (currentBytes > 0 && currentBytes + entryBytes > MAX_CHUNK_BYTES) {
      chunks.push(current);
      current = {};
      currentBytes = 0;
    }
    current[key] = dataUrl;
    currentBytes += entryBytes;
  }

  if (Object.keys(current).length > 0) {
    chunks.push(current);
  }

  return chunks;
}

async function writeAssetChunks(
  testId: string,
  assets: Record<string, string>
): Promise<number> {
  const db = getFirebaseDb();
  const chunks = packAssetChunks(assets);

  for (let idx = 0; idx < chunks.length; idx++) {
    await setDoc(
      doc(db, 'tests', testId, 'assets', `chunk_${idx}`),
      stripUndefined({
        index: idx,
        items: chunks[idx],
        updatedAt: Date.now(),
      })
    );
  }

  try {
    const existing = await getDocs(collection(db, 'tests', testId, 'assets'));
    const validIds = new Set(chunks.map((_, idx) => `chunk_${idx}`));
    const deletions = existing.docs
      .filter((d) => !validIds.has(d.id))
      .map((d) => deleteDoc(d.ref));
    if (deletions.length > 0) {
      await Promise.all(deletions);
    }
  } catch {
    // Non-fatal
  }

  return chunks.length;
}

function deriveSubjects(questions: Question[]): string[] {
  return Array.from(new Set((questions || []).map((q) => q.subject).filter(Boolean)));
}

function assertPaperSizeSafe(leanQuestions: Question[]): void {
  const byteSize = new TextEncoder().encode(JSON.stringify(leanQuestions)).length;
  if (byteSize > SAFE_PAPER_BYTES) {
    const offenders = leanQuestions
      .map((q, i) => ({
        label: `${q.subject} Q${q.questionNumber || i + 1}`,
        bytes: new TextEncoder().encode(JSON.stringify(q)).length,
      }))
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 3)
      .map((o) => `${o.label} (${Math.round(o.bytes / 1024)} KB)`)
      .join(', ');
    throw new Error(
      `Question paper size (${Math.round(byteSize / 1024)} KB) exceeds the safe 900 KB Firestore limit. Largest items: ${offenders}. Please shorten text or remove/re-crop large images.`
    );
  }
}

/**
 * Creates a split-storage test sequentially so Security Rules `get()` on the
 * parent `tests/{testId}` document NEVER race with subcollection writes.
 */
export async function createTestWithAssets(testData: Omit<TestDocument, 'id'>): Promise<string> {
  const db = getFirebaseDb();
  const { leanQuestions, assets } = extractAssetsFromQuestions(testData.questions);
  assertPaperSizeSafe(leanQuestions);

  const chunkCount = packAssetChunks(assets).length;
  const subjects = deriveSubjects(testData.questions);
  const questionCount = testData.questions.length;

  const { questions: _omitted, ...lobbyMeta } = testData;
  void _omitted;

  const payload = stripUndefined({
    ...lobbyMeta,
    questionCount,
    subjects,
    scheduleMode: testData.scheduleMode || 'flexible',
    scheduledStart: testData.scheduledStart ?? null,
    scheduledEnd: testData.scheduledEnd ?? null,
    assetChunkCount: chunkCount,
  });

  // 1. Write parent document FIRST and await resolution
  const docRef = await addDoc(collection(db, 'tests'), payload);

  // 2. Write subcollection question paper AFTER parent exists
  const paperPayload = stripUndefined({
    questions: leanQuestions,
    updatedAt: Date.now(),
  });
  await setDoc(doc(db, 'tests', docRef.id, 'paper', 'content'), paperPayload);

  // 3. Write chunked diagram/structure assets (sequential after parent exists)
  if (chunkCount > 0) {
    await writeAssetChunks(docRef.id, assets);
  }

  // 4. Write lightweight joinCodes/{CODE} lookup doc (zero composite index needed on /join)
  if (testData.joinCode && testData.joinCode.length === 6) {
    await setDoc(
      doc(db, 'joinCodes', testData.joinCode.toUpperCase()),
      stripUndefined({
        testId: docRef.id,
        status: testData.status,
        updatedAt: Date.now(),
      })
    ).catch((err) => {
      console.warn('Could not write joinCodes lookup doc:', err);
    });
  }

  return docRef.id;
}

/**
 * Updates a test document sequentially (parent first, then subcollections).
 */
export async function updateTestWithAssets(
  testId: string,
  patch: Partial<Omit<TestDocument, 'id' | 'teacherUid'>>
): Promise<void> {
  const db = getFirebaseDb();

  if (patch.questions) {
    const { leanQuestions, assets } = extractAssetsFromQuestions(patch.questions);
    assertPaperSizeSafe(leanQuestions);
    const chunkCount = packAssetChunks(assets).length;

    const { questions: _omitted, ...restPatch } = patch;
    void _omitted;

    // 1. Parent metadata FIRST
    await updateDoc(
      doc(db, 'tests', testId),
      stripUndefined({
        ...restPatch,
        questionCount: patch.questions.length,
        subjects: deriveSubjects(patch.questions),
        assetChunkCount: chunkCount,
        updatedAt: Date.now(),
      })
    );

    // 2. Subcollection paper doc
    await setDoc(
      doc(db, 'tests', testId, 'paper', 'content'),
      stripUndefined({
        questions: leanQuestions,
        updatedAt: Date.now(),
      })
    );

    // 3. Chunked assets
    await writeAssetChunks(testId, assets);
    return;
  }

  await updateDoc(
    doc(db, 'tests', testId),
    stripUndefined({
      ...patch,
      updatedAt: Date.now(),
    })
  );
}

/**
 * Reads ONLY the lightweight lobby doc `tests/{testId}` (safe before `scheduledStart`).
 */
export async function loadTestLobby(testId: string): Promise<TestDocument | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, 'tests', testId));
  if (!snap.exists()) return null;

  const data = snap.data() as Partial<Omit<TestDocument, 'id'>>;
  const embeddedQuestions = Array.isArray(data.questions) ? data.questions : [];
  const questionCount =
    typeof data.questionCount === 'number' ? data.questionCount : embeddedQuestions.length;
  const subjects =
    Array.isArray(data.subjects) && data.subjects.length > 0
      ? data.subjects
      : deriveSubjects(embeddedQuestions);

  return {
    ...(data as Omit<TestDocument, 'id'>),
    id: snap.id,
    scheduleMode: data.scheduleMode === 'scheduled' ? 'scheduled' : 'flexible',
    scheduledStart: data.scheduledStart ?? null,
    scheduledEnd: data.scheduledEnd ?? null,
    questions: embeddedQuestions,
    questionCount,
    subjects,
  };
}

/**
 * Reads `tests/{testId}/paper/content` + `assets/chunk_*` in parallel and rehydrates
 * all image references. Falls back to legacy `tests/{testId}.questions` if `paper/content`
 * does not exist yet.
 */
export async function loadTestQuestions(testId: string): Promise<Question[]> {
  const db = getFirebaseDb();
  const [paperSnap, assetsResult] = await Promise.all([
    getDoc(doc(db, 'tests', testId, 'paper', 'content')),
    getDocs(collection(db, 'tests', testId, 'assets'))
      .then((snap) => ({ snap, error: null as unknown }))
      .catch((error: unknown) => ({ snap: null, error })),
  ]);

  if (assetsResult.error) {
    const err = assetsResult.error as { code?: string; message?: string };
    console.error(
      `[firestoreTests] Failed to load assets subcollection for test "${testId}"` +
        (err?.code === 'permission-denied'
          ? ' — Firestore Rules denied read access to tests/{testId}/assets.'
          : '.'),
      assetsResult.error
    );
  }

  let rawQuestions: Question[] = [];

  if (paperSnap.exists()) {
    const paperData = paperSnap.data() as { questions?: Question[] };
    rawQuestions = Array.isArray(paperData?.questions) ? paperData.questions : [];
  } else {
    const lobbySnap = await getDoc(doc(db, 'tests', testId));
    if (lobbySnap.exists()) {
      const lobbyData = lobbySnap.data() as { questions?: Question[] };
      rawQuestions = Array.isArray(lobbyData?.questions) ? lobbyData.questions : [];
    }
  }

  const assetMap: Record<string, string> = {};
  if (assetsResult.snap && !assetsResult.snap.empty) {
    assetsResult.snap.docs.forEach((d) => {
      const chunkData = d.data() as { items?: Record<string, string> };
      if (chunkData?.items && typeof chunkData.items === 'object') {
        Object.assign(assetMap, chunkData.items);
      }
    });
  }

  return rehydrateQuestionsWithAssets(rawQuestions, assetMap);
}

/**
 * Full test loader (lobby + paper + rehydrated assets) for teacher analytics / results.
 */
export async function getTestWithAssets(testId: string): Promise<TestDocument | null> {
  const lobby = await loadTestLobby(testId);
  if (!lobby) return null;

  const questions = await loadTestQuestions(testId);
  return {
    ...lobby,
    questions,
    questionCount: questions.length,
    subjects: deriveSubjects(questions),
  };
}

/**
 * Extends a scheduled test's `scheduledEnd` forward by `addMinutes`.
 */
export async function extendTestWindow(
  testId: string,
  addMinutes: number
): Promise<{ scheduledEnd: Timestamp; durationMinutes: number }> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, 'tests', testId));
  if (!snap.exists()) throw new Error('Test not found.');

  const data = snap.data() as Partial<TestDocument>;
  const startMs = timestampToMillis(data.scheduledStart);
  const currentEndMs = timestampToMillis(data.scheduledEnd) ?? Date.now();
  const baseMs = Math.max(Date.now(), currentEndMs);
  const newEndMs = baseMs + addMinutes * 60 * 1000;
  const newEndTs = Timestamp.fromMillis(newEndMs);

  const nextDuration =
    startMs && newEndMs > startMs
      ? Math.max(5, Math.round((newEndMs - startMs) / 60000))
      : Math.max(5, (data.durationMinutes || 60) + addMinutes);

  await updateDoc(
    doc(db, 'tests', testId),
    stripUndefined({
      scheduledEnd: newEndTs,
      durationMinutes: nextDuration,
      updatedAt: Date.now(),
    })
  );

  return { scheduledEnd: newEndTs, durationMinutes: nextDuration };
}

/**
 * Updates a test's scheduling mode and start/end window.
 */
export async function updateTestSchedule(
  testId: string,
  input: {
    scheduleMode: ScheduleMode;
    scheduledStart: Timestamp | null;
    scheduledEnd: Timestamp | null;
    durationMinutes: number;
  }
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(
    doc(db, 'tests', testId),
    stripUndefined({
      scheduleMode: input.scheduleMode,
      scheduledStart: input.scheduleMode === 'scheduled' ? input.scheduledStart : null,
      scheduledEnd: input.scheduleMode === 'scheduled' ? input.scheduledEnd : null,
      durationMinutes: Math.max(5, Math.round(input.durationMinutes)),
      updatedAt: Date.now(),
    })
  );
}
