import { LocalAttemptState } from './types';

function normalizeRoll(rollNumber: string): string {
  return rollNumber.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

export function getAttemptStorageKey(testId: string, rollNumber: string): string {
  return `cbt_attempt_${testId}_${normalizeRoll(rollNumber)}`;
}

export function loadLocalAttempt(testId: string, rollNumber: string): LocalAttemptState | null {
  if (typeof window === 'undefined' || !testId || !rollNumber.trim()) return null;
  try {
    const raw = window.localStorage.getItem(getAttemptStorageKey(testId, rollNumber));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalAttemptState;
    if (parsed && parsed.testId === testId && typeof parsed.timeRemaining === 'number') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLocalAttempt(state: LocalAttemptState): void {
  if (typeof window === 'undefined' || !state.testId || !state.rollNumber.trim()) return;
  try {
    const key = getAttemptStorageKey(state.testId, state.rollNumber);
    window.localStorage.setItem(
      key,
      JSON.stringify({
        ...state,
        lastSavedAt: Date.now(),
      })
    );
  } catch {
    // Ignore quota errors gracefully
  }
}

export function clearLocalAttempt(testId: string, rollNumber: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getAttemptStorageKey(testId, rollNumber));
  } catch {
    // Ignore
  }
}

export function findLatestAttemptForTest(testId: string): LocalAttemptState | null {
  if (typeof window === 'undefined' || !testId) return null;
  const prefix = `cbt_attempt_${testId}_`;
  let latest: LocalAttemptState | null = null;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(prefix)) {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as LocalAttemptState;
        if (!latest || (parsed.lastSavedAt || 0) > (latest.lastSavedAt || 0)) {
          latest = parsed;
        }
      }
    }
  } catch {
    return null;
  }
  return latest;
}
