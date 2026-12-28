'use client';

import React from 'react';
import { Delete } from 'lucide-react';

interface NumericKeypadProps {
  value: string;
  onChange: (next: string) => void;
  fontScale?: number;
}

/**
 * Validates numeric input for JEE Main numerical value questions:
 * - Allows optional leading '-'
 * - Allows digits 0-9
 * - Allows at most one decimal point '.'
 * - Caps length at 14 characters to stay realistic
 */
export function sanitizeNumericInput(raw: string): string {
  let cleaned = raw.replace(/[^\d.-]/g, '');
  if (!cleaned) return '';

  const isNeg = cleaned.startsWith('-');
  cleaned = cleaned.replace(/-/g, '');

  const dotIdx = cleaned.indexOf('.');
  if (dotIdx !== -1) {
    cleaned = cleaned.slice(0, dotIdx + 1) + cleaned.slice(dotIdx + 1).replace(/\./g, '');
  }

  const out = (isNeg ? '-' : '') + cleaned;
  return out.slice(0, 14);
}

export function NumericKeypad({ value, onChange, fontScale = 1 }: NumericKeypadProps) {
  const appendChar = (char: string) => {
    if (char === '.') {
      if (value.includes('.')) return;
      onChange(sanitizeNumericInput(value === '' || value === '-' ? `${value}0.` : `${value}.`));
      return;
    }
    onChange(sanitizeNumericInput(value + char));
  };

  const toggleSign = () => {
    if (!value) {
      onChange('-');
      return;
    }
    if (value.startsWith('-')) {
      onChange(value.slice(1));
    } else {
      onChange(sanitizeNumericInput('-' + value));
    }
  };

  const handleBackspace = () => {
    if (!value) return;
    onChange(value.slice(0, -1));
  };

  const handleClear = () => {
    onChange('');
  };

  const handleKeyboardChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange(sanitizeNumericInput(e.target.value));
  };

  const btnBase =
    'h-11 rounded border border-slate-300 bg-gradient-to-b from-white to-slate-100 hover:from-slate-50 hover:to-slate-200 active:from-slate-200 active:to-slate-300 text-slate-900 font-bold text-base shadow-xs select-none transition-colors flex items-center justify-center cursor-pointer';

  return (
    <div className="max-w-xs w-full select-none">
      <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wide">
        Enter Numerical Value
      </label>

      {/* Keyboard-synced input box */}
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={handleKeyboardChange}
        placeholder="0"
        aria-label="Numerical answer input"
        style={{ fontSize: `${Math.round(18 * fontScale)}px` }}
        className="w-full mb-3 px-3.5 py-2.5 bg-white border-2 border-slate-400 focus:border-[#2563eb] rounded font-mono font-bold text-slate-900 tracking-wider focus:outline-none shadow-inner"
      />

      {/* Authentic TCS iON Keypad Frame */}
      <div className="bg-[#e2e8f0] border border-slate-300 rounded-md p-2.5 space-y-2 shadow-xs">
        <div className="grid grid-cols-3 gap-2">
          {['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => appendChar(digit)}
              className={btnBase}
            >
              {digit}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => appendChar('0')} className={btnBase}>
            0
          </button>
          <button type="button" onClick={() => appendChar('.')} className={btnBase}>
            .
          </button>
          <button
            type="button"
            onClick={toggleSign}
            className={`${btnBase} text-slate-800`}
            title="Toggle negative sign"
          >
            − / +
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <button
            type="button"
            onClick={handleBackspace}
            className="h-10 rounded border border-slate-300 bg-white hover:bg-slate-100 active:bg-slate-200 text-slate-800 font-semibold text-xs flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Delete className="w-4 h-4" />
            Backspace
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="h-10 rounded border border-rose-200 bg-white hover:bg-rose-50 active:bg-rose-100 text-rose-700 font-semibold text-xs flex items-center justify-center shadow-xs cursor-pointer"
          >
            Clear All
          </button>
        </div>

        <p className="text-[11px] text-slate-600 text-center pt-0.5">
          Use your keyboard or the on-screen keypad above.
        </p>
      </div>
    </div>
  );
}
