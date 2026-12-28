import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { safeParseJson } from '@/lib/jsonSanitizer';
import { AISummary } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 30;

interface AnalyzeRequestBody {
  examTitle: string;
  score: number;
  maxScore: number;
  accuracy: number;
  negativeMarksLost: number;
  timeTakenMinutes: number;
  durationMinutes: number;
  subjectBreakdown: Array<{
    subject: string;
    score: number;
    maxScore: number;
    accuracy: number;
    wrong: number;
    skipped: number;
  }>;
  topicStats: Array<{
    subject: string;
    topic: string;
    correct: number;
    wrong: number;
    skipped: number;
    accuracy: number;
  }>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'your_gemini_api_key_here') {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY not configured on server.' },
        { status: 500 }
      );
    }

    const body = (await req.json()) as AnalyzeRequestBody;
    if (!body || typeof body.score !== 'number') {
      return NextResponse.json({ error: 'Invalid result payload.' }, { status: 400 });
    }

    // Compact prompt (< 400 tokens) using ONLY aggregated stats
    const subjectLine = (body.subjectBreakdown || [])
      .map(
        (s) =>
          `${s.subject}: ${s.score}/${s.maxScore} (${s.accuracy}% acc, ${s.wrong}W/${s.skipped}S)`
      )
      .join(' | ');

    const topicLine = (body.topicStats || [])
      .slice(0, 15)
      .map((t) => `${t.topic}(${t.subject[0] || ''}): ${t.correct}C/${t.wrong}W/${t.skipped}S`)
      .join(', ');

    const prompt = `Coach a student & parent after "${body.examTitle || 'Mock Test'}".
Score: ${body.score}/${body.maxScore} | Acc: ${body.accuracy}% | NegLost: ${body.negativeMarksLost} | Time: ${body.timeTakenMinutes}/${body.durationMinutes}m.
Subjects: ${subjectLine || 'N/A'}
Topics: ${topicLine || 'N/A'}
Return ONLY valid JSON with these 5 concise, encouraging, specific string fields (1-2 sentences each):
{
  "strongestTopics": "...",
  "weakestTopics": "...",
  "negativeMarkingImpact": "...",
  "timeStrategy": "...",
  "actionPlan": "..."
}`;

    const ai = new GoogleGenAI({ apiKey });
    const models = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];
    let lastError: Error | null = null;

    for (const modelName of models) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: [{ text: prompt }],
            config: {
              responseMimeType: 'application/json',
              temperature: 0.3,
              maxOutputTokens: 360,
            },
          });

          const text = (response.text || '').trim();
          if (!text) throw new Error('Empty AI response.');

          const parsed = safeParseJson<Partial<AISummary>>(text, 'object');
          const aiSummary: AISummary = {
            strongestTopics:
              parsed.strongestTopics?.trim() || 'Review your highest-accuracy chapters and maintain consistency.',
            weakestTopics:
              parsed.weakestTopics?.trim() || 'Focus on the topics with the highest wrong/skipped counts above.',
            negativeMarkingImpact:
              parsed.negativeMarkingImpact?.trim() ||
              `You lost ${body.negativeMarksLost} marks to incorrect attempts. Skip uncertain guesses.`,
            timeStrategy:
              parsed.timeStrategy?.trim() ||
              `You used ${body.timeTakenMinutes} of ${body.durationMinutes} minutes. Reserve the final 15 minutes for review.`,
            actionPlan:
              parsed.actionPlan?.trim() ||
              'Day 1: Re-solve wrong questions. Day 2: Revise weak formulas. Day 3: Take a timed sectional drill.',
            generatedAt: Date.now(),
          };

          return NextResponse.json({ aiSummary, modelUsed: modelName });
        } catch (err: unknown) {
          const errObj = err instanceof Error ? err : new Error(String(err));
          lastError = errObj;
          const msg = errObj.message.toLowerCase();
          if (msg.includes('429') || msg.includes('503') || msg.includes('unavailable')) {
            if (attempt < 2) {
              await sleep(1500);
              continue;
            }
            break;
          }
          if (msg.includes('404') || msg.includes('not found') || msg.includes('limit: 0')) {
            break;
          }
          throw errObj;
        }
      }
    }

    return NextResponse.json(
      { error: lastError?.message || 'AI diagnosis temporarily unavailable.' },
      { status: 503 }
    );
  } catch (err: unknown) {
    console.error('analyze-result error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}
