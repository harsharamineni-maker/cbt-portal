import { Segment } from './types';

export type MathToken =
  | { type: 'text'; content: string }
  | { type: 'inline-math'; content: string }
  | { type: 'display-math'; content: string };

/**
 * Strip leading question numbers such as "Q.12:", "Q12.", "Q 4)", "12.", "4)"
 * without touching leading decimal numbers like "2.5 moles".
 */
export function stripLeadingQuestionNumber(text: string): string {
  if (!text) return text;
  return text.replace(/^\s*(?:Q\.?\s*\d+[\.\):]?|\d+[\.\)])(?:\s+|$)/i, '');
}

/**
 * Strip leading option prefixes such as "(1)", "(2)", "(a)", "(A)", "1.", "a)"
 * without touching decimal numbers like "2.5", "1.414", or stripping an option
 * down to an empty string (e.g. if the entire option is literally "1.").
 */
export function stripLeadingOptionPrefix(text: string): string {
  if (!text) return text;
  const stripped = text.replace(/^\s*(?:\([1-4a-dA-D]\)\s*|[1-4a-dA-D][\.\)](?:\s+|$))/, '');
  return stripped.trim().length > 0 ? stripped : text;
}

/**
 * Clean stray leading bullet/dot artifacts before sub-statement labels
 * (e.g. ". A. CH_4" -> "A. CH_4", "• B. ..." -> "B. ...", "- (i) ..." -> "(i) ...").
 */
export function cleanStrayBulletPrefix(line: string): string {
  if (!line) return line;
  return line.replace(
    /^\s*[\.\u2022\-\*]\s+((?:[A-Za-z0-9]{1,3}[\.\)]|\([A-Za-z0-9]{1,3}\)))\s+/,
    '$1 '
  );
}

/**
 * Apply stray bullet/dot prefix cleanup to every line of a multi-line string.
 */
export function cleanStrayBulletsInText(text: string): string {
  if (!text) return text;
  return text
    .split('\n')
    .map((line) => cleanStrayBulletPrefix(line))
    .join('\n');
}

/**
 * Read a balanced delimited group starting at `openIdx` (e.g. `{...}` or `[...]`).
 * Returns the index immediately after the matching closing delimiter, or -1 if unclosed.
 */
