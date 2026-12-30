import { Option, OptionId, Question, QuestionType, Segment } from './types';

export const OPTION_IDS: readonly OptionId[] = ['A', 'B', 'C', 'D'] as const;

const VALID_OPTION_ID_SET = new Set<string>(OPTION_IDS);

/**
 * Returns true ONLY if `url` is a renderable image source (`data:image/...`,
 * `https://...`, `http://...`, or a relative `/` path).
 * Explicitly rejects unhydrated `asset:...` placeholders and empty strings.
 */
export function isRenderableImageUrl(url?: string | null): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('asset:')) return false;
  return (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  );
}

/**
 * Converts a legacy `segments` array into a readable text string, wrapping
 * math segments in `$...$` so mixed prose + math stays intact.
 */
export function segmentsToText(segments: unknown): string {
  if (!Array.isArray(segments)) return '';
  return segments
    .map((s) => {
      if (typeof s === 'string') return s;
      if (!s || typeof s !== 'object') return '';
      const seg = s as Partial<Segment> & { text?: unknown };
      const content =
        typeof seg.content === 'string'
          ? seg.content
          : typeof seg.text === 'string'
          ? seg.text
          : '';
      if (!content) return '';
      return seg.type === 'math' ? `$${content}$` : content;
    })
    .join('');
}

export interface ExtractedOptionEntry {
  text: string;
  isLatex: boolean;
  imageUrl: string | null;
}

/**
 * Extracts text, LaTeX flag, and optional renderable image URL from any option shape:
 * - plain string (`"Propanal"`)
 * - object `{ text, isLatex?, segments?, imageUrl?, image? }`
 * - number/boolean primitive
 */
export function extractOptionEntry(raw: unknown): ExtractedOptionEntry {
  if (raw === null || raw === undefined) {
    return { text: '', isLatex: false, imageUrl: null };
  }
  if (typeof raw === 'string') {
    return { text: raw, isLatex: false, imageUrl: null };
  }
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return { text: String(raw), isLatex: false, imageUrl: null };
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    let text = '';
    if (typeof obj.text === 'string') {
      text = obj.text;
    } else if (typeof obj.text === 'number') {
      text = String(obj.text);
    } else if (typeof obj.label === 'string') {
      text = obj.label;
    } else if (typeof obj.value === 'string' || typeof obj.value === 'number') {
      text = String(obj.value);
    } else if (typeof obj.content === 'string') {
      text = obj.content;
    }

    if (!text.trim() && Array.isArray(obj.segments) && obj.segments.length > 0) {
      text = segmentsToText(obj.segments);
    }

    const rawImg =
      typeof obj.imageUrl === 'string'
        ? obj.imageUrl
        : typeof obj.image === 'string'
        ? obj.image
        : null;

    return {
      text,
      isLatex: Boolean(obj.isLatex),
      imageUrl: isRenderableImageUrl(rawImg) ? rawImg.trim() : null,
    };
  }
  return { text: '', isLatex: false, imageUrl: null };
}

function mapRawKeyToOptionId(key: string, fallbackIndex: number): OptionId | null {
  const upper = key.trim().toUpperCase();
  if (VALID_OPTION_ID_SET.has(upper)) return upper as OptionId;
  if (upper === '1' || upper === '0') return 'A';
  if (upper === '2') return 'B';
  if (upper === '3') return 'C';
  if (upper === '4') return 'D';
  if (fallbackIndex >= 0 && fallbackIndex < 4) return OPTION_IDS[fallbackIndex];
  return null;
}

export interface NormalizedOptionsBundle {
  optionsMap: Record<OptionId, string>;
  optionsLatexMap: Record<OptionId, boolean>;
  embeddedImages: Partial<Record<OptionId, string>>;
  hasAnyOptionText: boolean;
  hasAnyEmbeddedImage: boolean;
  hasRawOptionsContainer: boolean;
}

