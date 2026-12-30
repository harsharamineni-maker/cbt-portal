/**
 * Server-time sync utilities so pre-start countdowns, live remaining timers,
 * and auto-submits never trust the student's local device clock.
 */

export async function fetchServerClockOffset(): Promise<number> {
  const t0 = Date.now();
  try {
    const res = await fetch('/api/time', {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) return 0;
    const data = (await res.json()) as { now?: number };
    const t1 = Date.now();
    if (typeof data.now !== 'number' || !Number.isFinite(data.now)) {
      return 0;
    }
    const rttMidpoint = Math.round((t0 + t1) / 2);
    return data.now - rttMidpoint;
  } catch {
    return 0;
  }
}

export function getSyncedNow(offset: number): number {
  return Date.now() + offset;
}

/**
 * Safely converts a native Firestore Timestamp, serialized `{ seconds, nanoseconds }`,
 * Date, or epoch ms number to epoch milliseconds.
 */
export function timestampToMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'object') {
    const obj = value as {
      toMillis?: () => number;
      seconds?: number;
      nanoseconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      const ns = typeof obj.nanoseconds === 'number' ? obj.nanoseconds : 0;
      return Math.round(obj.seconds * 1000 + ns / 1_000_000);
    }
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function formatCountdown(seconds: number): string {
  const sTotal = Math.max(0, Math.floor(seconds));
  const h = Math.floor(sTotal / 3600);
  const m = Math.floor((sTotal % 3600) / 60);
  const s = sTotal % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatTimeShort(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

export function formatDateShort(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '';
  }
}

export function formatScheduleWindow(startMs: number | null, endMs: number | null): string {
  if (!startMs || !endMs) return 'Flexible · Open anytime';
  const sameDay =
    new Date(startMs).toDateString() === new Date(endMs).toDateString();
  if (sameDay) {
    return `${formatDateShort(startMs)} · ${formatTimeShort(startMs)} – ${formatTimeShort(endMs)}`;
  }
  return `${formatDateShort(startMs)} ${formatTimeShort(startMs)} – ${formatDateShort(endMs)} ${formatTimeShort(endMs)}`;
}

export interface ScheduleBadgeInfo {
  state: 'flexible' | 'upcoming' | 'live' | 'ended';
  label: string;
}

export function getScheduleBadge(
  scheduleMode: 'flexible' | 'scheduled' | undefined,
  startMs: number | null,
  endMs: number | null,
  nowMs: number
): ScheduleBadgeInfo {
  if (scheduleMode !== 'scheduled' || !startMs || !endMs) {
    return { state: 'flexible', label: 'Flexible · Open' };
  }
  if (nowMs < startMs) {
    return {
      state: 'upcoming',
      label: `Upcoming · Starts ${formatDateShort(startMs)} ${formatTimeShort(startMs)}`,
    };
  }
  if (nowMs < endMs) {
    return {
      state: 'live',
      label: `Live Now · Ends ${formatTimeShort(endMs)}`,
    };
  }
  return {
    state: 'ended',
    label: `Ended · ${formatDateShort(endMs)} ${formatTimeShort(endMs)}`,
  };
}
