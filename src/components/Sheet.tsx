import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface SheetProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  closeLabel?: string;
  z?: string;
}

/** iOS-style bottom sheet with safe-area padding, Escape-to-close and scroll-contained body. */
export const Sheet: React.FC<SheetProps> = ({
  title,
  onClose,
  children,
  footer,
  closeLabel = 'Close',
  z = 'z-50'
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div
      className={`fixed inset-0 ${z} flex items-end justify-center bg-slate-950/55`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="w-full max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl bg-white dark:bg-slate-900 shadow-2xl border-t border-slate-200 dark:border-slate-800 animate-[sheetUp_220ms_ease-out]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2">
          <span className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-4 pt-1 pb-2">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="min-w-11 min-h-11 flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
        {footer && (
          <div className="px-4 pt-3 pb-safe border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
            {footer}
          </div>
        )}
        {!footer && <div className="pb-safe" />}
      </div>
    </div>
  );
};

export const Avatar: React.FC<{ name: string; color: string; size?: 'sm' | 'md' | 'lg' }> = ({
  name,
  color,
  size = 'md'
}) => {
  const initial = (name.trim()[0] || '?').toUpperCase();
  const dims = size === 'sm' ? 'w-9 h-9 text-sm' : size === 'lg' ? 'w-14 h-14 text-xl' : 'w-11 h-11 text-base';
  return (
    <span
      aria-hidden="true"
      className={`${dims} shrink-0 rounded-full flex items-center justify-center font-bold text-white`}
      style={{ backgroundColor: color }}
    >
      {initial}
    </span>
  );
};