/**
 * Normalizes any `options` shape into canonical `{ A, B, C, D }` maps:
 * - Array of strings: `["opt1", "opt2", "opt3", "opt4"]`
 * - Array of objects: `[{ id: "A", text: "...", isLatex? }, ...]` or `[{ text, segments, imageUrl }]`
 * - Object map: `{ A: "...", B: "...", C: "...", D: "..." }`
 * - Lowercase object map: `{ a: "...", b: "...", c: "...", d: "..." }`
 * - Numeric object map: `{ "1": "...", "2": "...", "3": "...", "4": "..." }`
 */
export function normalizeOptionsAnyShape(rawOptions: unknown): NormalizedOptionsBundle {
  const optionsMap: Record<OptionId, string> = { A: '', B: '', C: '', D: '' };
  const optionsLatexMap: Record<OptionId, boolean> = { A: false, B: false, C: false, D: false };
  const embeddedImages: Partial<Record<OptionId, string>> = {};
  let hasRawOptionsContainer = false;

  if (Array.isArray(rawOptions)) {
    hasRawOptionsContainer = rawOptions.length > 0;
    rawOptions.forEach((item, idx) => {
      let optId: OptionId | null = null;
      if (item && typeof item === 'object') {
        const rawId = (item as Record<string, unknown>).id;
        if (typeof rawId === 'string' || typeof rawId === 'number') {
          optId = mapRawKeyToOptionId(String(rawId), idx);
        }
      }
      if (!optId && idx < 4) {
        optId = OPTION_IDS[idx];
      }
      if (!optId) return;

      const entry = extractOptionEntry(item);
      if (entry.text && !optionsMap[optId]) {
        optionsMap[optId] = entry.text;
        optionsLatexMap[optId] = entry.isLatex;
      } else if (!optionsMap[optId] && entry.isLatex) {
        optionsLatexMap[optId] = entry.isLatex;
      }
      if (entry.imageUrl && !embeddedImages[optId]) {
        embeddedImages[optId] = entry.imageUrl;
      }
    });
  } else if (rawOptions && typeof rawOptions === 'object') {
    const entries = Object.entries(rawOptions as Record<string, unknown>);
    hasRawOptionsContainer = entries.length > 0;
    entries.forEach(([key, val], idx) => {
      const upper = key.trim().toUpperCase();
      let optId: OptionId | null = null;
      if (VALID_OPTION_ID_SET.has(upper)) {
        optId = upper as OptionId;
      } else if (upper === '1' || upper === '2' || upper === '3' || upper === '4') {
        optId = OPTION_IDS[Number(upper) - 1];
      } else if (entries.length <= 4 && idx < 4) {
        optId = OPTION_IDS[idx];
      }
      if (!optId) return;

      const entry = extractOptionEntry(val);
      if (entry.text) {
        optionsMap[optId] = entry.text;
        optionsLatexMap[optId] = entry.isLatex;
      }
      if (entry.imageUrl) {
        embeddedImages[optId] = entry.imageUrl;
      }
    });
  }

  const hasAnyOptionText = OPTION_IDS.some((id) => optionsMap[id].trim().length > 0);
  const hasAnyEmbeddedImage = OPTION_IDS.some((id) => Boolean(embeddedImages[id]));

  return {
    optionsMap,
    optionsLatexMap,
    embeddedImages,
    hasAnyOptionText,
    hasAnyEmbeddedImage,
    hasRawOptionsContainer,
  };
}

/**
 * Normalizes `optionImages` from any object/array shape and strips any unhydrated
 * `asset:...` placeholder or invalid URL.
 */
export function normalizeOptionImagesMap(
  rawOptionImages: unknown,
  embeddedImages?: Partial<Record<OptionId, string>>
): Partial<Record<OptionId, string>> {
  const out: Partial<Record<OptionId, string>> = {};

  if (embeddedImages) {
    for (const optId of OPTION_IDS) {
      const candidate = embeddedImages[optId];
      if (isRenderableImageUrl(candidate)) {
        out[optId] = candidate.trim();
      }
    }
  }

  if (rawOptionImages && typeof rawOptionImages === 'object' && !Array.isArray(rawOptionImages)) {
    for (const [key, val] of Object.entries(rawOptionImages as Record<string, unknown>)) {
      const upper = key.trim().toUpperCase();
      const optId = VALID_OPTION_ID_SET.has(upper)
        ? (upper as OptionId)
        : upper === '1' || upper === '2' || upper === '3' || upper === '4'
        ? OPTION_IDS[Number(upper) - 1]
        : null;
      if (!optId) continue;
      if (typeof val === 'string' && isRenderableImageUrl(val)) {
        out[optId] = val.trim();
      }
    }
  } else if (Array.isArray(rawOptionImages)) {
    rawOptionImages.forEach((val, idx) => {
      if (idx >= 4) return;
      const optId = OPTION_IDS[idx];
      if (typeof val === 'string' && isRenderableImageUrl(val)) {
        out[optId] = val.trim();
      }
    });
  }

  return out;
}

