export type CurrencyCode = 'IQD' | 'USD';

/**
 * Explicit user-facing transaction types:
 * - LENT: I gave/lent money to this person (+amount on what they owe me)
 * - RECEIVED_BACK: They paid me back money (-amount on what they owe me)
 * - BORROWED: I took/borrowed money from this person (-amount on net; increases what I owe them)
 * - PAID_BACK: I paid them back money (+amount on net; reduces what I owe them)
 */
export type TransactionType = 'LENT' | 'RECEIVED_BACK' | 'BORROWED' | 'PAID_BACK';

export type LanguageCode = 'ckb' | 'en';
export type ThemeMode = 'light' | 'dark' | 'system';
export type ColorSemanticMode = 'asset_green' | 'cashflow_wisebudget';

export interface Person {
  id: string;
  displayName: string;
  nameAliases: string[];
  /** Canonical E.164 phone e.g. +9647503427135 (empty string '' only when explicitly no-phone) */
  phone1Normalized: string;
  /** Optional 2nd SIM canonical E.164 phone */
  phone2Normalized: string;
  avatarColor: string;
  creditLimitIQD?: number;
  creditLimitUSD?: number;
  /** Active target due date YYYY-MM-DD */
  dueDate?: string;
  note?: string;
  isArchived: boolean;
  createdAt: number;
  updatedAt: number;
  createdByUserId?: string;
  createdByName?: string;
  updatedByUserId?: string;
  updatedByName?: string;
}

export interface DebtTransaction {
  id: string;
  personId: string;
  type: TransactionType;
  currency: CurrencyCode;
  /** Always positive amount */
  amount: number;
  /** ISO datetime string e.g. 2026-12-11T13:37:00.000Z */
  txDate: string;
  /** Optional due date set/updated at the time of this transaction (YYYY-MM-DD) */
  dueDate?: string;
  note: string;
  /** Optional hex color tag (from 18-color palette) */
  colorTag?: string;
  /** Optional compressed base64 JPEG/WebP receipt image */
  receiptImage?: string;
  createdAt: number;
  updatedAt?: number;
  createdByUserId?: string;
  createdByName?: string;
  updatedByUserId?: string;
  updatedByName?: string;
  editCount?: number;
  deletedAt?: string | null;
  deletedByUserId?: string | null;
  deletedByName?: string | null;
}

export interface EnrichedTransaction extends DebtTransaction {
  /** Signed change to net receivable (+ means they owe more / I owe less; - means they owe less / I owe more) */
  signedDelta: number;
  /** Running balance after this transaction in its currency */
  runningBalance: number;
}

export interface CurrencyLedgerSummary {
  currency: CurrencyCode;
  /** Sum of LENT + PAID_BACK (total money given to person) */
  totalGiven: number;
  /** Sum of BORROWED + RECEIVED_BACK (total money received from person) */
  totalReceived: number;
  /** Total principal lent (LENT only) */
  totalLentPrincipal: number;
  /** Total collected back (RECEIVED_BACK only) */
  totalReceivedBack: number;
  /** Total principal borrowed (BORROWED only) */
  totalBorrowedPrincipal: number;
  /** Total paid back by me (PAID_BACK only) */
  totalPaidBack: number;
  /**
   * Current net balance:
   * > 0 => Person owes me (قەرزاری تۆیە)
   * < 0 => I owe person (تۆ قەرزاری)
   * === 0 => Settled (پاکتاوکراو)
   */
  netBalance: number;
  transactionCount: number;
}

export interface PersonWithSummary {
  person: Person;
  iqd: CurrencyLedgerSummary;
  usd: CurrencyLedgerSummary;
  totalTransactions: number;
  lastActivityAt: number;
  effectiveDueDate?: string;
  isOverdue: boolean;
  isCreditLimitExceededIQD: boolean;
  isCreditLimitExceededUSD: boolean;
  lastActivityByName?: string;
  lastActivityWasEdit?: boolean;
}

export type TemplateScope = 'OVERALL_STATEMENT' | 'SINGLE_TX_RECEIPT';

export interface MessageTemplateConfig {
  id: TemplateScope;
  body: string;
  theyOweStatus: string;
  iOweStatus: string;
  settledStatus: string;
  lentLabel: string;
  receivedBackLabel: string;
  borrowedLabel: string;
  paidBackLabel: string;
}

export interface AppSettings {
  id: 'app_settings';
  language: LanguageCode;
  primaryCurrency: CurrencyCode;
  theme: ThemeMode;
  colorMode: ColorSemanticMode;
  pinCode?: string;
  lastBackupAt?: number;
  dismissedIosInstallHint?: boolean;
}

export const TRANSACTION_PALETTE: string[] = [
  '#2563EB', '#0EA5E9', '#4F46E5', '#7C3AED', '#9333EA', '#DB2777',
  '#E11D48', '#EA580C', '#D97706', '#CA8A04', '#65A30D', '#16A34A',
  '#059669', '#0D9488', '#0891B2', '#475569', '#78716C', '#1E293B'
];

export const AVATAR_COLORS: string[] = [
  '#2563EB', '#059669', '#7C3AED', '#DB2777', '#EA580C', '#0891B2', '#4F46E5', '#0D9488'
];

// ============================================================================
// v2 Multi-Account Company Workspaces, Permissions, Audit Logs & Web Push
// ============================================================================

export type MemberRole = 'CEO' | 'ACCOUNTANT' | 'STAFF' | 'VIEWER';
export type MemberStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED';

export interface MemberPermissions {
  canAddTransaction: boolean;
  canEditTransaction: boolean;
  canDeleteTransaction: boolean;
  canAddEditPerson: boolean;
  canDeletePerson: boolean;
  canSettleBalance: boolean;
  canExportBackup: boolean;
  canViewAuditLog: boolean;
}

export type PermissionKey = keyof MemberPermissions;

export interface Workspace {
  id: string;
  name: string;
  ownerUserId: string;
  primaryCurrency: CurrencyCode;
  createdAt: string;
}

export interface WorkspaceMember extends MemberPermissions {
  id: string;
  workspaceId: string;
  userId: string;
  displayName: string;
  phoneNormalized: string;
  role: MemberRole;
  status: MemberStatus;
  invitedViaCode?: string;
  createdAt: string;
  updatedAt: string;
  workspace?: Workspace;
}

export interface WorkspaceInvite {
  code: string;
  workspaceId: string;
  label: string;
  targetPhoneNormalized: string;
  presetRole: Exclude<MemberRole, 'CEO'>;
  presetPermissions: Partial<MemberPermissions>;
  expiresAt: string;
  usedByUserId?: string | null;
  usedAt?: string | null;
  isRevoked: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  workspaceId: string;
  actorUserId?: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  personId?: string | null;
  personName: string;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
  summaryText: string;
  createdAt: string;
}

export interface CloudConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  vapidPublicKey?: string;
  activeWorkspaceId?: string;
}

export interface PushPreferences {
  notifyJoinRequest: boolean;
  notifyAdd: boolean;
  notifyEdit: boolean;
  notifyDelete: boolean;
}

