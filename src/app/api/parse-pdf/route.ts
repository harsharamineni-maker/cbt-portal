import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { safeParseJson } from '@/lib/jsonSanitizer';
import { parseBulkAnswerKey, applyAnswerKeyToQuestions } from '@/lib/answerKeyParser';
import { DiagramBox, OptionId, Question, QuestionType, Segment, Subject } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

const ALLOWED_SUBJECTS = new Set<string>([
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Botany',
  'Zoology',
  'General',
]);

const VALID_OPTIONS = new Set<OptionId>(['A', 'B', 'C', 'D']);

const SYSTEM_PROMPT = `You are an expert at digitizing Indian competitive exam question papers (JEE Main, AP EAPCET, NEET UG, and custom coaching mock tests).

Extract ALL questions visible in the provided page images (or PDF) and return a strict JSON array.

CRITICAL RULES:
1. SPACING: Preserve ALL spaces between words exactly as printed. Never merge words together.
2. QUESTION TYPE DETECTION:
   - "MCQ": Has 4 explicit options (A/B/C/D or 1/2/3/4).
   - "NUMERICAL": Section B / Numerical Value / Integer-Type / any question with NO printed options.
   - For "NUMERICAL": set "options": null, "correctOption": null, "correctAnswer": numeric string ONLY if printed in an answer key on these pages (else null, "needsAnswerKey": true). NEVER invent fake A/B/C/D options!
   - For "MCQ": provide exactly 4 options (A, B, C, D), "correctAnswer": null, "correctOption" ONLY if printed in an answer key (else null, "needsAnswerKey": true). NEVER guess "A"!
3. BOUNDING BOXES FOR DIAGRAMS & CHEMICAL STRUCTURES (EXTREMELY IMPORTANT):
   - Every coordinate uses Gemini's normalized 0–1000 scale: [ymin, xmin, ymax, xmax].
   - "page" is the EXACT 1-based page number matching the label provided before each page image (e.g., "Page 1" -> page: 1, "Page 2" -> page: 2).
   - QUESTION STEM DIAGRAM ("diagramBox"):
     * Whenever a question contains a chemical structure, organic compound, reaction scheme, reaction arrow with reagents, graph, circuit, ray diagram, free-body diagram, or table image, return:
       "diagramBox": { "page": 1, "box_2d": [ymin, xmin, ymax, xmax] }
     * Tightly enclose the ENTIRE figure including labels, reagents over/under arrows, lone pairs, charges, and substituents (-CH3, -OH, -Br, etc.).
     * NEVER merge the question number, prose paragraphs, or neighboring options into "diagramBox".
     * If there is no figure in the question stem, set "diagramBox": null.
   - OPTION DIAGRAMS / ORGANIC COMPOUND OPTIONS ("optionDiagramBoxes"):
     * Whenever Options A, B, C, or D are drawn as organic compounds, benzene rings, stereochemistry/wedge-dash structures, molecular diagrams, graphs, circuits, or figures (very common in JEE/NEET Organic Chemistry!), return:
       "optionDiagramBoxes": {
         "A": { "page": 1, "box_2d": [ymin, xmin, ymax, xmax] },
         "B": { "page": 1, "box_2d": [ymin, xmin, ymax, xmax] },
         "C": { "page": 1, "box_2d": [ymin, xmin, ymax, xmax] },
         "D": { "page": 1, "box_2d": [ymin, xmin, ymax, xmax] }
       }
     * Do NOT try to approximate benzene rings or chemical structures in plain text or ASCII! Keep that option's "text" as "" (or only minimal accompanying reagent/label text).
     * Never include the option letter "(A)" or neighboring option figures inside a box when avoidable.
     * If all options are normal text/LaTeX formulas, set "optionDiagramBoxes": null.
4. SECTION: Capture section header if printed ("Section A", "Section B").
5. SUBJECT: Exactly one of "Mathematics", "Physics", "Chemistry", "Biology", "Botany", "Zoology", or "General".
6. TOPIC: Concise chapter/topic name (e.g., "Organic Chemistry", "Electrostatics", "Definite Integration").
7. LATEX:
   - Pure math only → "isLatex": true, valid KaTeX LaTeX in "questionText" / option "text".
   - Mixed prose + inline math → "segments": [{ "type": "text", "content": "..." }, { "type": "math", "content": "..." }] with spaces inside text segments.
   - Double-escape every LaTeX backslash inside JSON strings (e.g., "\\\\frac{1}{2}", "\\\\theta").
8. OUTPUT: Return ONLY a valid JSON array. No markdown fences, no commentary.

Schema example with Organic Chemistry stem + visual option structures:
[
  {
    "id": "q1",
    "subject": "Chemistry",
    "section": "Section A",
    "questionType": "MCQ",
    "topic": "Aldehydes & Ketones",
    "questionNumber": 1,
    "questionText": "Identify the major product (P) formed in the following reaction:",
    "isLatex": false,
    "hasImage": true,
    "imageDescription": "Reaction scheme showing substituted benzaldehyde reacting with reagent over arrow to form P.",
    "diagramBox": { "page": 2, "box_2d": [180, 120, 290, 680] },
    "segments": null,
    "options": [
      { "id": "A", "text": "", "isLatex": false },
      { "id": "B", "text": "", "isLatex": false },
      { "id": "C", "text": "", "isLatex": false },
      { "id": "D", "text": "", "isLatex": false }
    ],
    "optionDiagramBoxes": {
      "A": { "page": 2, "box_2d": [305, 110, 405, 295] },
      "B": { "page": 2, "box_2d": [305, 320, 405, 505] },
      "C": { "page": 2, "box_2d": [420, 110, 520, 295] },
      "D": { "page": 2, "box_2d": [420, 320, 520, 505] }
    },
    "correctOption": null,
    "correctAnswer": null,
    "needsAnswerKey": true
  }
]`;

