import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { safeParseJson } from '@/lib/jsonSanitizer';
import { verifyPublishedTestAndSubmission } from '@/lib/serverAuth';
import { AISummary } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 30;

const MAX_PAYLOAD_BYTES = 16 * 1024;

interface AnalyzeRequestBody {
  testId: string;
  submissionId: string;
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

    const contentLengthHeader = Number(req.headers.get('content-length') || 0);
    if (contentLengthHeader > MAX_PAYLOAD_BYTES) {
      return NextResponse.json(
        { error: 'Payload too large.' },
        { status: 413 }
      );
    }

    const rawText = await req.text();
    if (rawText.length > MAX_PAYLOAD_BYTES) {
      return NextResponse.json(
        { error: 'Payload too large.' },
        { status: 413 }
      );
    }

    let body: AnalyzeRequestBody;
    try {
      body = JSON.parse(rawText) as AnalyzeRequestBody;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    if (
      !body ||
      typeof body.score !== 'number' ||
      typeof body.testId !== 'string' ||
      !body.testId.trim() ||
      typeof body.submissionId !== 'string' ||
      !body.submissionId.trim()
    ) {
      return NextResponse.json(
        { error: 'Valid testId, submissionId, and score are required.' },
        { status: 400 }
      );
    }

    // Verify published test + real submission record in Firestore via REST API
    const verified = await verifyPublishedTestAndSubmission(
      body.testId,
      body.submissionId
    );
    if (!verified.ok) {
      return NextResponse.json(
        { error: verified.error || 'Unauthorized diagnosis request.' },
        { status: 403 }
      );
    }

    const safeTitle = String(body.examTitle || 'Mock Test').slice(0, 120);
    const subjectLine = (body.subjectBreakdown || [])
      .slice(0, 10)
      .map(
        (s) =>
          `${String(s.subject).slice(0, 40)}: ${Number(s.score) || 0}/${Number(s.maxScore) || 0} (${Number(s.accuracy) || 0}% acc, ${Number(s.wrong) || 0}W/${Number(s.skipped) || 0}S)`
      )
      .join(' | ');

    const topicLine = (body.topicStats || [])
      .slice(0, 15)
      .map(
        (t) =>
          `${String(t.topic).slice(0, 40)}(${String(t.subject || '')[0] || ''}): ${Number(t.correct) || 0}C/${Number(t.wrong) || 0}W/${Number(t.skipped) || 0}S`
      )
      .join(', ');

    const prompt = `Coach a student & parent after "${safeTitle}".
Score: ${Number(body.score) || 0}/${Number(body.maxScore) || 0} | Acc: ${Number(body.accuracy) || 0}% | NegLost: ${Number(body.negativeMarksLost) || 0} | Time: ${Number(body.timeTakenMinutes) || 0}/${Number(body.durationMinutes) || 0}m.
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
              `You lost ${Number(body.negativeMarksLost) || 0} marks to incorrect attempts. Skip uncertain guesses.`,
            timeStrategy:
              parsed.timeStrategy?.trim() ||
              `You used ${Number(body.timeTakenMinutes) || 0} of ${Number(body.durationMinutes) || 0} minutes. Reserve the final 15 minutes for review.`,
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
