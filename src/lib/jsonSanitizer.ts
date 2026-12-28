import { jsonrepair } from 'jsonrepair';

/**
 * Walk character-by-character inside JSON strings and double any single backslash
 * belonging to a LaTeX command (including \frac, \nu, \rho, \theta, \beta, etc.)
 * that could otherwise be misread as a JSON escape sequence or crash JSON.parse.
 */
export function preFixLatex(raw: string): string {
  const VALID_AFTER_SLASH = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u']);
  let out = '';
  let inStr = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    if (!inStr) {
      out += ch;
      if (ch === '"') inStr = true;
      i++;
    } else if (ch === '\\') {
      const nx = raw[i + 1] ?? '';
      if (nx === '"' || nx === '\\') {
        out += ch + nx;
        i += 2;
      } else if (nx === 'u' && /^[0-9a-fA-F]{4}/.test(raw.slice(i + 2, i + 6))) {
        out += raw.slice(i, i + 6);
        i += 6;
      } else if (nx === 'n' || nx === 'r' || nx === 't' || nx === 'b' || nx === 'f' || nx === '/') {
        const afterNext = raw[i + 2] ?? '';
        // If followed immediately by an ASCII letter, treat as LaTeX (\nu, \rho, \theta, \beta, \frac)
        if (/[a-zA-Z]/.test(afterNext)) {
          out += '\\\\' + nx;
        } else {
          out += ch + nx;
        }
        i += 2;
      } else if (!VALID_AFTER_SLASH.has(nx)) {
        out += '\\\\' + nx;
        i += 2;
      } else {
        out += ch;
        i++;
      }
    } else if (ch === '"') {
      out += ch;
      inStr = false;
      i++;
    } else {
      out += ch;
      i++;
    }
  }

  return out;
}

export function stripMarkdownFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

export function safeParseJson<T = unknown>(responseText: string, expectedType: 'array' | 'object' = 'array'): T {
  let cleaned = stripMarkdownFences(responseText);

  if (expectedType === 'array') {
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start !== -1 && end !== -1 && end > start) {
      cleaned = cleaned.slice(start, end + 1);
    }
  } else {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end !== -1 && end > start) {
      cleaned = cleaned.slice(start, end + 1);
    }
  }

  // First try native JSON.parse directly (fast path when structured output is valid)
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Fall through to LaTeX backslash fixing + jsonrepair
  }

  const preFixed = preFixLatex(cleaned);
  try {
    return JSON.parse(preFixed) as T;
  } catch {
    // Fall through to jsonrepair
  }

  const repaired = jsonrepair(preFixed);
  return JSON.parse(repaired) as T;
}
