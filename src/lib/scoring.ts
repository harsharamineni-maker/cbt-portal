import { MarkingScheme, OptionId, Question, QuestionType, SubjectBreakdownItem, TopicStat } from './types';

export function getQuestionType(q: Question): QuestionType {
  return q.questionType === 'NUMERICAL' ? 'NUMERICAL' : 'MCQ';
}

/**
 * Returns true ONLY if a raw numerical response represents a real number
 * (rejects empty string, "-", ".", "-.", "+.").
 */
export function hasValidNumericalInput(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '.' || trimmed === '-.' || trimmed === '+.') {
    return false;
  }
  const num = Number(trimmed);
  return Number.isFinite(num);
}

/**
 * Returns true if the student has entered a gradable answer for this question
 * (used identically by scoring engine AND ExamShell palette status upgrades).
 */
export function hasValidAnswerForQuestion(q: Question, raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  if (getQuestionType(q) === 'NUMERICAL') {
    return hasValidNumericalInput(raw);
  }
  return raw.trim().length > 0;
}

function normalizeNumericValue(raw: string): number | null {
  if (!hasValidNumericalInput(raw)) return null;
  const num = Number(raw.trim());
  if (!Number.isFinite(num)) return null;
  // Normalize -0 -> 0
  return Object.is(num, -0) ? 0 : num;
}

export function isQuestionKeyed(q: Question): boolean {
  if (getQuestionType(q) === 'NUMERICAL') {
    return hasValidNumericalInput(q.correctAnswer);
  }
  return q.correctOption !== null && ['A', 'B', 'C', 'D'].includes(q.correctOption);
}

export function getWrongPenalty(q: Question, markingScheme: MarkingScheme): number {
  if (getQuestionType(q) === 'NUMERICAL' && typeof markingScheme.numericalWrong === 'number') {
    return markingScheme.numericalWrong;
  }
  return markingScheme.wrong;
}

export function evaluateNumericalAnswer(
  studentRaw: string,
  correctRaw: string,
  tolerance?: number
): boolean {
  const sVal = normalizeNumericValue(studentRaw);
  const cVal = normalizeNumericValue(correctRaw);
  if (sVal === null || cVal === null) return false;

  // Use nullish coalescing so explicit 0 means exact integer match
  const isIntegerKey = Number.isInteger(cVal) && !correctRaw.trim().includes('.');
  const tol =
    typeof tolerance === 'number' && Number.isFinite(tolerance)
      ? Math.max(0, tolerance)
      : isIntegerKey
      ? 0
      : 0.01;

  // Small epsilon avoids IEEE-754 subtraction quirks (e.g. 2.5 - 2.49)
  return Math.abs(sVal - cVal) <= tol + 1e-9;
}

export function isAnswerCorrect(q: Question, studentResponse?: string): boolean {
  if (!hasValidAnswerForQuestion(q, studentResponse)) return false;
  if (getQuestionType(q) === 'NUMERICAL') {
    if (!q.correctAnswer) return false;
    return evaluateNumericalAnswer(studentResponse!, q.correctAnswer, q.answerTolerance);
  }
  if (!q.correctOption) return false;
  return studentResponse!.trim().toUpperCase() === q.correctOption;
}

export function getExpectedAnswerDisplay(q: Question): string | null {
  if (getQuestionType(q) === 'NUMERICAL') {
    return q.correctAnswer && q.correctAnswer.trim() ? q.correctAnswer.trim() : null;
  }
  return q.correctOption ?? null;
}

export interface ComputedScoreSummary {
  score: number;
  maxScore: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  pendingKeyCount: number;
  accuracy: number;
  subjectBreakdown: SubjectBreakdownItem[];
  topicStats: TopicStat[];
}

export function computeTestScore(
  questions: Question[],
  answers: Record<string, string>,
  markingScheme: MarkingScheme
): ComputedScoreSummary {
  const subjectMap: Record<string, SubjectBreakdownItem> = {};
  const topicMap: Record<string, TopicStat> = {};

  (questions || []).forEach((q) => {
    const subjectName = q.subject || 'General';
    if (!subjectMap[subjectName]) {
      subjectMap[subjectName] = {
        subject: subjectName,
        total: 0,
        gradedTotal: 0,
        correct: 0,
        wrong: 0,
        skipped: 0,
        pendingKey: 0,
        score: 0,
        maxScore: 0,
        negativeMarks: 0,
        accuracy: 0,
      };
    }

    const topicName = q.topic?.trim() || `${subjectName} General`;
    const topicKey = `${subjectName}::${topicName}`;
    if (!topicMap[topicKey]) {
      topicMap[topicKey] = {
        subject: subjectName,
        topic: topicName,
        total: 0,
        correct: 0,
        wrong: 0,
        skipped: 0,
        accuracy: 0,
      };
    }

    const st = subjectMap[subjectName];
    const tp = topicMap[topicKey];
    st.total++;

    const rawAns = answers?.[q.id];
    const hasAns = hasValidAnswerForQuestion(q, rawAns);

    if (!isQuestionKeyed(q)) {
      st.pendingKey++;
      if (!hasAns) st.skipped++;
      return;
    }

    st.gradedTotal++;
    st.maxScore += markingScheme.correct;
    tp.total++;

    if (!hasAns) {
      st.skipped++;
      tp.skipped++;
      st.score += markingScheme.unattempted;
    } else if (isAnswerCorrect(q, rawAns)) {
      st.correct++;
      tp.correct++;
      st.score += markingScheme.correct;
    } else {
      const penalty = getWrongPenalty(q, markingScheme);
      st.wrong++;
      tp.wrong++;
      st.score -= penalty;
      st.negativeMarks += penalty;
    }
  });

  const subjectBreakdown = Object.values(subjectMap).map((st) => {
    const attempted = st.correct + st.wrong;
    return {
      ...st,
      accuracy: attempted > 0 ? Math.round((st.correct / attempted) * 100) : 0,
    };
  });

  const topicStats = Object.values(topicMap).map((tp) => {
    const attempted = tp.correct + tp.wrong;
    return {
      ...tp,
      accuracy: attempted > 0 ? Math.round((tp.correct / attempted) * 100) : 0,
    };
  });

  const totals = subjectBreakdown.reduce(
    (acc, st) => ({
      score: acc.score + st.score,
      maxScore: acc.maxScore + st.maxScore,
      correctCount: acc.correctCount + st.correct,
      wrongCount: acc.wrongCount + st.wrong,
      skippedCount: acc.skippedCount + st.skipped,
      pendingKeyCount: acc.pendingKeyCount + st.pendingKey,
    }),
    {
      score: 0,
      maxScore: 0,
      correctCount: 0,
      wrongCount: 0,
      skippedCount: 0,
      pendingKeyCount: 0,
    }
  );

  const attempted = totals.correctCount + totals.wrongCount;
  const accuracy = attempted > 0 ? Math.round((totals.correctCount / attempted) * 100) : 0;

  return {
    ...totals,
    accuracy,
    subjectBreakdown,
    topicStats,
  };
}

export function formatDurationCompact(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m ${rem}s`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

export type { OptionId };
