import type {
  CurrencyCode,
  LanguageCode,
  MemberPermissions,
  MemberRole,
  PermissionKey,
  TransactionType,
  WorkspaceMember
} from '../types';
import { formatMoney } from './ledger';
import { normalizePhone } from './phone';
import { getTxTypeLabel } from '../i18n/translations';

export const ROLE_PRESETS: Record<MemberRole, MemberPermissions> = {
  CEO: {
    canAddTransaction: true,
    canEditTransaction: true,
    canDeleteTransaction: true,
    canAddEditPerson: true,
    canDeletePerson: true,
    canSettleBalance: true,
    canExportBackup: true,
    canViewAuditLog: true
  },
  ACCOUNTANT: {
    canAddTransaction: true,
    canEditTransaction: false,
    canDeleteTransaction: false,
    canAddEditPerson: true,
    canDeletePerson: false,
    canSettleBalance: true,
    canExportBackup: true,
    canViewAuditLog: true
  },
  STAFF: {
    canAddTransaction: true,
    canEditTransaction: false,
    canDeleteTransaction: false,
    canAddEditPerson: true,
    canDeletePerson: false,
    canSettleBalance: false,
    canExportBackup: false,
    canViewAuditLog: false
  },
  VIEWER: {
    canAddTransaction: false,
    canEditTransaction: false,
    canDeleteTransaction: false,
    canAddEditPerson: false,
    canDeletePerson: false,
    canSettleBalance: false,
    canExportBackup: false,
    canViewAuditLog: false
  }
};

/**
 * Evaluates whether a workspace member can perform a permissioned action.
 * In Local-Only Mode (member === null/undefined), all permissions are granted.
 */
export function canMember(
  member: WorkspaceMember | null | undefined,
  perm: PermissionKey
): boolean {
  if (!member) return true;
  if (member.status !== 'ACTIVE') return false;
  if (member.role === 'CEO') return true;
  return Boolean(member[perm]);
}

/**
 * Converts a +964 / international phone number into a deterministic synthetic email
 * so staff sign up and sign in purely with their phone number + password.
 */
export function phoneToAuthEmail(rawPhone: string, defaultCountryCode = '964'): string {
  const norm = normalizePhone(rawPhone, defaultCountryCode);
  const digits = norm.replace(/\D/g, '');
  if (!digits || digits.length < 8) return '';
  return `u${digits}@qarz.app`;
}

export interface TransactionFieldDiff {
  field: 'amount' | 'type' | 'currency' | 'note' | 'dueDate';
  label: string;
  beforeText: string;
  afterText: string;
}

/**
 * Computes human-readable field differences between `before_data` and `after_data` snapshots.
 */
export function computeTransactionDiff(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
  lang: LanguageCode
): TransactionFieldDiff[] {
  if (!before || !after) return [];
  const diffs: TransactionFieldDiff[] = [];

  const bCurrency = (String(before.currency || 'IQD') as CurrencyCode);
  const aCurrency = (String(after.currency || 'IQD') as CurrencyCode);
  const bAmount = Number(before.amount || 0);
  const aAmount = Number(after.amount || 0);

  if (bAmount !== aAmount || bCurrency !== aCurrency) {
    diffs.push({
      field: 'amount',
      label: lang === 'ckb' ? 'بڕی پارە' : 'Amount',
      beforeText: formatMoney(bAmount, bCurrency, lang),
      afterText: formatMoney(aAmount, aCurrency, lang)
    });
  }

  const bType = before.type as TransactionType | undefined;
  const aType = after.type as TransactionType | undefined;
  if (bType && aType && bType !== aType) {
    diffs.push({
      field: 'type',
      label: lang === 'ckb' ? 'جۆر' : 'Type',
      beforeText: getTxTypeLabel(bType, lang),
      afterText: getTxTypeLabel(aType, lang)
    });
  }

  const bNote = String(before.note ?? '');
  const aNote = String(after.note ?? '');
  if (bNote !== aNote) {
    diffs.push({
      field: 'note',
      label: lang === 'ckb' ? 'تێبینی' : 'Note',
      beforeText: bNote || '—',
      afterText: aNote || '—'
    });
  }

  const bDue = String(before.due_date ?? '');
  const aDue = String(after.due_date ?? '');
  if (bDue !== aDue) {
    diffs.push({
      field: 'dueDate',
      label: lang === 'ckb' ? 'بەرواری دانەوە' : 'Due Date',
      beforeText: bDue || '—',
      afterText: aDue || '—'
    });
  }

  return diffs;
}
