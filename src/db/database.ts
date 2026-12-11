import Dexie, { type Table } from 'dexie';
import {
  AVATAR_COLORS,
  type AppSettings,
  type CurrencyCode,
  type DebtTransaction,
  type MessageTemplateConfig,
  type Person,
  type TransactionType
} from '../types';
import { findPersonByPhone, normalizePhone } from '../lib/phone';
import { summarizeCurrencyLedger, toLocalDateString } from '../lib/ledger';
import {
  DEFAULT_OVERALL_TEMPLATE_CKB,
  DEFAULT_SINGLE_TX_TEMPLATE_CKB
} from '../i18n/translations';

export class LendingDatabase extends Dexie {
  persons!: Table<Person, string>;
  transactions!: Table<DebtTransaction, string>;
  templates!: Table<MessageTemplateConfig, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('LendingManagerLocalDB');
    this.version(1).stores({
      persons: 'id, phone1Normalized, phone2Normalized, displayName, updatedAt, isArchived',
      transactions: 'id, personId, currency, type, txDate, createdAt',
      templates: 'id',
      settings: 'id'
    });
  }
}

export const db = new LendingDatabase();

export function createId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'app_settings',
  language: 'ckb',
  primaryCurrency: 'IQD',
  theme: 'light',
  colorMode: 'asset_green'
};

export async function ensureInitialized(): Promise<void> {
  const existingSettings = await db.settings.get('app_settings');
  if (!existingSettings) {
    await db.settings.put(DEFAULT_SETTINGS);
  }
  const overallTpl = await db.templates.get('OVERALL_STATEMENT');
  if (!overallTpl) {
    await db.templates.put(DEFAULT_OVERALL_TEMPLATE_CKB);
  }
  const singleTpl = await db.templates.get('SINGLE_TX_RECEIPT');
  if (!singleTpl) {
    await db.templates.put(DEFAULT_SINGLE_TX_TEMPLATE_CKB);
  }
  // Request persistent IndexedDB storage so iOS/browsers never evict local data
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    try {
      await navigator.storage.persist();
    } catch {
      // Ignore if unsupported
    }
  }
}

export interface AddEntryInput {
  /** Pass existingPersonId when picking from Tab 1 (Existing People) or Person Detail */
  existingPersonId?: string;
  /** Used when creating from Tab 2 (New Person) — still deduplicated by normalized phone! */
  newPerson?: {
    displayName: string;
    rawPhone1: string;
    rawPhone2?: string;
    countryCode1?: string;
    countryCode2?: string;
    allowNoPhone?: boolean;
    creditLimitIQD?: number;
    creditLimitUSD?: number;
    updateExistingDisplayName?: boolean;
  };
  type: TransactionType;
  currency: CurrencyCode;
  amount: number;
  txDateIso: string;
  dueDate?: string;
  note?: string;
  colorTag?: string;
  receiptImage?: string;
}

/**
 * Core write operation: guarantees that two entries with the same normalized phone number
 * ALWAYS land on the exact same unified Person record (never creating duplicate cards).
 */
