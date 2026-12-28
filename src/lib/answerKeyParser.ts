import { OptionId, Question } from './types';

export interface ParsedAnswerKeyResult {
  /** Raw parsed answer values keyed by 1-based question number ("A".."D" or numeric string like "15", "2.5", "-4") */
  map: Record<number, string>;
  parsedCount: number;
  mcqCount: number;
  numericalCount: number;
  warnings: string[];
}

const VALID_OPTIONS = new Set<string>(['A', 'B', 'C', 'D']);

function isNumericToken(val: string): boolean {
  return /^-?\d+(?:\.\d+)?$/.test(val.trim());
}

/**
 * Parses pasted bulk answer keys supporting mixed MCQ + Numerical values:
 * - "1-A, 2-C, 3-B, 21-15, 22-2.5, 23--4"
 * - "1. B 2. D 21. 15 22. -3.5"
 * - "1: A\n2: C\n21: 42"
 * - "Q1 - A, Q21 - 12.5"
 * - Tab/space separated "1\tA\n21\t15"
 * - Plain sequential tokens: "A, B, C, D, 15, 2.5"
 */
export function parseBulkAnswerKey(input: string): ParsedAnswerKeyResult {
  const map: Record<number, string> = {};
  const warnings: string[] = [];

  const text = input.trim();
  if (!text) {
    return { map, parsedCount: 0, mcqCount: 0, numericalCount: 0, warnings: ['Answer key input is empty.'] };
  }

  // Pattern 1: Numbered pairs — handles negative numbers like "23--4" or "23: -4" or "23 = -4.5"
  // Separator can be '-', '–', '—', '.', ':', ')', '=', tab, or space.
  // Note: for double dash "23--4", separator consumes the first dash and value captures "-4".
  const numberedRegex =
    /(?:^|[\s,;|])(?:q(?:uestion)?\.?\s*)?(\d{1,3})\s*(?:[-–—.:)=\t]\s*|\s+)\(?([A-Da-d]|-?\d+(?:\.\d+)?)\)?(?=$|[\s,;|])/gi;

  let match: RegExpExecArray | null;
  let numberedHits = 0;

  while ((match = numberedRegex.exec(text)) !== null) {
    const qNum = parseInt(match[1], 10);
    const rawVal = match[2].trim();
    const upper = rawVal.toUpperCase();
    if (qNum > 0 && qNum <= 500 && (VALID_OPTIONS.has(upper) || isNumericToken(rawVal))) {
      const normalized = VALID_OPTIONS.has(upper) ? upper : rawVal;
      if (map[qNum] && map[qNum] !== normalized) {
        warnings.push(`Duplicate entry for Q${qNum}: updated from ${map[qNum]} to ${normalized}.`);
      }
      map[qNum] = normalized;
      numberedHits++;
    }
  }

  if (numberedHits > 0) {
    const vals = Object.values(map);
    const mcqCount = vals.filter((v) => VALID_OPTIONS.has(v)).length;
    const numericalCount = vals.length - mcqCount;
    return { map, parsedCount: vals.length, mcqCount, numericalCount, warnings };
  }

  // Pattern 2: Sequential comma/space/newline separated tokens (no question numbers)
  const tokens = text
    .split(/[\s,;|]+/)
    .map((t) => t.replace(/^[()[]+|[\]().,]+$/g, '').trim())
    .filter(Boolean);

  if (
    tokens.length > 1 &&
    tokens.every((t) => VALID_OPTIONS.has(t.toUpperCase()) || isNumericToken(t))
  ) {
    tokens.forEach((tok, idx) => {
      const upper = tok.toUpperCase();
      map[idx + 1] = VALID_OPTIONS.has(upper) ? upper : tok;
    });
    warnings.push('No question numbers detected; assigned answers sequentially starting from Q1.');
    const vals = Object.values(map);
    const mcqCount = vals.filter((v) => VALID_OPTIONS.has(v)).length;
    return { map, parsedCount: vals.length, mcqCount, numericalCount: vals.length - mcqCount, warnings };
  }

  // Pattern 3: Compact MCQ string like "ABCDABDC"
  const compact = text.replace(/\s+/g, '').toUpperCase();
  if (/^[A-D]{2,}$/.test(compact)) {
    for (let i = 0; i < compact.length; i++) {
      map[i + 1] = compact[i];
    }
    warnings.push('Parsed compact MCQ answer string sequentially starting from Q1.');
    return { map, parsedCount: compact.length, mcqCount: compact.length, numericalCount: 0, warnings };
  }

  return {
    map,
    parsedCount: 0,
    mcqCount: 0,
    numericalCount: 0,
    warnings: ['Could not recognize format. Try "1-A, 2-C, 21-15, 22-2.5, 23--4".'],
  };
}

/**
 * Applies a parsed mixed MCQ/Numerical answer key map (1-based index) to Questions.
 * - For MCQ questions: accepts A–D (or 1–4 mapped to A–D).
 * - For NUMERICAL questions: accepts any valid numeric string (integer/decimal/negative).
 */
export function applyAnswerKeyToQuestions(
  questions: Question[],
  answerMap: Record<number, string>,
  options?: { mode?: 'global' | 'per_subject'; subjectFilter?: string }
): { updated: Question[]; appliedCount: number } {
  const mode = options?.mode ?? 'global';
  const subjectFilter = options?.subjectFilter;
  let appliedCount = 0;

  const updated = questions.map((q, idx) => {
    if (subjectFilter && q.subject !== subjectFilter) return q;

    const lookupKey = mode === 'global' ? idx + 1 : q.questionNumber;
    const raw = answerMap[lookupKey];
    if (!raw) return q;

    const upper = raw.trim().toUpperCase();
    const isNumerical = q.questionType === 'NUMERICAL';

    if (isNumerical) {
      if (isNumericToken(raw)) {
        appliedCount++;
        return {
          ...q,
          correctAnswer: raw.trim(),
          correctOption: null,
          needsAnswerKey: false,
        };
      }
      return q;
    }

    // MCQ question: support A–D or numeric 1–4
    const mappedOpt = VALID_OPTIONS.has(upper)
      ? (upper as OptionId)
      : upper === '1'
      ? 'A'
      : upper === '2'
      ? 'B'
      : upper === '3'
      ? 'C'
      : upper === '4'
      ? 'D'
      : null;

    if (mappedOpt) {
      appliedCount++;
      return {
        ...q,
        correctOption: mappedOpt,
        correctAnswer: null,
        needsAnswerKey: false,
      };
    }

    return q;
  });

  return { updated, appliedCount };
}