function findBalancedEnd(str: string, openIdx: number, openChar: string, closeChar: string): number {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\' && i + 1 < str.length) {
      i++; // skip escaped character
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

const MULTI_CHAR_UNITS =
  'cm|mm|nm|pm|km|kg|mg|Hz|kHz|MHz|GHz|atm|Pa|kPa|MPa|eV|keV|MeV|mL|mol|kcal|kJ|m\\/s|km\\/h|cm\\/s|m\\/s\\^2|cm\\/s\\^2|m\\/s\\^\\{2\\}|cm\\/s\\^\\{2\\}';
const STANDALONE_UNIT_REGEX = new RegExp(`^\\s*(${MULTI_CHAR_UNITS})\\s*$`);
const TRAILING_UNIT_AFTER_VALUE_REGEX = new RegExp(
  `(\\d|\\}|\\))\\s+(${MULTI_CHAR_UNITS}|[msKVJNWCFH])(?![A-Za-z_])(?=\\s*$)`
);

function wrapBareUnitsInMath(expr: string): string {
  const trimmed = expr.trim();
  if (!trimmed || trimmed.includes('\\text{') || trimmed.includes('\\mathrm{')) {
    return expr;
  }

  const standalone = trimmed.match(STANDALONE_UNIT_REGEX);
  if (standalone) {
    return `\\text{${standalone[1]}}`;
  }

  return expr.replace(TRAILING_UNIT_AFTER_VALUE_REGEX, '$1\\,\\text{$2}');
}

/**
 * Defensive KaTeX sanitizer run before every <InlineMath> / <BlockMath> call
 * (and during PDF parser post-processing).
 *
 * Key fixes:
 * - Converts incomplete single-arg `\xrightarrow[X]` / `\xleftarrow[X]`
 *   (not followed by `{...}`) into `\xrightarrow{X}` / `\xleftarrow{X}`.
 * - Appends `{}` to bare `\xrightarrow` / `\xleftarrow` lacking both `[...]` and `{...}`.
 * - Wraps standalone/trailing physical units (cm, kg, mm, nm, m/s, etc.) in `\text{...}`
 *   when `wrapUnits` is enabled (disabled for plain prose text during parsing).
 * - Recurses inside balanced `[...]` and `{...}` arguments.
 */
export function sanitizeLatex(expr: string, options?: { wrapUnits?: boolean }): string {
  if (!expr) return expr;

  let out = '';
  let i = 0;

  while (i < expr.length) {
    if (expr[i] === '\\') {
      const rest = expr.slice(i);
      const arrowMatch = rest.match(/^\\(xrightarrow|xleftarrow)(?![a-zA-Z])/);
      if (arrowMatch) {
        const macro = arrowMatch[1];
        const cursor = i + arrowMatch[0].length;
        let peek = cursor;
        while (peek < expr.length && /\s/.test(expr[peek])) peek++;

        if (expr[peek] === '[') {
          const optEnd = findBalancedEnd(expr, peek, '[', ']');
          if (optEnd !== -1) {
            const optInner = sanitizeLatex(expr.slice(peek + 1, optEnd - 1), { wrapUnits: false });
            let afterOpt = optEnd;
            while (afterOpt < expr.length && /\s/.test(expr[afterOpt])) afterOpt++;

            if (expr[afterOpt] === '{') {
              const reqEnd = findBalancedEnd(expr, afterOpt, '{', '}');
              if (reqEnd !== -1) {
                const reqInner = sanitizeLatex(expr.slice(afterOpt + 1, reqEnd - 1), { wrapUnits: false });
                out += `\\${macro}[${optInner}]{${reqInner}}`;
                i = reqEnd;
                continue;
              }
            }
            out += `\\${macro}{${optInner}}`;
            i = optEnd;
            continue;
          }
        } else if (expr[peek] === '{') {
          const reqEnd = findBalancedEnd(expr, peek, '{', '}');
          if (reqEnd !== -1) {
            const reqInner = sanitizeLatex(expr.slice(peek + 1, reqEnd - 1), { wrapUnits: false });
            out += `\\${macro}{${reqInner}}`;
            i = reqEnd;
            continue;
          }
        }

        out += `\\${macro}{}`;
        i = cursor;
        continue;
      }
    }

    out += expr[i];
    i++;
  }

  return options?.wrapUnits === false ? out : wrapBareUnitsInMath(out);
}

/**
 * Strip brace-balanced content of explicit LaTeX text wrappers so we only
 * inspect raw math mode tokens for stray English prose.
 */
function stripLatexTextWrappers(input: string): string {
  const wrappers = ['\\text', '\\mathrm', '\\textrm', '\\textbf', '\\textit', '\\operatorname'];
  let out = input;

  for (const cmd of wrappers) {
    let idx = out.indexOf(`${cmd}{`);
    while (idx !== -1) {
      const end = findBalancedEnd(out, idx + cmd.length, '{', '}');
      if (end === -1) break;
      out = out.slice(0, idx) + ' ' + out.slice(end);
      idx = out.indexOf(`${cmd}{`, idx + 1);
    }
  }
  return out;
}

const PROSE_WORD_REGEX =
  /\b(the|and|for|are|was|were|has|have|had|can|will|would|could|should|must|not|but|from|with|into|onto|that|this|these|those|which|where|when|what|who|how|why|produces|produced|produce|shown|below|above|following|calculate|find|identify|determine|evaluate|obtain|obtained|compound|compounds|reaction|reactions|solution|solutions|given|value|values|number|correct|incorrect|statement|statements|select|choose|formed|gives|give|major|minor|product|products|reagent|reagents|respect|between|equal|equals|greater|less|minimum|maximum|total|average|respectively|distinguished|distinguish|only|also|both|each|every|such|about|under|over|after|before|during|through|without|within|among|against|because|therefore|hence|thus|than|their|there|here|consider|figure|diagram|graph|table|pressure|temperature|velocity|voltage|length|does|been|being)\b/i;

export const RAW_LATEX_MACRO_REGEX =
  /\\(?:xrightarrow|xleftarrow|rightarrow|leftarrow|rightleftharpoons|frac|sqrt|Delta|text|mathrm|ce|sum|int|alpha|beta|gamma|theta|lambda|pi|times|cdot|pm|le|ge|leq|geq|neq|approx|infty|equiv)\b/;

export const CHEM_SUB_SUP_REGEX =
  /(?:[A-Za-z0-9\)]_\{?[A-Za-z0-9+\-]+\}?|\^\{?[A-Za-z0-9+\-]+\}?)/;

