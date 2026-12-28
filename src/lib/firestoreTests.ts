import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';
import { getFirebaseDb } from './firebase';
import { OptionId, Question, TestDocument } from './types';

/**
 * Firestore Spark Plan 1 MiB safety budget:
 * Pack base64 diagram/structure data URLs into chunk documents under
 * `tests/{testId}/assets/chunk_0`, `chunk_1`, ... each capped at ~650 KB.
 * `tests/{testId}` holds lightweight `asset:...` references instead of raw base64.
 */
const ASSET_PREFIX = 'asset:';
const MAX_CHUNK_BYTES = 650 * 1024;
const OPTION_IDS: OptionId[] = ['A', 'B', 'C', 'D'];

interface ExtractedAssets {
  leanQuestions: Question[];
  assets: Record<string, string>; // key: "asset:q1_stem" -> "data:image/webp;base64,..."
}

export function extractAssetsFromQuestions(questions: Question[]): ExtractedAssets {
  const assets: Record<string, string> = {};

  const leanQuestions: Question[] = questions.map((q) => {
    const cleanQ: Question = { ...q };

    // Strip transient optionDiagramBoxes before saving to Firestore
    delete cleanQ.optionDiagramBoxes;

    // Extract stem diagram data URL if it's inline base64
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
  if (!assetMap || Object.keys(assetMap).length === 0) return questions;

  return questions.map((q) => {
    let imageUrl = q.imageUrl;
    if (imageUrl && imageUrl.startsWith(ASSET_PREFIX) && assetMap[imageUrl]) {
      imageUrl = assetMap[imageUrl];
    }

    let optionImages = q.optionImages;
    if (optionImages) {
      const hydratedOpts: Partial<Record<OptionId, string>> = {};
      for (const optId of OPTION_IDS) {
        const val = optionImages[optId];
        if (!val) continue;
        hydratedOpts[optId] = val.startsWith(ASSET_PREFIX) ? assetMap[val] || val : val;
      }
      optionImages = Object.keys(hydratedOpts).length > 0 ? hydratedOpts : undefined;
    }

    return {
      ...q,
      imageUrl,
      optionImages,
    };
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

  // Write new chunks in parallel
  await Promise.all(
    chunks.map((items, idx) =>
      setDoc(doc(db, 'tests', testId, 'assets', `chunk_${idx}`), {
        index: idx,
        items,
        updatedAt: Date.now(),
      })
    )
  );

  // Clean up any stale chunks from previous larger versions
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

/**
 * Creates a test document with automatic base64 image chunking so tests with
 * 25–40+ organic chemistry structures stay safely under Firestore's 1 MiB limit.
 */
export async function createTestWithAssets(testData: Omit<TestDocument, 'id'>): Promise<string> {
  const db = getFirebaseDb();
  const { leanQuestions, assets } = extractAssetsFromQuestions(testData.questions);

  const chunkCount = packAssetChunks(assets).length;
  const payload: Omit<TestDocument, 'id'> & { assetChunkCount?: number } = {
    ...testData,
    questions: leanQuestions,
    assetChunkCount: chunkCount,
  };

  // Remove any undefined top-level fields before Firestore write
  const docRef = await addDoc(collection(db, 'tests'), payload);

  if (chunkCount > 0) {
    await writeAssetChunks(docRef.id, assets);
  }

  return docRef.id;
}

/**
 * Updates a test document and re-chunks its assets subcollection cleanly.
 */
export async function updateTestWithAssets(
  testId: string,
  patch: Partial<Omit<TestDocument, 'id' | 'teacherUid'>>
): Promise<void> {
  const db = getFirebaseDb();

  if (patch.questions) {
    const { leanQuestions, assets } = extractAssetsFromQuestions(patch.questions);
    const chunkCount = await writeAssetChunks(testId, assets);
    await updateDoc(doc(db, 'tests', testId), {
      ...patch,
      questions: leanQuestions,
      assetChunkCount: chunkCount,
      updatedAt: Date.now(),
    });
    return;
  }

  await updateDoc(doc(db, 'tests', testId), {
    ...patch,
    updatedAt: Date.now(),
  });
}

/**
 * Loads `tests/{testId}` and its `assets` subcollection in parallel (~2–4 reads total!)
 * and rehydrates all `asset:...` references back to data URLs in memory.
 */
export async function getTestWithAssets(testId: string): Promise<TestDocument | null> {
  const db = getFirebaseDb();
  const [testSnap, assetsSnap] = await Promise.all([
    getDoc(doc(db, 'tests', testId)),
    getDocs(collection(db, 'tests', testId, 'assets')).catch(() => null),
  ]);

  if (!testSnap.exists()) return null;

  const data = testSnap.data() as Omit<TestDocument, 'id'>;
  const assetMap: Record<string, string> = {};

  if (assetsSnap && !assetsSnap.empty) {
    assetsSnap.docs.forEach((d) => {
      const chunkData = d.data() as { items?: Record<string, string> };
      if (chunkData?.items && typeof chunkData.items === 'object') {
        Object.assign(assetMap, chunkData.items);
      }
    });
  }

  return {
    id: testSnap.id,
    ...data,
    questions: rehydrateQuestionsWithAssets(data.questions || [], assetMap),
  };
}