const ANSWER_KEY_PROMPT = `You are reading an answer key PDF or image for an Indian competitive exam (JEE Main / NEET / EAMCET).
Extract every question number and its correct answer:
- For MCQ questions: uppercase option letter "A", "B", "C", or "D" (convert numeric 1->A, 2->B, 3->C, 4->D when MCQ).
- For Numerical / Integer questions: the exact numeric string (e.g., "15", "2.5", "-4").
Return ONLY a JSON object mapping string question numbers to string answers, e.g.:
{ "1": "A", "2": "C", "21": "15", "22": "2.5", "23": "-4" }`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableStatus(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('503') ||
    lower.includes('resource_exhausted') ||
    lower.includes('overloaded') ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('rate limit')
  );
}

function isModelNotFound(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('404') ||
    lower.includes('not found') ||
    lower.includes('no longer available') ||
    lower.includes('not supported')
  );
}

function isQuotaZeroError(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes('limit: 0') || lower.includes('quota exceeded for metric');
}

async function getCandidateFlashModels(apiKey: string): Promise<string[]> {
  const preferred = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
  const discovered: string[] = [];

  try {
    const listRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`
    );
    if (listRes.ok) {
      const listData = await listRes.json();
      const rawModels: Array<{ name?: string; supportedGenerationMethods?: string[] }> =
        listData.models || [];
      const flash = rawModels
        .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map((m) => (m.name || '').replace(/^models\//, ''))
        .filter(
          (name) =>
            name.includes('flash') &&
            !name.includes('pro') &&
            !name.includes('ultra') &&
            !name.includes('image') &&
            !name.includes('audio') &&
            !name.includes('tts') &&
            !name.includes('embedding') &&
            !name.includes('live')
        )
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      discovered.push(...flash);
    }
  } catch {
    // Non-fatal
  }

  const ordered: string[] = [];
  for (const name of [...preferred, ...discovered]) {
    if (name && !ordered.includes(name)) ordered.push(name);
  }
  return ordered;
}

type ContentPart = { inlineData: { mimeType: string; data: string } } | { text: string };

async function generateWithFallback(
  ai: GoogleGenAI,
  models: string[],
  contents: ContentPart[],
  expectJson: boolean
): Promise<{ text: string; modelUsed: string }> {
  let lastError: Error | null = null;

  for (const modelName of models) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents,
          config: expectJson
            ? {
                responseMimeType: 'application/json',
                temperature: 0.1,
              }
            : { temperature: 0.1 },
        });
        const text = (response.text || '').trim();
        if (!text) throw new Error(`Empty response returned by ${modelName}`);
        return { text, modelUsed: modelName };
      } catch (err: unknown) {
        const errorObj = err instanceof Error ? err : new Error(String(err));
        lastError = errorObj;
        const msg = errorObj.message || '';

        if (isModelNotFound(msg) || isQuotaZeroError(msg)) break;
        if (isRetryableStatus(msg)) {
          if (attempt < 3) {
            await sleep(Math.min(12000, 1500 * Math.pow(2, attempt - 1)));
            continue;
          }
          break;
        }
        throw errorObj;
      }
    }
  }

  const lastMsg = lastError?.message || 'Unknown error';
  const hint = isRetryableStatus(lastMsg)
    ? 'All Gemini Flash models are temporarily busy or rate-limited. Please wait 30–60 seconds and try again.'
    : `AI service error: ${lastMsg}`;
  throw new Error(hint);
}

function normalizeDiagramBox(raw: unknown, fallbackPage?: number): DiagramBox | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const box = obj.box_2d;
  if (!Array.isArray(box) || box.length !== 4) return null;

  const nums = box.map((v) => Number(v));
  if (!nums.every((n) => Number.isFinite(n))) return null;

  const ymin = Math.max(0, Math.min(1000, nums[0]));
  const xmin = Math.max(0, Math.min(1000, nums[1]));
  const ymax = Math.max(0, Math.min(1000, nums[2]));
  const xmax = Math.max(0, Math.min(1000, nums[3]));

  if (ymax - ymin < 8 || xmax - xmin < 8) return null;

  const pageNum =
    typeof obj.page === 'number' && Number.isFinite(obj.page) && obj.page >= 1
      ? Math.round(obj.page)
      : fallbackPage && fallbackPage >= 1
      ? fallbackPage
      : 1;

  return {
    page: pageNum,
    box_2d: [ymin, xmin, ymax, xmax],
  };
}

function normalizeOptionBoxes(
  raw: unknown,
  fallbackPage?: number
): Partial<Record<OptionId, DiagramBox>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const out: Partial<Record<OptionId, DiagramBox>> = {};
  for (const optId of ['A', 'B', 'C', 'D'] as OptionId[]) {
    const normalized = normalizeDiagramBox(obj[optId], fallbackPage);
    if (normalized) out[optId] = normalized;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeQuestion(
  raw: Record<string, unknown>,
  index: number,
  defaultPage?: number
): Question {
  const subjectRaw = typeof raw.subject === 'string' ? raw.subject.trim() : 'General';
  const subject: Subject = ALLOWED_SUBJECTS.has(subjectRaw) ? subjectRaw : 'General';

  const diagramBox = normalizeDiagramBox(raw.diagramBox, defaultPage);
  const optionDiagramBoxes = normalizeOptionBoxes(raw.optionDiagramBoxes, defaultPage);

  const rawType = typeof raw.questionType === 'string' ? raw.questionType.trim().toUpperCase() : '';
  const rawOptionsArray = Array.isArray(raw.options) ? raw.options : null;
  const nonEmptyOptionCount = rawOptionsArray
    ? rawOptionsArray.filter((o) => {
        const obj = o as Record<string, unknown>;
        return typeof obj?.text === 'string' ? obj.text.trim().length > 0 : Boolean(obj?.text);
      }).length
    : 0;
  const hasOptionBoxes = Boolean(optionDiagramBoxes && Object.keys(optionDiagramBoxes).length > 0);

  const questionType: QuestionType =
    rawType === 'NUMERICAL' ||
    rawType === 'INTEGER' ||
    (raw.options === null && !hasOptionBoxes) ||
    (nonEmptyOptionCount === 0 && !hasOptionBoxes)
      ? 'NUMERICAL'
      : 'MCQ';

  const rawSegments = Array.isArray(raw.segments) ? raw.segments : null;
  const segments: Segment[] | null = rawSegments
    ? rawSegments
        .map((s) => {
          const seg = s as Record<string, unknown>;
          return {
            type: seg.type === 'math' ? ('math' as const) : ('text' as const),
            content: typeof seg.content === 'string' ? seg.content : String(seg.content ?? ''),
          };
        })
        .filter((s) => s.content.length > 0)
    : null;

  const topic =
    typeof raw.topic === 'string' && raw.topic.trim().length > 0
      ? raw.topic.trim()
      : `${subject} General`;

  const section =
    typeof raw.section === 'string' && raw.section.trim().length > 0
      ? raw.section.trim()
      : undefined;

  const hasImage = Boolean(raw.hasImage || diagramBox);

  if (questionType === 'NUMERICAL') {
    const rawAns =
      raw.correctAnswer !== null && raw.correctAnswer !== undefined
        ? String(raw.correctAnswer).trim()
        : '';
    const isValidNum = rawAns.length > 0 && /^-?\d+(?:\.\d+)?$/.test(rawAns);
    const correctAnswer = isValidNum ? rawAns : null;
    const rawTol =
      typeof raw.answerTolerance === 'number' && raw.answerTolerance >= 0
        ? raw.answerTolerance
        : correctAnswer && !correctAnswer.includes('.')
        ? 0
        : 0.01;

    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `q${index + 1}`,
      subject,
      section: section || 'Section B',
      questionType: 'NUMERICAL',
      topic,
      questionNumber:
        typeof raw.questionNumber === 'number' && raw.questionNumber > 0
          ? Math.round(raw.questionNumber)
          : index + 1,
      questionText: typeof raw.questionText === 'string' ? raw.questionText : '',
      isLatex: Boolean(raw.isLatex),
      hasImage,
      imageDescription:
        typeof raw.imageDescription === 'string' && raw.imageDescription.trim()
          ? raw.imageDescription.trim()
          : null,
      segments: segments && segments.length > 0 ? segments : null,
      imageUrl: typeof raw.imageUrl === 'string' && raw.imageUrl.trim() ? raw.imageUrl.trim() : null,
      diagramBox,
      options: null,
      correctOption: null,
      correctAnswer,
      answerTolerance: rawTol,
      needsAnswerKey: correctAnswer === null,
    };
  }

  const rawCorrect =
    typeof raw.correctOption === 'string' ? raw.correctOption.trim().toUpperCase() : null;
  const hasValidCorrect = rawCorrect !== null && VALID_OPTIONS.has(rawCorrect as OptionId);
  const correctOption: OptionId | null = hasValidCorrect ? (rawCorrect as OptionId) : null;
  const needsAnswerKey = correctOption === null || Boolean(raw.needsAnswerKey && !hasValidCorrect);

  const defaultIds: OptionId[] = ['A', 'B', 'C', 'D'];
  const options = defaultIds.map((fallbackId, oi) => {
    const item = ((rawOptionsArray && rawOptionsArray[oi]) || {}) as Record<string, unknown>;
    const rawId = typeof item.id === 'string' ? item.id.trim().toUpperCase() : fallbackId;
    const id = VALID_OPTIONS.has(rawId as OptionId) ? rawId : fallbackId;
    return {
      id,
      text: typeof item.text === 'string' ? item.text : String(item.text ?? ''),
      isLatex: Boolean(item.isLatex),
    };
  });

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `q${index + 1}`,
    subject,
    section: section || 'Section A',
    questionType: 'MCQ',
    topic,
    questionNumber:
      typeof raw.questionNumber === 'number' && raw.questionNumber > 0
        ? Math.round(raw.questionNumber)
        : index + 1,
    questionText: typeof raw.questionText === 'string' ? raw.questionText : '',
    isLatex: Boolean(raw.isLatex),
    hasImage,
    imageDescription:
      typeof raw.imageDescription === 'string' && raw.imageDescription.trim()
        ? raw.imageDescription.trim()
        : null,
    segments: segments && segments.length > 0 ? segments : null,
    imageUrl: typeof raw.imageUrl === 'string' && raw.imageUrl.trim() ? raw.imageUrl.trim() : null,
    diagramBox,
    optionDiagramBoxes,
    options,
    correctOption,
    correctAnswer: null,
    needsAnswerKey,
  };
}

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'your_gemini_api_key_here') {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY not configured. Please add it to .env.local' },
        { status: 500 }
      );
    }

    const ai = new GoogleGenAI({ apiKey });
    const models = await getCandidateFlashModels(apiKey);
    const contentType = req.headers.get('content-type') || '';

    // ── Mode A: JSON batch of client-rendered page images (best box_2d accuracy!) ──
    if (contentType.includes('application/json')) {
      const body = (await req.json()) as {
        pageImages?: Array<{ page: number; data: string; mimeType?: string }>;
      };
      const pageImages = Array.isArray(body.pageImages) ? body.pageImages : [];

      if (pageImages.length === 0) {
        return NextResponse.json(
          { error: 'No rendered page images provided.' },
          { status: 400 }
        );
      }

      const contents: ContentPart[] = [];
      for (const img of pageImages) {
        contents.push({ text: `Page ${img.page}` });
        contents.push({
          inlineData: {
            mimeType: img.mimeType || 'image/jpeg',
            data: img.data,
          },
        });
      }
      contents.push({ text: SYSTEM_PROMPT });

      const { text: rawResponse, modelUsed } = await generateWithFallback(
        ai,
        models,
        contents,
        true
      );

      let parsedRaw: unknown;
      try {
        parsedRaw = safeParseJson<unknown[]>(rawResponse, 'array');
      } catch (parseErr: unknown) {
        const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
        return NextResponse.json(
          { error: `Could not parse AI response as valid JSON (${msg}).` },
          { status: 422 }
        );
      }

      const arr = Array.isArray(parsedRaw) ? parsedRaw : [];
      const fallbackPage = pageImages[0]?.page ?? 1;
      const questions = arr.map((item, idx) =>
        normalizeQuestion((item || {}) as Record<string, unknown>, idx, fallbackPage)
      );

      return NextResponse.json({
        questions,
        count: questions.length,
        modelUsed,
      });
    }

    // ── Mode B: multipart/form-data (answer-key-only OR legacy raw PDF upload) ──
    const formData = await req.formData();
    const answerKeyOnly = formData.get('answerKeyOnly') === 'true';
    const answerKeyFile = formData.get('answerKeyFile') as File | null;

    if (answerKeyOnly) {
      if (!answerKeyFile || answerKeyFile.size === 0) {
        return NextResponse.json({ answerKeyMap: {} });
      }
      if (answerKeyFile.size > 15 * 1024 * 1024) {
        return NextResponse.json(
          { error: 'Answer key file must be under 15 MB.' },
          { status: 400 }
        );
      }
      const keyBytes = await answerKeyFile.arrayBuffer();
      const keyBase64 = Buffer.from(keyBytes).toString('base64');
      const { text: keyText } = await generateWithFallback(
        ai,
        models,
        [
          { inlineData: { mimeType: answerKeyFile.type || 'application/pdf', data: keyBase64 } },
          { text: ANSWER_KEY_PROMPT },
        ],
        true
      );
      const parsedKeyObj = safeParseJson<Record<string, string>>(keyText, 'object');
      const answerKeyMap: Record<number, string> = {};
      for (const [k, v] of Object.entries(parsedKeyObj || {})) {
        const num = parseInt(k, 10);
        const val = String(v ?? '').trim();
        if (num > 0 && val) answerKeyMap[num] = val;
      }
      return NextResponse.json({ answerKeyMap });
    }

    const file = formData.get('pdf') as File | null;
    const answerKeyText = (formData.get('answerKeyText') as string | null) || '';

    if (!file) {
      return NextResponse.json({ error: 'No PDF file provided.' }, { status: 400 });
    }
    if (file.size > 20 * 1024 * 1024) {
      return NextResponse.json({ error: 'Question PDF must be under 20 MB.' }, { status: 400 });
    }

    const pdfBytes = await file.arrayBuffer();
    const pdfBase64 = Buffer.from(pdfBytes).toString('base64');

    const { text: rawResponse, modelUsed } = await generateWithFallback(
      ai,
      models,
      [
        { inlineData: { mimeType: file.type || 'application/pdf', data: pdfBase64 } },
        { text: SYSTEM_PROMPT },
      ],
      true
    );

    let parsedRaw: unknown;
    try {
      parsedRaw = safeParseJson<unknown[]>(rawResponse, 'array');
    } catch (parseErr: unknown) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      return NextResponse.json(
        { error: `Could not parse AI response as valid JSON (${msg}).` },
        { status: 422 }
      );
    }

    if (!Array.isArray(parsedRaw) || parsedRaw.length === 0) {
      return NextResponse.json(
        { error: 'No questions could be extracted from this PDF.' },
        { status: 422 }
      );
    }

    const subjectCounters: Record<string, number> = {};
    let questions: Question[] = parsedRaw.map((item, idx) => {
      const q = normalizeQuestion((item || {}) as Record<string, unknown>, idx, 1);
      const nextNum = (subjectCounters[q.subject] ?? 0) + 1;
      subjectCounters[q.subject] = nextNum;
      return {
        ...q,
        id: `q${idx + 1}`,
        questionNumber: q.questionNumber > 0 ? q.questionNumber : nextNum,
      };
    });

    if (answerKeyFile && answerKeyFile.size > 0) {
      try {
        const keyBytes = await answerKeyFile.arrayBuffer();
        const keyBase64 = Buffer.from(keyBytes).toString('base64');
        const { text: keyText } = await generateWithFallback(
          ai,
          models,
          [
            { inlineData: { mimeType: answerKeyFile.type || 'application/pdf', data: keyBase64 } },
            { text: ANSWER_KEY_PROMPT },
          ],
          true
        );
        const parsedKeyObj = safeParseJson<Record<string, string>>(keyText, 'object');
        const fileKeyMap: Record<number, string> = {};
        for (const [k, v] of Object.entries(parsedKeyObj || {})) {
          const num = parseInt(k, 10);
          const val = String(v ?? '').trim();
          if (num > 0 && val) fileKeyMap[num] = val;
        }
        questions = applyAnswerKeyToQuestions(questions, fileKeyMap, { mode: 'global' }).updated;
      } catch (err) {
        console.warn('Optional answer key file parse failed:', err);
      }
    }

    if (answerKeyText.trim()) {
      const parsedTextKey = parseBulkAnswerKey(answerKeyText);
      if (parsedTextKey.parsedCount > 0) {
        questions = applyAnswerKeyToQuestions(questions, parsedTextKey.map, {
          mode: 'global',
        }).updated;
      }
    }

    return NextResponse.json({
      questions,
      count: questions.length,
      numericalCount: questions.filter((q) => q.questionType === 'NUMERICAL').length,
      modelUsed,
      missingKeyCount: questions.filter((q) => q.needsAnswerKey).length,
      diagramHintCount: questions.filter((q) => q.hasImage && !q.imageUrl).length,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    console.error('parse-pdf error:', err);
    const status = isRetryableStatus(msg) ? 503 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