/**
 * Returns true if a string contains raw LaTeX macros or chemical/math sub/superscript cues.
 */
export function hasRawLatexCues(input: string): boolean {
  if (!input) return false;
  return RAW_LATEX_MACRO_REGEX.test(input) || CHEM_SUB_SUP_REGEX.test(input);
}

/**
 * Returns true if the text contains 5 or more consecutive plain alphabetic words
 * outside `\text{...}` and LaTeX commands.
 */
export function hasLongPlainEnglishRun(raw: string): boolean {
  if (!raw) return false;
  const withoutWrappers = stripLatexTextWrappers(raw);
  const withoutCommands = withoutWrappers.replace(/\\[a-zA-Z]+/g, ' ');
  const tokens = withoutCommands.trim().split(/\s+/).filter(Boolean);

  let run = 0;
  let multiLetterInRun = 0;
  for (const tok of tokens) {
    const clean = tok.replace(/^[("'“‘]+|[)"'”’.,:;!?]+$/g, '');
    if (/^[A-Za-z]+$/.test(clean)) {
      run++;
      if (clean.length >= 2) multiLetterInRun++;
      if (run >= 5 && multiLetterInRun >= 2) return true;
    } else {
      run = 0;
      multiLetterInRun = 0;
    }
  }
  return false;
}

/**
 * Returns true if a candidate LaTeX string actually contains unwrapped natural
 * English prose (e.g., 3+ consecutive alphabetic words, common English exam words,
 * or a plain standalone English word >= 4 letters with no math notation).
 */
export function hasNaturalEnglishProse(raw: string): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;

  // Remove explicit \text{...} / \mathrm{...} etc. so legitimate LaTeX labels aren't flagged.
  const withoutWrappers = stripLatexTextWrappers(trimmed);

  // Strip LaTeX command names like \frac, \sin, \Delta, \rightarrow.
  const withoutCommands = withoutWrappers.replace(/\\[a-zA-Z]+/g, ' ');

  // Single plain alphabetic word >= 4 letters with no math syntax (e.g. "Propanal", "Benzene")
  if (/^[a-zA-Z]{4,}$/.test(withoutCommands.trim())) {
    return true;
  }

  // 3+ consecutive alphabetic words separated by spaces (with at least one 2+ letter word)
  if (
    /\b[a-zA-Z]{2,}\s+[a-zA-Z]+\s+[a-zA-Z]+\b/.test(withoutCommands) ||
    /\b[a-zA-Z]+\s+[a-zA-Z]{2,}\s+[a-zA-Z]+\b/.test(withoutCommands) ||
    /\b[a-zA-Z]+\s+[a-zA-Z]+\s+[a-zA-Z]{2,}\b/.test(withoutCommands)
  ) {
    return true;
  }

  // Unambiguous English prose words outside \text{...}
  if (PROSE_WORD_REGEX.test(withoutCommands)) {
    return true;
  }

  return false;
}

/**
 * Quick check for whether a string contains explicit math delimiters.
 */
export function hasMathDelimiters(input: string): boolean {
  return (
    /\$\$[\s\S]+?\$\$/.test(input) ||
    /\\\[[\s\S]+?\\\]/.test(input) ||
    /\\\([\s\S]+?\\\)/.test(input) ||
    /(?<!\\)\$(?!\s)[^$\n]+?(?<!\\)\$/.test(input)
  );
}

/**
 * Parse explicit $$...$$, \[...\], \(...\), and $...$ math delimiters cleanly
 * while preserving all surrounding text and spacing verbatim.
 */
export function parseDelimitedMath(input: string): MathToken[] {
  if (!input) return [];

  const tokens: MathToken[] = [];
  const pattern =
    /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\)\$([^\$\n]+?)(?<!\\)\$/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(input)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', content: input.slice(lastIndex, match.index) });
    }

    if (match[1] !== undefined) {
      const inner = match[1].trim();
      if (inner) tokens.push({ type: 'display-math', content: inner });
    } else if (match[2] !== undefined) {
      const inner = match[2].trim();
      if (inner) tokens.push({ type: 'display-math', content: inner });
    } else if (match[3] !== undefined) {
      const inner = match[3].trim();
      if (inner) tokens.push({ type: 'inline-math', content: inner });
    } else if (match[4] !== undefined) {
      const rawInner = match[4];
      const inner = rawInner.trim();
      if (!inner || /^\s|\s$/.test(rawInner)) {
        tokens.push({ type: 'text', content: match[0] });
      } else {
        tokens.push({ type: 'inline-math', content: inner });
      }
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < input.length) {
    tokens.push({ type: 'text', content: input.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Check if a token slice starting at `start` is a LaTeX macro + its balanced
 * optional `[...]` and required `{...}` arguments. Returns the end index.
 */
function consumeLatexMacro(str: string, start: number): number {
  const m = str.slice(start).match(/^\\[a-zA-Z]+/);
  if (!m) return start;
  let cursor = start + m[0].length;
  const macroName = m[0].slice(1);

  const takesOptional = macroName === 'xrightarrow' || macroName === 'xleftarrow' || macroName === 'sqrt';
  const takesRequiredCount =
    macroName === 'frac' || macroName === 'dfrac' || macroName === 'tfrac'
      ? 2
      : macroName === 'text' ||
        macroName === 'mathrm' ||
        macroName === 'textrm' ||
        macroName === 'textbf' ||
        macroName === 'textit' ||
        macroName === 'operatorname' ||
        macroName === 'ce' ||
        macroName === 'sqrt' ||
        macroName === 'xrightarrow' ||
        macroName === 'xleftarrow'
      ? 1
      : 0;

  if (takesOptional) {
    let peek = cursor;
    while (peek < str.length && /\s/.test(str[peek])) peek++;
    if (str[peek] === '[') {
      const optEnd = findBalancedEnd(str, peek, '[', ']');
      if (optEnd !== -1) cursor = optEnd;
    }
  }

  for (let a = 0; a < takesRequiredCount; a++) {
    let peek = cursor;
    while (peek < str.length && /\s/.test(str[peek])) peek++;
    if (str[peek] === '{') {
      const reqEnd = findBalancedEnd(str, peek, '{', '}');
      if (reqEnd !== -1) {
        cursor = reqEnd;
        continue;
      }
    }
    break;
  }

  return cursor;
}

/**
 * Read one undelimited math/chemistry atom (either a LaTeX macro with args
 * or a formula token containing `_` / `^`, possibly wrapped with parentheses).
 */
function consumeUndelimitedAtom(str: string, start: number): { end: number; isMath: boolean } {
  if (str[start] === '\\') {
    const end = consumeLatexMacro(str, start);
    if (end > start) {
      // Allow trailing subscript/superscript attached right after macro (e.g. \Delta_r or \pi^2)
      let ext = end;
      while (ext < str.length && (str[ext] === '_' || str[ext] === '^')) {
        ext++;
        if (str[ext] === '{') {
          const bEnd = findBalancedEnd(str, ext, '{', '}');
          if (bEnd !== -1) ext = bEnd;
        } else {
          while (ext < str.length && /[A-Za-z0-9+\-]/.test(str[ext])) ext++;
        }
      }
      return { end: ext, isMath: true };
    }
  }

  // Scan a contiguous non-whitespace word/formula chunk, respecting balanced `{...}` / `[...]`
  let cursor = start;
  while (cursor < str.length && !/\s/.test(str[cursor])) {
    if (str[cursor] === '\\') {
      const next = consumeLatexMacro(str, cursor);
      if (next > cursor) {
        cursor = next;
        continue;
      }
    }
    if (str[cursor] === '{') {
      const bEnd = findBalancedEnd(str, cursor, '{', '}');
      if (bEnd !== -1) {
        cursor = bEnd;
        continue;
      }
    }
    if (str[cursor] === '[') {
      const bEnd = findBalancedEnd(str, cursor, '[', ']');
      if (bEnd !== -1) {
        cursor = bEnd;
        continue;
      }
    }
    cursor++;
  }

  // Peel trailing sentence punctuation (keep `+`, `-`, `)`, `}`, `]`)
  let trimmedEnd = cursor;
  while (trimmedEnd > start && /[.,:;!?]/.test(str[trimmedEnd - 1])) {
    trimmedEnd--;
  }

  const chunk = str.slice(start, trimmedEnd);
  if (trimmedEnd > start && hasRawLatexCues(chunk)) {
    return { end: trimmedEnd, isMath: true };
  }

  return { end: cursor, isMath: false };
}

/**
 * Split a mixed English line that contains embedded undelimited LaTeX/chemistry
 * expressions (e.g. `"The product of CH_4 + O_2 \\xrightarrow{\\Delta} is:"`) into
 * plain text tokens and inline-math tokens.
 */
export function splitUndelimitedMathSpans(line: string): MathToken[] {
  if (!line || !hasRawLatexCues(line)) {
    return line ? [{ type: 'text', content: line }] : [];
  }

  // First extract raw math spans and operator/whitespace bridges
  type RawChunk = { start: number; end: number; kind: 'math' | 'op' | 'ws' | 'other' };
  const chunks: RawChunk[] = [];

  let i = 0;
  while (i < line.length) {
    if (/\s/.test(line[i])) {
      let j = i;
      while (j < line.length && /\s/.test(line[j])) j++;
      chunks.push({ start: i, end: j, kind: 'ws' });
      i = j;
      continue;
    }

    const atom = consumeUndelimitedAtom(line, i);
    if (atom.isMath && atom.end > i) {
      chunks.push({ start: i, end: atom.end, kind: 'math' });
      i = atom.end;
      continue;
    }

    const textPiece = line.slice(i, atom.end);
    if (/^(?:\+|\-|=|→|⇌|←|->|=>|\/|\*|×|·|<|>|≤|≥|±|\d+(?:\.\d+)?)$/.test(textPiece)) {
      chunks.push({ start: i, end: atom.end, kind: 'op' });
    } else {
      chunks.push({ start: i, end: atom.end, kind: 'other' });
    }
    i = atom.end;
  }

  // Mark which chunks belong inside a merged math expression:
  // Bridge operators/numbers/whitespace ONLY when flanked by math chunks.
  const isMathSpan = new Array<boolean>(chunks.length).fill(false);
  for (let idx = 0; idx < chunks.length; idx++) {
    if (chunks[idx].kind === 'math') isMathSpan[idx] = true;
  }

  for (let idx = 0; idx < chunks.length; idx++) {
    if (isMathSpan[idx]) continue;
    if (chunks[idx].kind === 'op' || chunks[idx].kind === 'ws') {
      let left = idx - 1;
      while (left >= 0 && (chunks[left].kind === 'ws' || chunks[left].kind === 'op')) left--;
      let right = idx + 1;
      while (right < chunks.length && (chunks[right].kind === 'ws' || chunks[right].kind === 'op')) right++;
      if (left >= 0 && right < chunks.length && isMathSpan[left] && isMathSpan[right]) {
        // Ensure we actually have a real operator (not just two separate formulas in English)
        const between = line.slice(chunks[left].end, chunks[right].start);
        const hasOp = /[+\-=→⇌←<>/*×·≤≥±]/.test(between);
        const hasArrow = /\\(?:xrightarrow|xleftarrow|rightarrow|leftarrow|rightleftharpoons)/.test(
          line.slice(chunks[right].start, chunks[right].end)
        ) || /\\(?:xrightarrow|xleftarrow|rightarrow|leftarrow|rightleftharpoons)/.test(
          line.slice(chunks[left].start, chunks[left].end)
        );
        if (hasOp || hasArrow) {
          for (let k = left + 1; k < right; k++) isMathSpan[k] = true;
        }
      }
    }
  }

  const tokens: MathToken[] = [];
  let idx = 0;
  while (idx < chunks.length) {
    if (isMathSpan[idx]) {
      const spanStart = chunks[idx].start;
      let spanEnd = chunks[idx].end;
      idx++;
      while (idx < chunks.length && isMathSpan[idx]) {
        spanEnd = chunks[idx].end;
        idx++;
      }
      const expr = line.slice(spanStart, spanEnd).trim();
      if (expr) tokens.push({ type: 'inline-math', content: expr });
    } else {
      const spanStart = chunks[idx].start;
      let spanEnd = chunks[idx].end;
      idx++;
      while (idx < chunks.length && !isMathSpan[idx]) {
        spanEnd = chunks[idx].end;
        idx++;
      }
      tokens.push({ type: 'text', content: line.slice(spanStart, spanEnd) });
    }
  }

  return tokens;
}

/**
 * Extract an optional sub-item label at the start of a line (e.g. "A. ", "B. ", "(i) ", "1. ").
 */
export function splitLineLabelPrefix(line: string): { label: string | null; rest: string } {
  const cleaned = cleanStrayBulletPrefix(line);
  const match = cleaned.match(/^(\s*(?:\([A-Za-z0-9]{1,3}\)|[A-Za-z0-9]{1,3}[\.\)])\s+)(.*)$/);
  if (!match) {
    return { label: null, rest: cleaned };
  }
  return { label: match[1], rest: match[2] };
}

/**
 * Deterministically clean an array of { type, content } segments:
 * - Cleans stray `. A.` / `. B.` prefixes inside text segments.
 * - Runs `sanitizeLatex()` on math segments and repairs broken `\xrightarrow[...]` in text.
 * - Downgrades any "math" segment containing unwrapped English prose into
 *   mixed text + explicit delimited math tokens.
 * - Merges consecutive text segments.
 * - Strips leading question number from the opening text segment.
 */
export function sanitizeSegments(segments: Segment[]): Segment[] {
  const cleaned: Segment[] = [];

  for (const seg of segments) {
    if (!seg.content) continue;

    if (seg.type === 'math') {
      if (hasNaturalEnglishProse(seg.content)) {
        if (hasMathDelimiters(seg.content)) {
          const subTokens = parseDelimitedMath(seg.content);
          for (const t of subTokens) {
            if (t.type === 'text') {
              cleaned.push({ type: 'text', content: cleanStrayBulletsInText(sanitizeLatex(t.content, { wrapUnits: false })) });
            } else if (t.type === 'display-math') {
              cleaned.push({ type: 'math', content: `$$${sanitizeLatex(t.content)}$$` });
            } else {
              cleaned.push({ type: 'math', content: sanitizeLatex(t.content) });
            }
          }
        } else {
          cleaned.push({ type: 'text', content: cleanStrayBulletsInText(sanitizeLatex(seg.content, { wrapUnits: false })) });
        }
      } else {
        cleaned.push({ type: 'math', content: sanitizeLatex(seg.content) });
      }
    } else {
      cleaned.push({ type: 'text', content: cleanStrayBulletsInText(sanitizeLatex(seg.content, { wrapUnits: false })) });
    }
  }

  // Merge adjacent text segments
  const merged: Segment[] = [];
  for (const seg of cleaned) {
    const prev = merged[merged.length - 1];
    if (prev && prev.type === 'text' && seg.type === 'text') {
      prev.content += seg.content;
    } else {
      merged.push({ ...seg });
    }
  }

  // Strip leading question number from the first text segment
  if (merged.length > 0 && merged[0].type === 'text') {
    const stripped = stripLeadingQuestionNumber(merged[0].content);
    if (stripped.length === 0) {
      merged.shift();
    } else {
      merged[0] = { ...merged[0], content: stripped };
    }
  }

  return merged;
}
