'use client';

import React from 'react';
import katex from 'katex';
import { Question, Segment } from '@/lib/types';
import {
  cleanStrayBulletPrefix,
  hasLongPlainEnglishRun,
  hasMathDelimiters,
  hasNaturalEnglishProse,
  hasRawLatexCues,
  parseDelimitedMath,
  sanitizeLatex,
  splitLineLabelPrefix,
  splitUndelimitedMathSpans,
  stripLeadingOptionPrefix,
  stripLeadingQuestionNumber,
} from '@/lib/mathText';

function formatInlineDisplayFrac(expr: string): string {
  if (
    expr.includes('\\frac') &&
    !expr.includes('\\displaystyle') &&
    !expr.includes('\\dfrac') &&
    !expr.includes('\\tfrac')
  ) {
    return `\\displaystyle ${expr}`;
  }
  return expr;
}

function normalizeCommandEscapes(expr: string): string {
  return expr.replace(/\\\\([a-zA-Z]+)/g, '\\$1');
}

function renderKatexHtml(expr: string, displayMode: boolean): string | null {
  try {
    return katex.renderToString(expr, {
      displayMode,
      throwOnError: true,
      strict: 'ignore',
      trust: false,
    });
  } catch {
    return null;
  }
}

function SafeInlineMath({
  math,
  padded = false,
  compact = false,
}: {
  math: string;
  padded?: boolean;
  compact?: boolean;
}) {
  const raw = typeof math === 'string' ? math : String(math ?? '');
  const sanitized = sanitizeLatex(normalizeCommandEscapes(raw));
  const fallback = sanitized || raw;
  if (!fallback.trim()) return null;

  const candidate = sanitized ? formatInlineDisplayFrac(sanitized) : '';
  const html = candidate ? renderKatexHtml(candidate, false) : null;

  if (!html) {
    return (
      <span className="whitespace-pre-wrap break-words text-slate-900">
        {fallback}
      </span>
    );
  }

  return (
    <span
      className={
        compact
          ? 'inline align-middle mx-0.5 my-0 py-0 overflow-visible'
          : padded
          ? 'inline-block align-middle py-1.5 overflow-visible'
          : 'inline-block align-middle mx-0.5 py-0.5 overflow-visible'
      }
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function SafeBlockMath({ math }: { math: string }) {
  const raw = typeof math === 'string' ? math : String(math ?? '');
  const safe = sanitizeLatex(normalizeCommandEscapes(raw));
  const fallback = safe || raw;
  if (!fallback.trim()) return null;

  const html = safe ? renderKatexHtml(safe, true) : null;

  if (!html) {
    return (
      <div className="my-2 py-1 text-slate-900 whitespace-pre-wrap break-words">
        {fallback}
      </div>
    );
  }

  return (
    <div
      className="my-2 overflow-x-auto py-2 max-w-full thin-scrollbar"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/**
 * Render a single line of text that has explicit $...$, $$...$$, \(...\), or \[...\]
 * delimiters. Any surrounding text segment still passes through raw LaTeX detection
 * in case the line mixes delimited and undelimited expressions.
 */
function DelimitedLine({ line, compact = false }: { line: string; compact?: boolean }) {
  const tokens = parseDelimitedMath(line);
  if (tokens.length === 0) {
    return <span className="whitespace-pre-wrap break-words text-slate-900">{line}</span>;
  }

  return (
    <>
      {tokens.map((tok, i) => {
        if (tok.type === 'display-math') {
          if (hasNaturalEnglishProse(tok.content)) {
            return <UndelimitedProseOrMath key={i} text={tok.content} compact={compact} />;
          }
          return <SafeBlockMath key={i} math={tok.content} />;
        }
        if (tok.type === 'inline-math') {
          if (hasNaturalEnglishProse(tok.content)) {
            return <UndelimitedProseOrMath key={i} text={tok.content} compact={compact} />;
          }
          return <SafeInlineMath key={i} math={tok.content} compact={compact} />;
        }
        return <UndelimitedProseOrMath key={i} text={tok.content} compact={compact} />;
      })}
    </>
  );
}

/**
 * Render text containing NO explicit delimiters: wraps only detected raw LaTeX /
 * chemical spans in KaTeX while leaving surrounding English words plain.
 */
function UndelimitedProseOrMath({ text, compact = false }: { text: string; compact?: boolean }) {
  if (!text) return null;
  if (!hasRawLatexCues(text)) {
    return <span className="whitespace-pre-wrap break-words">{text}</span>;
  }

  // If the entire snippet has zero English prose and fewer than 5 consecutive words,
  // render it directly as one clean inline KaTeX expression.
  if (!hasNaturalEnglishProse(text) && !hasLongPlainEnglishRun(text)) {
    return <SafeInlineMath math={text.trim()} padded={!compact} compact={compact} />;
  }

  const spans = splitUndelimitedMathSpans(text);
  if (spans.length === 0) {
    return <span className="whitespace-pre-wrap break-words">{text}</span>;
  }

  return (
    <>
      {spans.map((sp, i) =>
        sp.type === 'inline-math' ? (
          <SafeInlineMath key={i} math={sp.content} compact={compact} />
        ) : (
          <span key={i} className="whitespace-pre-wrap break-words">
            {sp.content}
          </span>
        )
      )}
    </>
  );
}

/**
 * Line-by-line renderer handling:
 * 1. Stray `. A.` / `• B.` / `- (i)` bullet cleanup.
 * 2. Explicit `$...$`, `$$...$$`, `\(...\)`, `\[...\]` delimiters.
 * 3. Optional sub-item labels (`A. `, `B. `, `(i) `, `1. `) + undelimited reaction/math detection.
 */
function AutoMathLines({
  text,
  inlineOnly = false,
  compact = false,
}: {
  text: string;
  inlineOnly?: boolean;
  compact?: boolean;
}) {
  if (!text) return null;
  const lines = text.split('\n');

  if (inlineOnly && lines.length === 1) {
    const cleaned = cleanStrayBulletPrefix(lines[0]);
    if (hasMathDelimiters(cleaned)) {
      return <DelimitedLine line={cleaned} compact={compact} />;
    }
    return <UndelimitedProseOrMath text={cleaned} compact={compact} />;
  }

  return (
    <div className="space-y-2 leading-loose break-words overflow-visible">
      {lines.map((rawLine, idx) => {
        if (!rawLine.trim()) {
          return <div key={idx} className="h-1" aria-hidden="true" />;
        }

        const cleanedLine = cleanStrayBulletPrefix(rawLine);

        // If explicit delimiters exist on this line, parse them first
        if (hasMathDelimiters(cleanedLine)) {
          const { label, rest } = splitLineLabelPrefix(cleanedLine);
          if (label && rest.trim()) {
            return (
              <div
                key={idx}
                className="flex items-center gap-2.5 my-2 flex-wrap overflow-visible leading-loose"
              >
                <span className="font-medium shrink-0">{label.trim()}</span>
                <span className="py-1 overflow-visible min-w-0">
                  <DelimitedLine line={rest} compact={compact} />
                </span>
              </div>
            );
          }
          return (
            <div key={idx} className="leading-loose break-words overflow-visible py-0.5">
              <DelimitedLine line={cleanedLine} compact={compact} />
            </div>
          );
        }

        // No explicit delimiters — check sub-item label + undelimited LaTeX/chemistry
        const { label, rest } = splitLineLabelPrefix(cleanedLine);
        const target = label && rest.trim() ? rest : cleanedLine;
        const useLabel = Boolean(label && rest.trim());

        const isPureReactionLine =
          hasRawLatexCues(target) &&
          !hasLongPlainEnglishRun(target) &&
          !hasNaturalEnglishProse(target);

        if (useLabel && label) {
          return (
            <div
              key={idx}
              className={`flex ${
                isPureReactionLine ? 'items-center' : 'items-baseline'
              } gap-2.5 my-2 flex-wrap overflow-visible leading-loose`}
            >
              <span className="font-medium shrink-0">{label.trim()}</span>
              {isPureReactionLine ? (
                <SafeInlineMath math={target.trim()} padded={!compact} compact={compact} />
              ) : (
                <span className="py-0.5 overflow-visible min-w-0">
                  <UndelimitedProseOrMath text={target} compact={compact} />
                </span>
              )}
            </div>
          );
        }

        return (
          <div key={idx} className="leading-loose break-words overflow-visible py-0.5">
            {isPureReactionLine ? (
              <SafeInlineMath math={target.trim()} padded={!compact} compact={compact} />
            ) : (
              <UndelimitedProseOrMath text={target} compact={compact} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function RenderMathSegment({ content }: { content: string }) {
  const raw = typeof content === 'string' ? content : String(content ?? '');
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const displayMatch =
    trimmed.match(/^\$\$([\s\S]+)\$\$$/) || trimmed.match(/^\\\[([\s\S]+)\\\]$/);
  if (displayMatch) {
    const inner = displayMatch[1].trim();
    if (!hasNaturalEnglishProse(inner)) {
      return <SafeBlockMath math={inner} />;
    }
    return <AutoMathLines text={inner} inlineOnly />;
  }

  if (trimmed.includes('\n') || hasNaturalEnglishProse(trimmed)) {
    return <AutoMathLines text={raw} inlineOnly={!trimmed.includes('\n')} />;
  }

  const inlineMatch =
    trimmed.match(/^\$([^$\n]+)\$$/) || trimmed.match(/^\\\(([\s\S]+)\\\)$/);
  const mathExpr = inlineMatch ? inlineMatch[1].trim() : trimmed;

  return <SafeInlineMath math={mathExpr} />;
}

export function MathSegments({
  segments,
  stripQuestionPrefix = false,
}: {
  segments: Segment[];
  stripQuestionPrefix?: boolean;
}) {
  if (!Array.isArray(segments) || segments.length === 0) return null;

  return (
    <div className="leading-relaxed break-words">
      {segments.map((seg, i) => {
        if (!seg || typeof seg !== 'object') return null;
        const content = typeof seg.content === 'string' ? seg.content : String(seg.content ?? '');
        if (!content) return null;

        if (seg.type === 'math') {
          return <RenderMathSegment key={i} content={content} />;
        }
        const raw =
          stripQuestionPrefix && i === 0 ? stripLeadingQuestionNumber(content) : content;
        if (!raw) return null;

        if (raw.includes('\n') || hasMathDelimiters(raw) || hasRawLatexCues(raw)) {
          return <AutoMathLines key={i} text={raw} inlineOnly={!raw.includes('\n')} />;
        }

        const cleaned = cleanStrayBulletPrefix(raw);
        return (
          <span key={i} className="whitespace-pre-wrap break-words">
            {cleaned}
          </span>
        );
      })}
    </div>
  );
}

export function MathQuestionBody({ question }: { question: Question }) {
  if (Array.isArray(question.segments) && question.segments.length > 0) {
    return <MathSegments segments={question.segments} stripQuestionPrefix />;
  }

  const originalText = typeof question.questionText === 'string' ? question.questionText : '';
  const stripped = stripLeadingQuestionNumber(originalText);
  const rawText = stripped.trim().length > 0 ? stripped : originalText;
  if (!rawText.trim()) return null;

  if (rawText.includes('\n') || hasMathDelimiters(rawText)) {
    return <AutoMathLines text={rawText} />;
  }

  if (question.isLatex && !hasNaturalEnglishProse(rawText)) {
    return <SafeBlockMath math={rawText} />;
  }

  return <AutoMathLines text={rawText} />;
}

export function MathOptionText({
  text,
  isLatex,
  compact = true,
}: {
  text: string;
  isLatex?: boolean;
  compact?: boolean;
}) {
  const original = typeof text === 'string' ? text : String(text ?? '');
  if (!original.trim()) return null;

  const cleaned = stripLeadingOptionPrefix(original);
  if (!cleaned.trim()) {
    return (
      <span className="whitespace-pre-wrap break-words leading-normal">
        {original.trim()}
      </span>
    );
  }

  if (cleaned.includes('\n') || hasMathDelimiters(cleaned)) {
    return (
      <AutoMathLines
        text={cleaned}
        inlineOnly={!cleaned.includes('\n')}
        compact={compact && !cleaned.includes('\n')}
      />
    );
  }

  if (isLatex && !hasNaturalEnglishProse(cleaned)) {
    return <SafeInlineMath math={cleaned} compact={compact} />;
  }

  if (hasRawLatexCues(cleaned)) {
    return <UndelimitedProseOrMath text={cleaned} compact={compact} />;
  }

  return (
    <span
      className={
        compact
          ? 'whitespace-pre-wrap break-words leading-normal'
          : 'whitespace-pre-wrap break-words leading-relaxed'
      }
    >
      {cleaned}
    </span>
  );
}
