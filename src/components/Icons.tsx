import React from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import type { ColorSemanticMode } from '../types';

export function WhatsAppIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12.031 2c-5.516 0-9.999 4.486-9.999 10.002 0 1.766.461 3.491 1.337 5.012L2 22l5.129-1.345a9.956 9.956 0 0 0 4.899 1.288h.004c5.515 0 9.998-4.486 9.998-10.002 0-2.673-1.04-5.185-2.929-7.074A9.936 9.936 0 0 0 12.031 2Zm5.82 14.298c-.246.694-1.434 1.326-1.997 1.41-.513.077-1.163.109-1.878-.118-.434-.138-.99-.322-1.703-.63-2.996-1.294-4.953-4.312-5.103-4.512-.149-.2-1.218-1.621-1.218-3.092 0-1.471.771-2.194 1.045-2.493.274-.3.597-.375.797-.375.199 0 .398.002.573.01.184.009.43-.07.673.514.249.599.846 2.07.921 2.22.075.15.125.324.025.524-.1.2-.15.324-.299.499-.149.175-.314.39-.448.524-.15.149-.305.311-.131.61.174.3.773 1.276 1.66 2.067 1.141 1.017 2.102 1.332 2.401 1.482.299.15.473.125.648-.075.174-.2.747-.873.946-1.172.199-.3.398-.25.672-.15.274.1 1.743.823 2.041.973.299.15.498.224.573.349.075.125.075.723-.171 1.417Z" />
    </svg>
  );
}

/**
 * Returns semantic Tailwind classes & directional icon for a net balance so color is never the sole indicator.
 * netBalance > 0 => Person owes me
 * netBalance < 0 => I owe person
 * netBalance === 0 => Settled
 */
export function getBalanceSemantics(
  netBalance: number,
  colorMode: ColorSemanticMode = 'asset_green'
) {
  if (netBalance === 0) {
    return {
      textClass: 'text-slate-600 dark:text-slate-300',
      bgClass: 'bg-slate-100 dark:bg-slate-800',
      borderClass: 'border-slate-200 dark:border-slate-700',
      dotClass: 'bg-slate-400',
      Icon: CheckCircle2
    };
  }

  const isPositiveForColor =
    colorMode === 'asset_green' ? netBalance > 0 : netBalance < 0;

  if (isPositiveForColor) {
    return {
      textClass: 'text-emerald-700 dark:text-emerald-400',
      bgClass: 'bg-emerald-50 dark:bg-emerald-950/50',
      borderClass: 'border-emerald-200 dark:border-emerald-800/70',
      dotClass: 'bg-emerald-500',
      Icon: netBalance > 0 ? ArrowUpRight : ArrowDownLeft
    };
  }

  return {
    textClass: 'text-rose-700 dark:text-rose-400',
    bgClass: 'bg-rose-50 dark:bg-rose-950/50',
    borderClass: 'border-rose-200 dark:border-rose-800/70',
    dotClass: 'bg-rose-500',
    Icon: netBalance > 0 ? ArrowUpRight : ArrowDownLeft
  };
}