export async function recordTransactionEntry(
  input: AddEntryInput
): Promise<{ person: Person; transaction: DebtTransaction; matchedExistingByPhone: boolean }> {
  const now = Date.now();

  return db.transaction('rw', db.persons, db.transactions, async () => {
    let targetPerson: Person | undefined;
    let matchedExistingByPhone = false;

    if (input.existingPersonId) {
      targetPerson = await db.persons.get(input.existingPersonId);
      if (!targetPerson) {
        throw new Error('Selected person not found');
      }
    } else if (input.newPerson) {
      const allPersons = await db.persons.toArray();
      const norm1 = input.newPerson.allowNoPhone
        ? ''
        : normalizePhone(input.newPerson.rawPhone1, input.newPerson.countryCode1 || '964');
      const norm2 = input.newPerson.rawPhone2
        ? normalizePhone(input.newPerson.rawPhone2, input.newPerson.countryCode2 || '964')
        : '';

      const existingMatch =
        (norm1 && findPersonByPhone(allPersons, norm1, '964')) ||
        (norm2 && findPersonByPhone(allPersons, norm2, '964'));

      const cleanName = input.newPerson.displayName.trim() || norm1 || 'کەسی بێ ناو';

      if (existingMatch) {
        matchedExistingByPhone = true;
        const aliases = new Set(existingMatch.nameAliases || []);
        if (
          cleanName &&
          cleanName.toLowerCase() !== existingMatch.displayName.toLowerCase()
        ) {
          if (input.newPerson.updateExistingDisplayName) {
            aliases.add(existingMatch.displayName);
            existingMatch.displayName = cleanName;
          } else {
            aliases.add(cleanName);
          }
        }
        if (!existingMatch.phone2Normalized && norm2 && norm2 !== existingMatch.phone1Normalized) {
          existingMatch.phone2Normalized = norm2;
        }
        if (input.newPerson.creditLimitIQD !== undefined && input.newPerson.creditLimitIQD > 0) {
          existingMatch.creditLimitIQD = input.newPerson.creditLimitIQD;
        }
        if (input.newPerson.creditLimitUSD !== undefined && input.newPerson.creditLimitUSD > 0) {
          existingMatch.creditLimitUSD = input.newPerson.creditLimitUSD;
        }
        existingMatch.nameAliases = Array.from(aliases);
        targetPerson = existingMatch;
      } else {
        targetPerson = {
          id: createId(),
          displayName: cleanName,
          nameAliases: [],
          phone1Normalized: norm1,
          phone2Normalized: norm2 && norm2 !== norm1 ? norm2 : '',
          avatarColor: pickAvatarColor(norm1 || cleanName),
          creditLimitIQD: input.newPerson.creditLimitIQD,
          creditLimitUSD: input.newPerson.creditLimitUSD,
          dueDate: input.dueDate,
          isArchived: false,
          createdAt: now,
          updatedAt: now
        };
      }
    } else {
      throw new Error('Either existingPersonId or newPerson is required');
    }

    // Update person's active dueDate if supplied, and unarchive if archived
    if (input.dueDate !== undefined) {
      targetPerson.dueDate = input.dueDate || undefined;
    }
    targetPerson.isArchived = false;
    targetPerson.updatedAt = now;

    await db.persons.put(targetPerson);

    const tx: DebtTransaction = {
      id: createId(),
      personId: targetPerson.id,
      type: input.type,
      currency: input.currency,
      amount: Math.abs(Number(input.amount)),
      txDate: input.txDateIso,
      dueDate: input.dueDate || undefined,
      note: (input.note || '').trim(),
      colorTag: input.colorTag,
      receiptImage: input.receiptImage,
      createdAt: now
    };

    await db.transactions.put(tx);
    return { person: targetPerson, transaction: tx, matchedExistingByPhone };
  });
}

/**
 * Creates an exact offsetting repayment transaction to bring a person's balance in `currency` to 0.
 */
export async function settlePersonBalance(
  personId: string,
  currency: CurrencyCode,
  note = ''
): Promise<DebtTransaction | null> {
  return db.transaction('rw', db.persons, db.transactions, async () => {
    const person = await db.persons.get(personId);
    if (!person) return null;

    const txs = await db.transactions.where('personId').equals(personId).toArray();
    const summary = summarizeCurrencyLedger(txs, currency);
    if (summary.netBalance === 0) return null;

    const settleType: TransactionType =
      summary.netBalance > 0 ? 'RECEIVED_BACK' : 'PAID_BACK';
    const settleAmount = Math.abs(summary.netBalance);
    const now = Date.now();

    const tx: DebtTransaction = {
      id: createId(),
      personId,
      type: settleType,
      currency,
      amount: settleAmount,
      txDate: new Date().toISOString(),
      note: note.trim(),
      createdAt: now
    };

    await db.transactions.put(tx);

    // Check if ALL currencies are now settled; if so, clear overdue dueDate
    const otherCurrency: CurrencyCode = currency === 'IQD' ? 'USD' : 'IQD';
    const otherSummary = summarizeCurrencyLedger(txs, otherCurrency);
    if (otherSummary.netBalance === 0) {
      person.dueDate = undefined;
    }
    person.updatedAt = now;
    await db.persons.put(person);

    return tx;
  });
}

