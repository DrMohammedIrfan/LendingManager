import { describe, expect, it } from 'vitest';
import {
  findPersonByPhone,
  formatPhoneDisplay,
  normalizePhone,
  toAsciiDigits,
  toWhatsAppDigits
} from '../phone';
import {
  buildPersonSummary,
  computeGlobalTotals,
  enrichTransactionsWithRunningBalance,
  formatMoney,
  summarizeCurrencyLedger
} from '../ledger';
import {
  DEFAULT_OVERALL_TEMPLATE_CKB,
  interpolateOverallStatement
} from '../../i18n/translations';
import type { DebtTransaction, Person } from '../../types';

describe('Phone Normalization & Deduplication (Iraqi / Kurdistan)', () => {
  it('converts Kurdish & Eastern Arabic digits to ASCII', () => {
    expect(toAsciiDigits('٠٧٥٠٣٤٢٧١٣٥')).toBe('07503427135');
    expect(toAsciiDigits('۰۷۵۰۳۴۲۷۱۳۵')).toBe('07503427135');
  });

  it('normalizes all variations of the exact same Iraqi mobile number to identical E.164', () => {
    const expected = '+9647503427135';
    expect(normalizePhone('07503427135')).toBe(expected);
    expect(normalizePhone('7503427135')).toBe(expected);
    expect(normalizePhone('0750 342 7135')).toBe(expected);
    expect(normalizePhone('+964 750 342 7135')).toBe(expected);
    expect(normalizePhone('+96407503427135')).toBe(expected);
    expect(normalizePhone('009647503427135')).toBe(expected);
    expect(normalizePhone('٠٧٥٠ ٣٤٢ ٧١٣٥')).toBe(expected);
  });

  it('matches an existing person regardless of spelling or phone1/phone2 SIM slot', () => {
    const mohammed: Person = {
      id: 'p1',
      displayName: 'Mohammed',
      nameAliases: ['mhmd', 'mohammmed'],
      phone1Normalized: '+9647503427135',
      phone2Normalized: '+9647709998877',
      avatarColor: '#2563EB',
      isArchived: false,
      createdAt: 1,
      updatedAt: 1
    };

    expect(findPersonByPhone([mohammed], '07503427135')?.id).toBe('p1');
    expect(findPersonByPhone([mohammed], '750 342 7135')?.id).toBe('p1');
    expect(findPersonByPhone([mohammed], '٠٧٧٠٩٩٩٨٨٧٧')?.id).toBe('p1');
    expect(findPersonByPhone([mohammed], '07501112233')).toBeUndefined();
  });

  it('formats display & WhatsApp digits cleanly', () => {
    expect(formatPhoneDisplay('+9647503427135')).toBe('+964 750 342 7135');
    expect(toWhatsAppDigits('0750 342 7135')).toBe('9647503427135');
  });
});

describe('Unified Single-Person Ledger & Running Balance Math', () => {
  const mohammed: Person = {
    id: 'p1',
    displayName: 'Mohammed',
    nameAliases: ['mhmd', 'mohammmed'],
    phone1Normalized: '+9647503427135',
    phone2Normalized: '',
    avatarColor: '#2563EB',
    dueDate: '2026-12-11',
    isArchived: false,
    createdAt: 1000,
    updatedAt: 3000
  };

  // Reproduces the exact 3 rows from the user's Wise Budget screenshot:
  // 52,000 Lent + 45,000 Lent + 32,000 Borrowed = Net +65,000 owed to user!
  const txs: DebtTransaction[] = [
    {
      id: 't1',
      personId: 'p1',
      type: 'LENT',
      currency: 'IQD',
      amount: 52000,
      txDate: '2026-12-11T10:00:00.000Z',
      note: 'first',
      createdAt: 1000
    },
    {
      id: 't2',
      personId: 'p1',
      type: 'LENT',
      currency: 'IQD',
      amount: 45000,
      txDate: '2026-12-11T11:00:00.000Z',
      note: 'second',
      createdAt: 2000
    },
    {
      id: 't3',
      personId: 'p1',
      type: 'BORROWED',
      currency: 'IQD',
      amount: 32000,
      txDate: '2026-12-11T12:00:00.000Z',
      note: 'third',
      createdAt: 3000
    }
  ];

  it('unifies lent and borrowed entries into one net balance & chronological running balance', () => {
    const summary = summarizeCurrencyLedger(txs, 'IQD');
    expect(summary.totalGiven).toBe(97000);
    expect(summary.totalReceived).toBe(32000);
    expect(summary.netBalance).toBe(65000);

    const enriched = enrichTransactionsWithRunningBalance(txs);
    expect(enriched.map((e) => e.runningBalance)).toEqual([52000, 97000, 65000]);
  });

  it('keeps IQD and USD strictly separated on the same person', () => {
    const mixed: DebtTransaction[] = [
      ...txs,
      {
        id: 't4',
        personId: 'p1',
        type: 'BORROWED',
        currency: 'USD',
        amount: 200,
        txDate: '2026-12-11T13:00:00.000Z',
        note: 'usd borrow',
        createdAt: 4000
      }
    ];
    const personSummary = buildPersonSummary(mohammed, mixed, '2026-12-11');
    expect(personSummary.iqd.netBalance).toBe(65000);
    expect(personSummary.usd.netBalance).toBe(-200);
    expect(personSummary.isOverdue).toBe(true);

    const iqdGlobals = computeGlobalTotals([personSummary], 'IQD');
    expect(iqdGlobals.theyOweMeTotal).toBe(65000);
    expect(iqdGlobals.theyOweMePeopleCount).toBe(1);

    const usdGlobals = computeGlobalTotals([personSummary], 'USD');
    expect(usdGlobals.iOweThemTotal).toBe(200);
    expect(usdGlobals.iOweThemPeopleCount).toBe(1);
  });

  it('formats Sorani Kurdish money & WhatsApp message templates with proper spacing and orthography', () => {
    expect(formatMoney(65000, 'IQD', 'ckb')).toBe('65,000 دینار');
    expect(formatMoney(200, 'USD', 'ckb')).toBe('$200');

    const summary = summarizeCurrencyLedger(txs, 'IQD');
    const msg = interpolateOverallStatement(
      DEFAULT_OVERALL_TEMPLATE_CKB,
      mohammed,
      summary,
      '2026-12-11',
      'ckb'
    );
    expect(msg).toContain('Mohammed');
    expect(msg).toContain('97,000 دینار');
    expect(msg).toContain('32,000 دینار');
    expect(msg).toContain('65,000 دینار');
    expect(msg).toContain('بڕی ماوە');
  });
});
