import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface SheetProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  closeLabel?: string;
  z?: string;
  fullScreen?: boolean;
}

interface ViewportMetrics {
  height: number;
  offsetTop: number;
  keyboardOpen: boolean;
}

function useVisualViewport(): ViewportMetrics | null {
  const [metrics, setMetrics] = useState<ViewportMetrics | null>(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return null;
    const vv = window.visualViewport;
    return {
      height: vv.height,
      offsetTop: vv.offsetTop,
      keyboardOpen: window.innerHeight - vv.height > 120
    };
  });

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const update = () => {
      const keyboardOpen = window.innerHeight - vv.height > 120;
      setMetrics({
        height: vv.height,
        offsetTop: vv.offsetTop,
        keyboardOpen
      });
      if (!keyboardOpen && window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    };

    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  return metrics;
}

/** iOS-style bottom sheet with visualViewport keyboard handling, safe-area padding & Escape-to-close. */
export const Sheet: React.FC<SheetProps> = ({
  title,
  onClose,
  children,
  footer,
  closeLabel = 'Close',
  z = 'z-50',
  fullScreen = false
}) => {
  const vp = useVisualViewport();
  const bodyRef = useRef<HTMLDivElement>(null);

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

  const keyboardOpen = vp?.keyboardOpen ?? false;
  const overlayStyle: React.CSSProperties | undefined = vp
    ? { top: `${vp.offsetTop}px`, height: `${vp.height}px`, bottom: 'auto' }
    : undefined;

  const handleFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT'
    ) {
      setTimeout(() => {
        target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 120);
    }
  };

  return (
    <div
      className={`fixed inset-x-0 top-0 bottom-0 ${z} flex items-end justify-center bg-slate-950/55`}
      style={overlayStyle}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full max-w-lg flex flex-col bg-white dark:bg-slate-900 shadow-2xl border-t border-slate-200 dark:border-slate-800 animate-[sheetUp_220ms_ease-out] ${
          fullScreen
            ? 'h-full max-h-full rounded-none pt-safe'
            : keyboardOpen
            ? 'max-h-[calc(100%-8px)] rounded-t-2xl'
            : 'max-h-[92%] rounded-t-3xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {!fullScreen && (
          <div className="flex justify-center pt-2 shrink-0">
            <span className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
          </div>
        )}
        <div className="flex items-center justify-between px-4 pt-1 pb-2 shrink-0 border-b border-slate-100/80 dark:border-slate-800/80">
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
        <div
          ref={bodyRef}
          onFocusCapture={handleFocusCapture}
          className="flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-6"
        >
          {children}
        </div>
        {footer && (
          <div
            className={`px-4 pt-3 shrink-0 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 ${
              keyboardOpen ? 'pb-3' : 'pb-safe'
            }`}
          >
            {footer}
          </div>
        )}
        {!footer && !keyboardOpen && <div className="pb-safe shrink-0" />}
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
