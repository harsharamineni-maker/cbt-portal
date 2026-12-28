import { MarkingScheme, OptionId, Question, QuestionType, SubjectBreakdownItem, TopicStat } from './types';

export function getQuestionType(q: Question): QuestionType {
  return q.questionType === 'NUMERICAL' ? 'NUMERICAL' : 'MCQ';
}

export function isQuestionKeyed(q: Question): boolean {
  if (getQuestionType(q) === 'NUMERICAL') {
    return (
      typeof q.correctAnswer === 'string' &&
      q.correctAnswer.trim().length > 0 &&
      !Number.isNaN(Number(q.correctAnswer.trim()))
    );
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
  const sTrim = studentRaw.trim();
  const cTrim = correctRaw.trim();
  if (!sTrim || !cTrim) return false;

  const sVal = Number(sTrim);
  const cVal = Number(cTrim);
  if (!Number.isFinite(sVal) || !Number.isFinite(cVal)) return false;

  // Determine tolerance: explicit override > 0.01 for decimals > exact (0) for integers
  const isIntegerKey = Number.isInteger(cVal) && !cTrim.includes('.');
  const tol =
    typeof tolerance === 'number' && !Number.isNaN(tolerance)
      ? Math.max(0, tolerance)
      : isIntegerKey
      ? 0
      : 0.01;

  // Use small epsilon to handle IEEE-754 floating-point subtraction quirks (e.g. 2.5 - 2.49)
  return Math.abs(sVal - cVal) <= tol + 1e-9;
}

export function isAnswerCorrect(q: Question, studentResponse?: string): boolean {
  if (!studentResponse || !studentResponse.trim()) return false;
  if (getQuestionType(q) === 'NUMERICAL') {
    if (!q.correctAnswer) return false;
    return evaluateNumericalAnswer(studentResponse, q.correctAnswer, q.answerTolerance);
  }
  if (!q.correctOption) return false;
  return studentResponse.trim().toUpperCase() === q.correctOption;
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

  questions.forEach((q) => {
    if (!subjectMap[q.subject]) {
      subjectMap[q.subject] = {
        subject: q.subject,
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

    const topicName = q.topic?.trim() || `${q.subject} General`;
    const topicKey = `${q.subject}::${topicName}`;
    if (!topicMap[topicKey]) {
      topicMap[topicKey] = {
        subject: q.subject,
        topic: topicName,
        total: 0,
        correct: 0,
        wrong: 0,
        skipped: 0,
        accuracy: 0,
      };
    }

    const st = subjectMap[q.subject];
    const tp = topicMap[topicKey];
    st.total++;

    const rawAns = answers[q.id];
    const hasAns = typeof rawAns === 'string' && rawAns.trim().length > 0;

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

// Re-export OptionId convenience for consumers
export type { OptionId };
