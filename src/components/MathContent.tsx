'use client';

import React from 'react';
import { BlockMath, InlineMath } from 'react-katex';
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
  // Make top-level \frac crisp and full-height inside inline math without bloating already-styled forms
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

function SafeInlineMath({
  math,
  padded = false,
  compact = false,
}: {
  math: string;
  padded?: boolean;
  compact?: boolean;
}) {
  const sanitized = sanitizeLatex(normalizeCommandEscapes(math));
  if (!sanitized) return null;
  const safe = formatInlineDisplayFrac(sanitized);

  return (
    <span
      className={
        compact
          ? 'inline align-middle mx-0.5 my-0 py-0 overflow-visible'
          : padded
          ? 'inline-block align-middle py-1.5 overflow-visible'
          : 'inline-block align-middle mx-0.5 py-1 overflow-visible'
      }
    >
      <InlineMath
        math={safe}
        errorColor="#b91c1c"
        renderError={() => <span className="whitespace-pre-wrap break-words">{sanitized}</span>}
      />
    </span>
  );
}

function SafeBlockMath({ math }: { math: string }) {
  const safe = sanitizeLatex(normalizeCommandEscapes(math));
  if (!safe) return null;

  return (
    <div className="my-2 overflow-x-auto py-2 max-w-full thin-scrollbar">
      <BlockMath
        math={safe}
        errorColor="#b91c1c"
        renderError={() => <span className="whitespace-pre-wrap break-words">{safe}</span>}
      />
    </div>
  );
}

/**
 * Render a single line of text that has explicit $...$, $$...$$, \(...\), or \[...\]
 * delimiters. Any surrounding text segment still passes through raw LaTeX detection
 * in case the line mixes delimited and undelimited expressions.
 */
function DelimitedLine({ line, compact = false }: { line: string; compact?: boolean }) {
  const tokens = parseDelimitedMath(line);
  if (tokens.length === 0) return null;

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
          if (label) {
            return (
              <div
                key={idx}
                className="flex items-center gap-2.5 my-2.5 flex-wrap overflow-visible leading-loose"
              >
                <span className="font-medium shrink-0">{label.trim()}</span>
                <span className="py-1.5 overflow-visible min-w-0">
                  <DelimitedLine line={rest} />
                </span>
              </div>
            );
          }
          return (
            <div key={idx} className="leading-loose break-words overflow-visible py-0.5">
              <DelimitedLine line={cleanedLine} />
            </div>
          );
        }

        // No explicit delimiters — check sub-item label + undelimited LaTeX/chemistry
        const { label, rest } = splitLineLabelPrefix(cleanedLine);
        const target = label ? rest : cleanedLine;

        const isPureReactionLine =
          hasRawLatexCues(target) &&
          !hasLongPlainEnglishRun(target) &&
          !hasNaturalEnglishProse(target);

        if (label) {
          return (
            <div
              key={idx}
              className={`flex ${
                isPureReactionLine ? 'items-center' : 'items-baseline'
              } gap-2.5 my-2.5 flex-wrap overflow-visible leading-loose`}
            >
              <span className="font-medium shrink-0">{label.trim()}</span>
              {isPureReactionLine ? (
                <SafeInlineMath math={target.trim()} padded />
              ) : (
                <span className="py-1 overflow-visible min-w-0">
                  <UndelimitedProseOrMath text={target} />
                </span>
              )}
            </div>
          );
        }

        return (
          <div key={idx} className="leading-loose break-words overflow-visible py-0.5">
            {isPureReactionLine ? (
              <SafeInlineMath math={target.trim()} padded />
            ) : (
              <UndelimitedProseOrMath text={target} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function RenderMathSegment({ content }: { content: string }) {
  const trimmed = content.trim();
  if (!trimmed) return null;

  // Handle display-math wrapped segment produced by sanitizeSegments or Gemini
  const displayMatch =
    trimmed.match(/^\$\$([\s\S]+)\$\$$/) || trimmed.match(/^\\\[([\s\S]+)\\\]$/);
  if (displayMatch) {
    const inner = displayMatch[1].trim();
    if (!hasNaturalEnglishProse(inner)) {
      return <SafeBlockMath math={inner} />;
    }
    return <AutoMathLines text={inner} inlineOnly />;
  }

  // Multi-line or prose-containing math segment -> fall back to line-by-line auto renderer
  if (trimmed.includes('\n') || hasNaturalEnglishProse(trimmed)) {
    return <AutoMathLines text={content} inlineOnly={!trimmed.includes('\n')} />;
  }

  // Strip accidental single $...$ or \(...\) wrapper inside a math segment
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
  return (
    <div className="leading-relaxed break-words">
      {segments.map((seg, i) => {
        if (seg.type === 'math') {
          return <RenderMathSegment key={i} content={seg.content} />;
        }
        const raw =
          stripQuestionPrefix && i === 0
            ? stripLeadingQuestionNumber(seg.content)
            : seg.content;
        if (!raw) return null;

        // If a text segment contains newlines or raw LaTeX/chemistry cues or delimiters,
        // run it through the exact same auto-math line renderer.
        if (raw.includes('\n') || hasMathDelimiters(raw) || hasRawLatexCues(raw)) {
          return (
            <AutoMathLines
              key={i}
              text={raw}
              inlineOnly={!raw.includes('\n')}
            />
          );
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
  if (question.segments && question.segments.length > 0) {
    return <MathSegments segments={question.segments} stripQuestionPrefix />;
  }

  const rawText = stripLeadingQuestionNumber(question.questionText || '');
  if (!rawText) return null;

  // Multi-line text or anything with delimiters/prose always uses line-by-line auto renderer
  if (rawText.includes('\n') || hasMathDelimiters(rawText)) {
    return <AutoMathLines text={rawText} />;
  }

  // Only route directly to BlockMath when flagged pure LaTeX AND free of prose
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
  const cleaned = stripLeadingOptionPrefix(text || '');
  if (!cleaned) return null;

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
    <span className={compact ? 'whitespace-pre-wrap break-words leading-normal' : 'whitespace-pre-wrap break-words leading-relaxed'}>
      {cleaned}
    </span>
  );
}
