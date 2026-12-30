'use client';

import React, { useState } from 'react';
import { Timestamp } from 'firebase/firestore';
import { CalendarClock, Loader2, X } from 'lucide-react';
import { ScheduleMode, TestDocument } from '@/lib/types';
import { formatTimeShort, timestampToMillis } from '@/lib/serverTime';

interface ScheduleEditModalProps {
  test: TestDocument;
  onClose: () => void;
  onSave: (input: {
    scheduleMode: ScheduleMode;
    scheduledStart: Timestamp | null;
    scheduledEnd: Timestamp | null;
    durationMinutes: number;
  }) => Promise<void>;
}

function toLocalDateStr(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toLocalTimeStr(ms: number): string {
  const d = new Date(ms);
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

export function ScheduleEditModal({ test, onClose, onSave }: ScheduleEditModalProps) {
  const [mode, setMode] = useState<ScheduleMode>(test.scheduleMode || 'flexible');
  const [dateStr, setDateStr] = useState(() => {
    const startMs = timestampToMillis(test.scheduledStart) ?? Date.now() + 60 * 60 * 1000;
    return toLocalDateStr(startMs);
  });
  const [startTimeStr, setStartTimeStr] = useState(() => {
    const startMs = timestampToMillis(test.scheduledStart) ?? Date.now() + 60 * 60 * 1000;
    return toLocalTimeStr(startMs);
  });
  const [endTimeStr, setEndTimeStr] = useState(() => {
    const startMs = timestampToMillis(test.scheduledStart) ?? Date.now() + 60 * 60 * 1000;
    const endMs =
      timestampToMillis(test.scheduledEnd) ?? startMs + (test.durationMinutes || 180) * 60 * 1000;
    return toLocalTimeStr(endMs);
  });
  const [durationMinutes, setDurationMinutes] = useState(test.durationMinutes || 180);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const parsedStart = dateStr && startTimeStr ? new Date(`${dateStr}T${startTimeStr}:00`) : null;
  const parsedEnd = dateStr && endTimeStr ? new Date(`${dateStr}T${endTimeStr}:00`) : null;
  const computedMins =
    parsedStart && parsedEnd && parsedEnd.getTime() > parsedStart.getTime()
      ? Math.round((parsedEnd.getTime() - parsedStart.getTime()) / 60000)
      : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'scheduled') {
      if (!parsedStart || !parsedEnd || Number.isNaN(parsedStart.getTime()) || Number.isNaN(parsedEnd.getTime())) {
        setError('Please enter a valid exam date, start time, and end time.');
        return;
      }
      if (parsedEnd.getTime() <= parsedStart.getTime()) {
        setError('End time must be after start time.');
        return;
      }
      setSaving(true);
      try {
        await onSave({
          scheduleMode: 'scheduled',
          scheduledStart: Timestamp.fromDate(parsedStart),
          scheduledEnd: Timestamp.fromDate(parsedEnd),
          durationMinutes: Math.max(5, computedMins),
        });
        onClose();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Could not update schedule.');
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      await onSave({
        scheduleMode: 'flexible',
        scheduledStart: null,
        scheduledEnd: null,
        durationMinutes: Math.max(5, durationMinutes),
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update schedule.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F1D3A]/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="inst-card rounded-2xl w-full max-w-md overflow-hidden bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#0F1D3A] text-white px-5 py-4 border-b-2 border-[#C89D46] flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <CalendarClock className="w-4 h-4 text-[#E6C77A] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-semibold text-sm truncate">Edit Exam Schedule</h2>
              <p className="text-[11px] text-white/70 truncate">{test.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <p className="text-xs text-[#BE123C] bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F3EFE6] border border-[#E5DFD3] text-xs font-semibold">
            <button
              type="button"
              onClick={() => setMode('flexible')}
              className={`py-2 rounded-md transition-colors cursor-pointer ${
                mode === 'flexible'
                  ? 'bg-[#0F1D3A] text-white'
                  : 'text-[#525B70] hover:text-[#0F1D3A]'
              }`}
            >
              Flexible (Anytime)
            </button>
            <button
              type="button"
              onClick={() => setMode('scheduled')}
              className={`py-2 rounded-md transition-colors cursor-pointer ${
                mode === 'scheduled'
                  ? 'bg-[#0F1D3A] text-white'
                  : 'text-[#525B70] hover:text-[#0F1D3A]'
              }`}
            >
              Scheduled Slot
            </button>
          </div>

          {mode === 'scheduled' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setStartTimeStr('09:00');
                    setEndTimeStr('12:00');
                  }}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-[#E5DFD3] bg-[#FAF8F4] hover:border-[#0F1D3A] cursor-pointer"
                >
                  9 AM – 12 PM (Shift 1)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStartTimeStr('15:00');
                    setEndTimeStr('18:00');
                  }}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-[#E5DFD3] bg-[#FAF8F4] hover:border-[#0F1D3A] cursor-pointer"
                >
                  3 PM – 6 PM (Shift 2)
                </button>
              </div>

              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#525B70] mb-1">
                  Exam Date
                </label>
                <input
                  type="date"
                  required
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                  className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#525B70] mb-1">
                    Start Time
                  </label>
                  <input
                    type="time"
                    required
                    value={startTimeStr}
                    onChange={(e) => setStartTimeStr(e.target.value)}
                    className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#525B70] mb-1">
                    End Time
                  </label>
                  <input
                    type="time"
                    required
                    value={endTimeStr}
                    onChange={(e) => setEndTimeStr(e.target.value)}
                    className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
                  />
                </div>
              </div>

              {computedMins > 0 && parsedStart && parsedEnd && (
                <p className="text-[11px] bg-[#FBF6EA] border border-[#C89D46]/45 text-[#0F1D3A] rounded-lg px-3 py-2 leading-relaxed">
                  Window duration: <strong>{computedMins} mins</strong>. Questions lock until{' '}
                  <strong>{formatTimeShort(parsedStart.getTime())}</strong> and close at{' '}
                  <strong>{formatTimeShort(parsedEnd.getTime())}</strong>.
                </p>
              )}
            </div>
          ) : (
            <div>
              <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#525B70] mb-1">
                Attempt Duration (minutes)
              </label>
              <input
                type="number"
                min={5}
                max={360}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Math.max(5, Number(e.target.value) || 60))}
                className="w-full bg-[#FAF8F4] focus:bg-white border border-[#E5DFD3] focus:border-[#0F1D3A] rounded-lg px-3 py-2 text-sm font-mono text-[#0F1D3A]"
              />
              <p className="text-[11px] text-[#525B70] mt-1.5">
                Students can start anytime and receive their full {durationMinutes}-minute timer.
              </p>
            </div>
          )}

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="inst-outline-btn flex-1 py-2.5 rounded-lg text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inst-navy-btn flex-1 py-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save Schedule
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
