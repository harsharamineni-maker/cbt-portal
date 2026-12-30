'use client';

import React from 'react';
import katex from 'katex';
import { Segment } from '@/lib/types';
import {
  hasMathDelimiters,
  sanitizeLatex,
  stripLeadingOptionPrefix,
  stripLeadingQuestionNumber,
} from '@/lib/mathText';
import { MathSegments } from './MathContent';

export interface MathTextProps {
  text?: string | null;
  isLatex?: boolean;
  segments?: Segment[] | null;
  className?: string;
  compact?: boolean;
  stripQuestionPrefix?: boolean;
  stripOptionPrefix?: boolean;
}

const ESCAPED_DOLLAR_TOKEN = '\uE000DOLLAR\uE001';

/**
 * Normalizes accidentally double-escaped LaTeX commands inside math spans
 * (e.g. `\\times` -> `\times`, `\\frac` -> `\frac`, `\\text` -> `\text`)
 * without breaking genuine LaTeX line breaks (`\\ ` or `\\[2pt]`).
 */
export function normalizeMathCommandEscapes(expr: string): string {
  return expr.replace(/\\\\([a-zA-Z]+)/g, '\\$1');
}

/**
 * Strips one accidental outer math delimiter wrapper (`$$...$$`, `\[...\]`,
 * `\(...\)`, or `$...$`) when Pure LaTeX mode is enabled.
 */
function stripOuterDelimiters(raw: string): string {
  const t = raw.trim();
  const patterns = [
    /^\$\$([\s\S]+)\$\$$/,
    /^\\\[([\s\S]+)\\\]$/,
    /^\\\(([\s\S]+)\\\)$/,
    /^\$([^$\n]+)\$$/,
  ];
  for (const p of patterns) {
    const m = t.match(p);
    if (m) return m[1].trim();
  }
  return t;
}

type ParsedChunk =
  | { type: 'text'; content: string }
  | { type: 'block'; content: string }
  | { type: 'inline'; content: string };

/**
 * Parses mixed prose + math supporting `$$...$$`, `\[...\]`, `$...$`, and `\(...\)`
 * while respecting escaped `\$` and preserving line breaks verbatim.
 */
function parseMixedMath(input: string): ParsedChunk[] {
  if (!input) return [];
  const masked = input.replace(/\\\$/g, ESCAPED_DOLLAR_TOKEN);
  const pattern =
    /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^\$\n]+?)\$/g;

  const out: ParsedChunk[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(masked)) !== null) {
    if (match.index > lastIdx) {
      out.push({
        type: 'text',
        content: masked.slice(lastIdx, match.index).replaceAll(ESCAPED_DOLLAR_TOKEN, '$'),
      });
    }

    if (match[1] !== undefined) {
      out.push({
        type: 'block',
        content: match[1].replaceAll(ESCAPED_DOLLAR_TOKEN, '\\$').trim(),
      });
    } else if (match[2] !== undefined) {
      out.push({
        type: 'block',
        content: match[2].replaceAll(ESCAPED_DOLLAR_TOKEN, '\\$').trim(),
      });
    } else if (match[3] !== undefined) {
      out.push({
        type: 'inline',
        content: match[3].replaceAll(ESCAPED_DOLLAR_TOKEN, '\\$').trim(),
      });
    } else if (match[4] !== undefined) {
      const inner = match[4].replaceAll(ESCAPED_DOLLAR_TOKEN, '\\$').trim();
      if (inner) {
        out.push({ type: 'inline', content: inner });
      }
    }
    lastIdx = pattern.lastIndex;
  }

  if (lastIdx < masked.length) {
    out.push({
      type: 'text',
      content: masked.slice(lastIdx).replaceAll(ESCAPED_DOLLAR_TOKEN, '$'),
    });
  }

  return out;
}

function formatInlineFrac(expr: string): string {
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

function renderKatexSafe(expr: string, displayMode: boolean): string | null {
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

function SafeInline({ math, compact }: { math: string; compact?: boolean }) {
  const cleaned = formatInlineFrac(sanitizeLatex(normalizeMathCommandEscapes(math)));
  const fallback = cleaned || math;
  if (!fallback.trim()) return null;

  const html = cleaned ? renderKatexSafe(cleaned, false) : null;
  if (!html) {
    return (
      <span className="text-slate-900 whitespace-pre-wrap break-words">
        {math}
      </span>
    );
  }

  return (
    <span
      className={
        compact
          ? 'inline align-middle mx-0.5 my-0 py-0 overflow-visible'
          : 'inline-block align-middle mx-0.5 py-0.5 overflow-visible'
      }
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function SafeBlock({ math }: { math: string }) {
  const cleaned = sanitizeLatex(normalizeMathCommandEscapes(math));
  const fallback = cleaned || math;
  if (!fallback.trim()) return null;

  const html = cleaned ? renderKatexSafe(cleaned, true) : null;
  if (!html) {
    return (
      <div className="my-2 py-1 text-slate-900 whitespace-pre-wrap break-words">
        {math}
      </div>
    );
  }

  return (
    <div
      className="my-2 py-2 overflow-x-auto max-w-full thin-scrollbar"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/**
 * Universal LaTeX & mixed prose/math renderer used across:
 * - `/admin/create` Live Preview
 * - `QuestionArea.tsx` (live NTA exam questions & options)
 * - `DiagramCropModal.tsx` (reference box)
 * - `ResultsScreen.tsx`
 */
export function MathText({
  text,
  isLatex = false,
  segments,
  className,
  compact = false,
  stripQuestionPrefix = false,
  stripOptionPrefix = false,
}: MathTextProps) {
  let raw = text ?? '';
  if (stripQuestionPrefix && raw) raw = stripLeadingQuestionNumber(raw);
  if (stripOptionPrefix && raw) raw = stripLeadingOptionPrefix(raw);

  // 1. Pure LaTeX mode: strip accidental outer delimiters and render via BlockMath/InlineMath
  if (isLatex && raw.trim()) {
    const inner = stripOuterDelimiters(raw);
    return (
      <div className={className}>
        {compact ? <SafeInline math={inner} compact /> : <SafeBlock math={inner} />}
      </div>
    );
  }

  // 2. If legacy segments exist AND text has no explicit delimiters, use segments
  if (segments && segments.length > 0 && !hasMathDelimiters(raw)) {
    return (
      <div className={className}>
        <MathSegments segments={segments} stripQuestionPrefix={stripQuestionPrefix} />
      </div>
    );
  }

  if (!raw) return null;

  // 3. Mixed prose + explicit delimiters ($$...$$, \[...\], $...$, \(...\))
  const chunks = parseMixedMath(raw);
  const Wrapper = compact ? 'span' : 'div';
  return (
    <Wrapper
      className={className || (compact ? 'leading-normal break-words' : 'leading-relaxed break-words')}
    >
      {chunks.map((chunk, i) => {
        if (chunk.type === 'block') {
          return <SafeBlock key={i} math={chunk.content} />;
        }
        if (chunk.type === 'inline') {
          return <SafeInline key={i} math={chunk.content} compact={compact} />;
        }
        return (
          <span key={i} className="whitespace-pre-wrap break-words">
            {chunk.content}
          </span>
        );
      })}
    </Wrapper>
  );
}
