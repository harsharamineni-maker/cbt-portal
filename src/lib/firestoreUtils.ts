import { Timestamp } from 'firebase/firestore';

/**
 * Recursively strips `undefined` values from objects/arrays before writing to
 * Firestore, while preserving Firestore `Timestamp` and JS `Date` instances intact.
 */
export function stripUndefined<T>(input: T): T {
  if (input === null || input === undefined) {
    return input;
  }
  if (input instanceof Timestamp || input instanceof Date) {
    return input;
  }
  if (Array.isArray(input)) {
    return input
      .filter((item) => item !== undefined)
      .map((item) => stripUndefined(item)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return input;
}
