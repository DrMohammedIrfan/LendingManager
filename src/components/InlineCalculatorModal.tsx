import React, { useState } from 'react';
import { Delete, X, Check } from 'lucide-react';
import type { LanguageCode } from '../types';
import { UI_STRINGS } from '../i18n/translations';
import { toAsciiDigits } from '../lib/phone';

interface InlineCalculatorModalProps {
  initialValue: string;
  lang: LanguageCode;
  onApply: (numericValue: number) => void;
  onClose: () => void;
}

function safeEvaluate(expr: string): number | null {
  const cleaned = toAsciiDigits(expr)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/,/g, '')
    .replace(/[^0-9+\-*/.()]/g, '');

  if (!cleaned) return 0;
  // Trim trailing operators
  const trimmed = cleaned.replace(/[+\-*/.]+$/, '');
  if (!trimmed) return 0;

  try {
    // Safe arithmetic-only evaluation (regex above strips everything except digits & +-*/.())
    const result = Function(`"use strict"; return (${trimmed});`)();
    if (typeof result === 'number' && Number.isFinite(result) && result >= 0) {
      return Math.round(result * 100) / 100;
    }
    return null;
  } catch {
    return null;
  }
}

export const InlineCalculatorModal: React.FC<InlineCalculatorModalProps> = ({
  initialValue,
  lang,
  onApply,
  onClose
}) => {
  const t = UI_STRINGS[lang];
  const cleanStart = toAsciiDigits(initialValue).replace(/,/g, '').trim();
  const [expr, setExpr] = useState<string>(cleanStart && cleanStart !== '0' ? cleanStart : '');

  const preview = safeEvaluate(expr);

  const append = (token: string) => {
    setExpr((prev) => {
      if (!prev && ['+', '*', '/', '000'].includes(token)) return prev;
      if (['+', '-', '*', '/'].includes(token) && /[+\-*/]$/.test(prev)) {
        return prev.slice(0, -1) + token;
      }
      return prev + token;
    });
  };

  const handleEqual = () => {
    if (preview !== null) {
      setExpr(String(preview));
    }
  };

  const handleApply = () => {
    const val = safeEvaluate(expr);
    if (val !== null && val > 0) {
      onApply(val);
    } else {
      onClose();
    }
  };

  const keys = [
    { label: 'C', action: () => setExpr(''), tone: 'muted' },
    { label: '÷', action: () => append('/'), tone: 'op' },
    { label: '×', action: () => append('*'), tone: 'op' },
    {
      label: 'backspace',
      action: () => setExpr((p) => p.slice(0, -1)),
      tone: 'muted'
    },
    { label: '7', action: () => append('7'), tone: 'num' },
    { label: '8', action: () => append('8'), tone: 'num' },
    { label: '9', action: () => append('9'), tone: 'num' },
    { label: '−', action: () => append('-'), tone: 'op' },
    { label: '4', action: () => append('4'), tone: 'num' },
    { label: '5', action: () => append('5'), tone: 'num' },
    { label: '6', action: () => append('6'), tone: 'num' },
    { label: '+', action: () => append('+'), tone: 'op' },
    { label: '1', action: () => append('1'), tone: 'num' },
    { label: '2', action: () => append('2'), tone: 'num' },
    { label: '3', action: () => append('3'), tone: 'num' },
    { label: '=', action: handleEqual, tone: 'eq' },
    { label: '0', action: () => append('0'), tone: 'num' },
    { label: '000', action: () => append('000'), tone: 'num-accent' },
    { label: '.', action: () => append('.'), tone: 'num' }
  ];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/60 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t.calculatorTitle}
    >
      <div
        className="w-full max-w-md rounded-t-3xl bg-white dark:bg-slate-900 p-4 pb-safe shadow-2xl border-t border-slate-200 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {t.calculatorTitle}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancelBtn}
            className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          dir="ltr"
          className="rounded-2xl bg-slate-100 dark:bg-slate-950 p-4 mb-3 text-right border border-slate-200/80 dark:border-slate-800"
        >
          <div className="text-sm text-slate-500 dark:text-slate-400 min-h-5 truncate tabular-nums">
            {expr ? expr.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ') : '0'}
          </div>
          <div className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
            {preview !== null ? preview.toLocaleString('en-US') : '—'}
          </div>
        </div>

        <div dir="ltr" className="grid grid-cols-4 gap-2">
          {keys.map((k, idx) => (
            <button
              key={idx}
              type="button"
              onClick={k.action}
              className={`min-h-13 rounded-2xl text-lg font-bold flex items-center justify-center transition-colors cursor-pointer active:opacity-80 ${
                k.label === '0' ? 'col-span-2' : ''
              } ${
                k.tone === 'op'
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : k.tone === 'eq'
                  ? 'bg-blue-600 text-white'
                  : k.tone === 'muted'
                  ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  : k.tone === 'num-accent'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-base'
                  : 'bg-slate-100 dark:bg-slate-800/70 text-slate-900 dark:text-white'
              }`}
            >
              {k.label === 'backspace' ? <Delete className="w-5 h-5" /> : k.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleApply}
          className="mt-3 w-full min-h-13 rounded-2xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold text-base flex items-center justify-center gap-2 shadow-md cursor-pointer transition-colors"
        >
          <Check className="w-5 h-5" aria-hidden="true" />
          <span>
            {t.calcUseValue}{' '}
            {preview ? `(${preview.toLocaleString('en-US')})` : ''}
          </span>
        </button>
      </div>
    </div>
  );
};