/**
 * Merges `sourcePersonId` into `targetPersonId` (moving all transactions & aliases cleanly).
 */
export async function mergePersonRecords(
  sourcePersonId: string,
  targetPersonId: string
): Promise<void> {
  if (sourcePersonId === targetPersonId) return;

  await db.transaction('rw', db.persons, db.transactions, async () => {
    const source = await db.persons.get(sourcePersonId);
    const target = await db.persons.get(targetPersonId);
    if (!source || !target) return;

    const sourceTxs = await db.transactions.where('personId').equals(sourcePersonId).toArray();
    for (const tx of sourceTxs) {
      await db.transactions.update(tx.id, { personId: targetPersonId });
    }

    const aliases = new Set([...(target.nameAliases || []), ...(source.nameAliases || [])]);
    if (source.displayName.toLowerCase() !== target.displayName.toLowerCase()) {
      aliases.add(source.displayName);
    }

    if (!target.phone1Normalized && source.phone1Normalized) {
      target.phone1Normalized = source.phone1Normalized;
    } else if (
      !target.phone2Normalized &&
      source.phone1Normalized &&
      source.phone1Normalized !== target.phone1Normalized
    ) {
      target.phone2Normalized = source.phone1Normalized;
    }

    target.nameAliases = Array.from(aliases);
    target.updatedAt = Date.now();

    await db.persons.put(target);
    await db.persons.delete(sourcePersonId);
  });
}

export interface BackupPayloadV1 {
  app: 'LendingManager';
  version: 1;
  exportedAt: string;
  persons: Person[];
  transactions: DebtTransaction[];
  templates: MessageTemplateConfig[];
  settings?: AppSettings;
}

