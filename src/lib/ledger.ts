import type {
  CurrencyCode,
  CurrencyLedgerSummary,
  DebtTransaction,
  EnrichedTransaction,
  LanguageCode,
  Person,
  PersonWithSummary,
  TransactionType
} from '../types';

/**
 * Signed change to what the person owes me:
 * - LENT:          +amount (they owe me more)
 * - PAID_BACK:     +amount (I paid back what I owed them -> reduces negative balance toward 0)
 * - RECEIVED_BACK: -amount (they paid me back -> reduces positive balance toward 0)
 * - BORROWED:      -amount (I borrowed from them -> increases what I owe them)
 */
export function getSignedDelta(type: TransactionType, amount: number): number {
  const clean = Math.abs(Number(amount) || 0);
  if (type === 'LENT' || type === 'PAID_BACK') {
    return clean;
  }
  return -clean;
}

/**
 * Sorts transactions chronologically (oldest -> newest) to compute running balances,
 * breaking ties deterministically by createdAt and id.
 */
export function sortTransactionsChronologically(txs: DebtTransaction[]): DebtTransaction[] {
  return [...txs].sort((a, b) => {
    const tA = new Date(a.txDate).getTime() || 0;
    const tB = new Date(b.txDate).getTime() || 0;
    if (tA !== tB) return tA - tB;
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Computes running balance per currency across a person's chronological transactions.
 */
export function enrichTransactionsWithRunningBalance(
  txs: DebtTransaction[]
): EnrichedTransaction[] {
  const sorted = sortTransactionsChronologically(txs);
  const runningByCurrency: Record<CurrencyCode, number> = {
    IQD: 0,
    USD: 0
  };

  return sorted.map((tx) => {
    const signedDelta = getSignedDelta(tx.type, tx.amount);
    runningByCurrency[tx.currency] = roundMoney(
      runningByCurrency[tx.currency] + signedDelta,
      tx.currency
    );
    return {
      ...tx,
      signedDelta,
      runningBalance: runningByCurrency[tx.currency]
    };
  });
}

export function roundMoney(value: number, currency: CurrencyCode): number {
  if (currency === 'IQD') {
    return Math.round(value);
  }
  return Math.round(value * 100) / 100;
}

export function summarizeCurrencyLedger(
  txs: DebtTransaction[],
  currency: CurrencyCode
): CurrencyLedgerSummary {
  let totalLentPrincipal = 0;
  let totalReceivedBack = 0;
  let totalBorrowedPrincipal = 0;
  let totalPaidBack = 0;
  let netBalance = 0;
  let transactionCount = 0;

  for (const tx of txs) {
    if (tx.currency !== currency) continue;
    transactionCount += 1;
    const amt = Math.abs(Number(tx.amount) || 0);
    if (tx.type === 'LENT') totalLentPrincipal += amt;
    else if (tx.type === 'RECEIVED_BACK') totalReceivedBack += amt;
    else if (tx.type === 'BORROWED') totalBorrowedPrincipal += amt;
    else if (tx.type === 'PAID_BACK') totalPaidBack += amt;

    netBalance += getSignedDelta(tx.type, amt);
  }

  return {
    currency,
    totalGiven: roundMoney(totalLentPrincipal + totalPaidBack, currency),
    totalReceived: roundMoney(totalBorrowedPrincipal + totalReceivedBack, currency),
    totalLentPrincipal: roundMoney(totalLentPrincipal, currency),
    totalReceivedBack: roundMoney(totalReceivedBack, currency),
    totalBorrowedPrincipal: roundMoney(totalBorrowedPrincipal, currency),
    totalPaidBack: roundMoney(totalPaidBack, currency),
    netBalance: roundMoney(netBalance, currency),
    transactionCount
  };
}

/**
 * Returns local YYYY-MM-DD string for today (or a given Date).
 */
export function toLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Evaluates whether a due date is due today or past due, ONLY if the person still has a non-zero balance.
 */
export function isDueOrOverdue(
  dueDate: string | undefined,
  hasOpenBalance: boolean,
  todayStr: string = toLocalDateString()
): boolean {
  if (!hasOpenBalance || !dueDate) return false;
  return dueDate <= todayStr;
}

export function buildPersonSummary(
  person: Person,
  personTxs: DebtTransaction[],
  todayStr: string = toLocalDateString()
): PersonWithSummary {
  const iqd = summarizeCurrencyLedger(personTxs, 'IQD');
  const usd = summarizeCurrencyLedger(personTxs, 'USD');

  let lastActivityAt = person.updatedAt || person.createdAt;
  let latestTxDueDate: string | undefined;
  let lastActorTs = person.updatedAt || person.createdAt || 0;
  let lastActivityByName = person.updatedByName || person.createdByName || undefined;
  let lastActivityWasEdit = false;

  const sorted = sortTransactionsChronologically(personTxs);
  for (const tx of sorted) {
    const ts = new Date(tx.txDate).getTime() || tx.createdAt;
    if (ts > lastActivityAt) lastActivityAt = ts;
    if (tx.dueDate) latestTxDueDate = tx.dueDate;

    const actorTs = tx.updatedAt || tx.createdAt || ts || 0;
    const wasEdit = Boolean(tx.editCount && tx.editCount > 0);
    const actorName = (wasEdit ? tx.updatedByName : tx.createdByName) || tx.updatedByName || tx.createdByName;
    if (actorName && actorTs >= lastActorTs) {
      lastActorTs = actorTs;
      lastActivityByName = actorName;
      lastActivityWasEdit = wasEdit;
    }
  }

  const effectiveDueDate = person.dueDate || latestTxDueDate;
  const hasOpenBalance = iqd.netBalance !== 0 || usd.netBalance !== 0;

  return {
    person,
    iqd,
    usd,
    totalTransactions: personTxs.length,
    lastActivityAt,
    effectiveDueDate,
    isOverdue: isDueOrOverdue(effectiveDueDate, hasOpenBalance, todayStr),
    isCreditLimitExceededIQD: Boolean(
      person.creditLimitIQD &&
        person.creditLimitIQD > 0 &&
        Math.abs(iqd.netBalance) > person.creditLimitIQD
    ),
    isCreditLimitExceededUSD: Boolean(
      person.creditLimitUSD &&
        person.creditLimitUSD > 0 &&
        Math.abs(usd.netBalance) > person.creditLimitUSD
    ),
    lastActivityByName,
    lastActivityWasEdit
  };
}

export interface GlobalPortfolioTotals {
  currency: CurrencyCode;
  theyOweMeTotal: number;
  theyOweMePeopleCount: number;
  iOweThemTotal: number;
  iOweThemPeopleCount: number;
  netOverall: number;
}

export function computeGlobalTotals(
  summaries: PersonWithSummary[],
  currency: CurrencyCode
): GlobalPortfolioTotals {
  let theyOweMeTotal = 0;
  let theyOweMePeopleCount = 0;
  let iOweThemTotal = 0;
  let iOweThemPeopleCount = 0;

  for (const s of summaries) {
    if (s.person.isArchived) continue;
    const bal = currency === 'IQD' ? s.iqd.netBalance : s.usd.netBalance;
    if (bal > 0) {
      theyOweMeTotal += bal;
      theyOweMePeopleCount += 1;
    } else if (bal < 0) {
      iOweThemTotal += Math.abs(bal);
      iOweThemPeopleCount += 1;
    }
  }

  return {
    currency,
    theyOweMeTotal: roundMoney(theyOweMeTotal, currency),
    theyOweMePeopleCount,
    iOweThemTotal: roundMoney(iOweThemTotal, currency),
    iOweThemPeopleCount,
    netOverall: roundMoney(theyOweMeTotal - iOweThemTotal, currency)
  };
}

/**
 * Formats numbers cleanly with comma thousands separators and currency label.
 * Always keeps proper spacing (fixing Wise Budget's '32,000دینار' bug).
 */
export function formatMoney(
  amount: number,
  currency: CurrencyCode,
  lang: LanguageCode = 'ckb',
  showPositiveSign = false
): string {
  const abs = Math.abs(roundMoney(amount, currency));
  const formatted =
    currency === 'USD'
      ? abs.toLocaleString('en-US', {
          minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
          maximumFractionDigits: 2
        })
      : abs.toLocaleString('en-US', { maximumFractionDigits: 0 });

  const sign = amount < 0 ? '-' : showPositiveSign && amount > 0 ? '+' : '';

  if (currency === 'USD') {
    return `${sign}$${formatted}`;
  }
  const unit = lang === 'ckb' ? 'دینار' : 'IQD';
  return `${sign}${formatted} ${unit}`;
}

export function formatNumberOnly(amount: number, currency: CurrencyCode = 'IQD'): string {
  const abs = Math.abs(roundMoney(amount, currency));
  return currency === 'USD'
    ? abs.toLocaleString('en-US', {
        minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2
      })
    : abs.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

const KURDISH_WEEKDAYS = [
  'یەکشەممە', // Sunday (0)
  'دووشەممە',
  'سێشەممە',
  'چوارشەممە',
  'پێنجشەممە',
  'هەینی',
  'شەممە'
];

const ENGLISH_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatTxDateTime(isoString: string, lang: LanguageCode): {
  dateStr: string;
  timeStr: string;
  weekday: string;
} {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) {
    return { dateStr: isoString.slice(0, 10), timeStr: '', weekday: '' };
  }
  const dateStr = toLocalDateString(d);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const weekday =
    lang === 'ckb' ? KURDISH_WEEKDAYS[d.getDay()] : ENGLISH_WEEKDAYS[d.getDay()];
  return { dateStr, timeStr: `${hh}:${mm}`, weekday };
}