export interface NormalizedQuestionForRender extends Question {
  questionType: QuestionType;
  optionsMap: Record<OptionId, string>;
  optionsLatexMap: Record<OptionId, boolean>;
  optionImages: Partial<Record<OptionId, string>>;
  imageUrl: string | null;
  hasValidMcqOptions: boolean;
}

/**
 * Pure defensive normalizer used by `QuestionArea.tsx`, `/admin/create`,
 * `ResultsScreen.tsx`, and test loaders.
 *
 * Guarantees:
 * - `optionsMap` is always `{ A: string, B: string, C: string, D: string }`.
 * - `optionImages` and `imageUrl` never contain unhydrated `asset:...` placeholders.
 * - `questionType` defaults to `"MCQ"` whenever valid options or option images exist,
 *   and is `"NUMERICAL"` only when explicitly set AND no MCQ options are present.
 */
export function normalizeQuestionForRender(
  rawInput: Question | Record<string, unknown>
): NormalizedQuestionForRender {
  const q = (rawInput || {}) as Question & Record<string, unknown>;

  const bundle = normalizeOptionsAnyShape(q.options);
  const optionImages = normalizeOptionImagesMap(q.optionImages, bundle.embeddedImages);
  const hasAnyOptionImage = OPTION_IDS.some((id) => Boolean(optionImages[id]));
  const hasValidMcqOptions = bundle.hasAnyOptionText || hasAnyOptionImage;

  const rawType =
    typeof q.questionType === 'string' ? q.questionType.trim().toUpperCase() : '';
  const questionType: QuestionType =
    rawType === 'NUMERICAL' && !hasValidMcqOptions
      ? 'NUMERICAL'
      : hasValidMcqOptions
      ? 'MCQ'
      : rawType === 'NUMERICAL' || rawType === 'INTEGER'
      ? 'NUMERICAL'
      : 'MCQ';

  const canonicalOptions: Option[] | null =
    questionType === 'NUMERICAL' && !hasValidMcqOptions
      ? null
      : OPTION_IDS.map((optId) => ({
          id: optId,
          text: bundle.optionsMap[optId],
          isLatex: bundle.optionsLatexMap[optId],
        }));

  const safeImageUrl = isRenderableImageUrl(q.imageUrl) ? q.imageUrl.trim() : null;

  const rawSegments = Array.isArray(q.segments) ? (q.segments as Segment[]) : null;
  const questionText =
    typeof q.questionText === 'string'
      ? q.questionText
      : rawSegments
      ? ''
      : q.questionText != null
      ? String(q.questionText)
      : '';

  return {
    ...q,
    id: typeof q.id === 'string' && q.id.trim() ? q.id : 'q_unknown',
    subject: typeof q.subject === 'string' && q.subject.trim() ? q.subject : 'General',
    questionNumber:
      typeof q.questionNumber === 'number' && Number.isFinite(q.questionNumber) && q.questionNumber > 0
        ? Math.round(q.questionNumber)
        : 1,
    questionText,
    segments: rawSegments && rawSegments.length > 0 ? rawSegments : null,
    questionType,
    imageUrl: safeImageUrl,
    options: canonicalOptions,
    optionsMap: bundle.optionsMap,
    optionsLatexMap: bundle.optionsLatexMap,
    optionImages,
    hasValidMcqOptions,
    correctOption: q.correctOption ?? null,
    needsAnswerKey: Boolean(q.needsAnswerKey),
    topic: typeof q.topic === 'string' && q.topic.trim() ? q.topic : 'General',
  };
}