export async function exportFullBackupJson(): Promise<string> {
  const [persons, transactions, templates, settings] = await Promise.all([
    db.persons.toArray(),
    db.transactions.toArray(),
    db.templates.toArray(),
    db.settings.get('app_settings')
  ]);

  const now = Date.now();
  await db.settings.update('app_settings', { lastBackupAt: now });

  const payload: BackupPayloadV1 = {
    app: 'LendingManager',
    version: 1,
    exportedAt: new Date(now).toISOString(),
    persons,
    transactions,
    templates,
    settings: settings ? { ...settings, lastBackupAt: now } : undefined
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Smart import: merges by phone number & transaction ID so importing never duplicates existing people or entries!
 */
export async function importBackupJson(rawJson: string): Promise<{
  personsCount: number;
  transactionsCount: number;
}> {
  const parsed = JSON.parse(rawJson) as Partial<BackupPayloadV1>;
  if (!Array.isArray(parsed.persons) || !Array.isArray(parsed.transactions)) {
    throw new Error('Invalid backup file structure');
  }

  let importedPersons = 0;
  let importedTxs = 0;

  await db.transaction('rw', db.persons, db.transactions, db.templates, async () => {
    const currentPersons = await db.persons.toArray();
    const personIdRemap = new Map<string, string>();

    for (const incoming of parsed.persons!) {
      const norm1 = incoming.phone1Normalized
        ? normalizePhone(incoming.phone1Normalized, '964')
        : '';
      const norm2 = incoming.phone2Normalized
        ? normalizePhone(incoming.phone2Normalized, '964')
        : '';

      const existingById = currentPersons.find((p) => p.id === incoming.id);
      const existingByPhone =
        (norm1 && findPersonByPhone(currentPersons, norm1, '964')) ||
        (norm2 && findPersonByPhone(currentPersons, norm2, '964'));

      const match = existingById || existingByPhone;
      if (match) {
        personIdRemap.set(incoming.id, match.id);
        const aliases = new Set([...(match.nameAliases || []), ...(incoming.nameAliases || [])]);
        if (incoming.displayName && incoming.displayName !== match.displayName) {
          aliases.add(incoming.displayName);
        }
        match.nameAliases = Array.from(aliases);
        await db.persons.put(match);
      } else {
        const cleanPerson: Person = {
          ...incoming,
          phone1Normalized: norm1,
          phone2Normalized: norm2,
          nameAliases: incoming.nameAliases || []
        };
        await db.persons.put(cleanPerson);
        currentPersons.push(cleanPerson);
        personIdRemap.set(incoming.id, cleanPerson.id);
        importedPersons += 1;
      }
    }

    for (const tx of parsed.transactions!) {
      const remappedPersonId = personIdRemap.get(tx.personId) || tx.personId;
      const exists = await db.transactions.get(tx.id);
      if (!exists) {
        await db.transactions.put({
          ...tx,
          personId: remappedPersonId
        });
        importedTxs += 1;
      }
    }

    if (Array.isArray(parsed.templates)) {
      for (const tpl of parsed.templates) {
        await db.templates.put(tpl);
      }
    }
  });

  return { personsCount: importedPersons, transactionsCount: importedTxs };
}

export async function exportTransactionsCsv(): Promise<string> {
  const [persons, transactions] = await Promise.all([
    db.persons.toArray(),
    db.transactions.toArray()
  ]);
  const personMap = new Map(persons.map((p) => [p.id, p]));

  const header = [
    'Person Name',
    'Phone 1',
    'Phone 2',
    'Type',
    'Amount',
    'Currency',
    'Date',
    'Due Date',
    'Note'
  ];

  const escapeCsv = (val: string | number | undefined) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = transactions.map((tx) => {
    const p = personMap.get(tx.personId);
    return [
      p?.displayName || '',
      p?.phone1Normalized || '',
      p?.phone2Normalized || '',
      tx.type,
      tx.amount,
      tx.currency,
      tx.txDate,
      tx.dueDate || p?.dueDate || '',
      tx.note
    ]
      .map(escapeCsv)
      .join(',');
  });

  // Add UTF-8 BOM so Excel renders Sorani Kurdish characters cleanly
  return '\uFEFF' + [header.join(','), ...rows].join('\n');
}

/**
 * Seeds realistic demo data reproducing the user's exact Mohammed scenario + realistic Kurdistan contacts.
 */
export async function seedSampleData(): Promise<void> {
  const today = toLocalDateString();
  // Reproduce the exact 3 entries from Wise Budget ('mhmd' 52k lent, 'mohammed' 45k lent, 'mohammmed' 32k borrowed)
  // and watch them automatically unify into ONE single Mohammed card with net 65,000 IQD!
  await recordTransactionEntry({
    newPerson: {
      displayName: 'محەمەد (Mohammed)',
      rawPhone1: '7503427135',
      creditLimitIQD: 250000
    },
    type: 'LENT',
    currency: 'IQD',
    amount: 52000,
    txDateIso: new Date(Date.now() - 86400000 * 3).toISOString(),
    dueDate: today,
    note: 'قەرزی یەکەم'
  });

  await recordTransactionEntry({
    newPerson: {
      displayName: 'mhmd',
      rawPhone1: '0750 342 7135'
    },
    type: 'LENT',
    currency: 'IQD',
    amount: 45000,
    txDateIso: new Date(Date.now() - 86400000 * 2).toISOString(),
    dueDate: today,
    note: 'قەرزی دووەم'
  });

  await recordTransactionEntry({
    newPerson: {
      displayName: 'mohammmed',
      rawPhone1: '+9647503427135'
    },
    type: 'BORROWED',
    currency: 'IQD',
    amount: 32000,
    txDateIso: new Date(Date.now() - 86400000).toISOString(),
    dueDate: today,
    note: 'وەرگیراو لە محەمەد'
  });

  await recordTransactionEntry({
    newPerson: {
      displayName: 'کاروان عومەر',
      rawPhone1: '0770 123 4567'
    },
    type: 'BORROWED',
    currency: 'IQD',
    amount: 125000,
    txDateIso: new Date(Date.now() - 86400000 * 4).toISOString(),
    dueDate: toLocalDateString(new Date(Date.now() + 86400000 * 7)),
    note: 'کڕینی کەلوپەل'
  });
}
