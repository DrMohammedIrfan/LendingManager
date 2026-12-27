import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type {
  AuditLogEntry,
  CloudConfig,
  CurrencyCode,
  DebtTransaction,
  MemberPermissions,
  MemberRole,
  MemberStatus,
  Person,
  TransactionType,
  Workspace,
  WorkspaceInvite,
  WorkspaceMember
} from '../types';
import { db, pickAvatarColor, type AddEntryInput } from '../db/database';
import { findPersonByPhone, normalizePhone } from './phone';
import { summarizeCurrencyLedger } from './ledger';
import { phoneToAuthEmail, ROLE_PRESETS } from './permissions';

const CLOUD_CONFIG_KEY = 'lending_cloud_config_v2';

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export function getEnvCloudConfig(): Partial<CloudConfig> {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';
  const vapid = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) || '';
  return {
    supabaseUrl: url.trim(),
    supabaseAnonKey: key.trim(),
    vapidPublicKey: vapid.trim()
  };
}

export function getCloudConfig(): CloudConfig | null {
  const env = getEnvCloudConfig();
  let stored: Partial<CloudConfig> = {};
  try {
    const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
    if (raw) stored = JSON.parse(raw) as Partial<CloudConfig>;
  } catch {
    /* ignore */
  }
  const supabaseUrl = stored.supabaseUrl || env.supabaseUrl || '';
  const supabaseAnonKey = stored.supabaseAnonKey || env.supabaseAnonKey || '';
  const vapidPublicKey = stored.vapidPublicKey || env.vapidPublicKey || '';
  if (!supabaseUrl || !supabaseAnonKey) return null;
  return {
    supabaseUrl,
    supabaseAnonKey,
    vapidPublicKey,
    activeWorkspaceId: stored.activeWorkspaceId
  };
}

export function saveCloudConfig(cfg: CloudConfig): void {
  localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(cfg));
  cachedClient = null;
  cachedKey = '';
}

export function setActiveWorkspaceId(workspaceId?: string): void {
  const current = getCloudConfig();
  if (!current) return;
  localStorage.setItem(
    CLOUD_CONFIG_KEY,
    JSON.stringify({ ...current, activeWorkspaceId: workspaceId })
  );
}

export function clearCloudConfig(): void {
  localStorage.removeItem(CLOUD_CONFIG_KEY);
  cachedClient = null;
  cachedKey = '';
}

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getCloudConfig();
  if (!cfg) return null;
  const sig = `${cfg.supabaseUrl}|${cfg.supabaseAnonKey}`;
  if (cachedClient && cachedKey === sig) return cachedClient;
  cachedClient = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true }
  });
  cachedKey = sig;
  return cachedClient;
}

// ============================================================================
// Authentication (+964 Phone + Password)
// ============================================================================

export async function signUpWithPhone(opts: {
  displayName: string;
  rawPhone: string;
  password: string;
}): Promise<User> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Cloud server is not configured');

  const phoneNorm = normalizePhone(opts.rawPhone, '964');
  const email = phoneToAuthEmail(phoneNorm);
  if (!email) throw new Error('Invalid phone number');

  const { data, error } = await client.auth.signUp({
    email,
    password: opts.password,
    options: {
      data: {
        display_name: opts.displayName.trim(),
        phone_normalized: phoneNorm
      }
    }
  });
  if (error) throw new Error(error.message);
  if (!data.user) throw new Error('Account created, please sign in');

  await client.from('profiles').upsert({
    user_id: data.user.id,
    display_name: opts.displayName.trim(),
    phone_normalized: phoneNorm
  });

  return data.user;
}

export async function signInWithPhone(rawPhone: string, password: string): Promise<User> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Cloud server is not configured');

  const email = phoneToAuthEmail(rawPhone);
  if (!email) throw new Error('Invalid phone number');

  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
  if (!data.user) throw new Error('Sign in failed');
  return data.user;
}

export async function signOutCloud(): Promise<void> {
  const client = getSupabaseClient();
  if (client) await client.auth.signOut();
  setActiveWorkspaceId(undefined);
}

export async function getCurrentUser(): Promise<User | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getUser();
  return data.user ?? null;
}

// ============================================================================
// Workspaces, Invites & CEO Permissions
// ============================================================================

function mapMemberRow(row: Record<string, unknown>): WorkspaceMember {
  const wsRaw = row.workspaces as Record<string, unknown> | undefined;
  const workspace: Workspace | undefined = wsRaw
    ? {
        id: String(wsRaw.id),
        name: String(wsRaw.name),
        ownerUserId: String(wsRaw.owner_user_id),
        primaryCurrency: (wsRaw.primary_currency as CurrencyCode) || 'IQD',
        createdAt: String(wsRaw.created_at)
      }
    : undefined;

  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    userId: String(row.user_id),
    displayName: String(row.display_name || ''),
    phoneNormalized: String(row.phone_normalized || ''),
    role: row.role as MemberRole,
    status: row.status as MemberStatus,
    canAddTransaction: Boolean(row.can_add_transaction),
    canEditTransaction: Boolean(row.can_edit_transaction),
    canDeleteTransaction: Boolean(row.can_delete_transaction),
    canAddEditPerson: Boolean(row.can_add_edit_person),
    canDeletePerson: Boolean(row.can_delete_person),
    canSettleBalance: Boolean(row.can_settle_balance),
    canExportBackup: Boolean(row.can_export_backup),
    canViewAuditLog: Boolean(row.can_view_audit_log),
    invitedViaCode: row.invited_via_code ? String(row.invited_via_code) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    workspace
  };
}

export async function listMyMemberships(): Promise<WorkspaceMember[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const user = await getCurrentUser();
  if (!user) return [];

  const { data, error } = await client
    .from('workspace_members')
    .select('*, workspaces(*)')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data || []).map((r) => mapMemberRow(r as Record<string, unknown>));
}

export async function createCompanyWorkspace(opts: {
  companyName: string;
  ceoName: string;
  ceoPhone: string;
  currency: CurrencyCode;
}): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Cloud server is not configured');

  const { data, error } = await client.rpc('create_company_workspace', {
    ws_name: opts.companyName,
    ceo_name: opts.ceoName,
    ceo_phone: normalizePhone(opts.ceoPhone, '964'),
    currency: opts.currency
  });
  if (error) throw new Error(error.message);
  const wsId = String(data);
  setActiveWorkspaceId(wsId);
  return wsId;
}

export async function requestJoinByInvite(opts: {
  inviteCode: string;
  employeeName: string;
  employeePhone: string;
}): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Cloud server is not configured');

  const { data, error } = await client.rpc('request_join_workspace_by_invite', {
    invite_code: opts.inviteCode.trim().toUpperCase(),
    employee_name: opts.employeeName.trim(),
    employee_phone: normalizePhone(opts.employeePhone, '964')
  });
  if (error) throw new Error(error.message);
  const wsId = String(data);
  setActiveWorkspaceId(wsId);
  return wsId;
}

function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export async function cloudCreateInvite(opts: {
  workspaceId: string;
  label: string;
  targetRawPhone?: string;
  presetRole: Exclude<MemberRole, 'CEO'>;
  presetPermissions?: Partial<MemberPermissions>;
}): Promise<WorkspaceInvite> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');
  const user = await getCurrentUser();
  if (!user) throw new Error('Not signed in');

  const code = generateInviteCode();
  const perms = opts.presetPermissions || ROLE_PRESETS[opts.presetRole];
  const targetPhone = opts.targetRawPhone ? normalizePhone(opts.targetRawPhone, '964') : '';

  const { data, error } = await client
    .from('workspace_invites')
    .insert({
      code,
      workspace_id: opts.workspaceId,
      label: opts.label.trim(),
      target_phone_normalized: targetPhone,
      preset_role: opts.presetRole,
      preset_permissions: perms,
      created_by_user_id: user.id
    })
    .select()
    .single();

  if (error) throw new Error(error.message);
  return mapInviteRow(data as Record<string, unknown>);
}

export async function cloudRevokeInvite(code: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client
    .from('workspace_invites')
    .update({ is_revoked: true })
    .eq('code', code);
  if (error) throw new Error(error.message);
}

export async function cloudUpdateMember(
  memberId: string,
  patch: Partial<MemberPermissions> & { role?: MemberRole; status?: MemberStatus }
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');
  const { error } = await client.rpc('ceo_update_member', {
    target_member_id: memberId,
    patch
  });
  if (error) throw new Error(error.message);
}

// ============================================================================
// Workspace Data Fetch + Realtime
// ============================================================================

function mapPersonRow(r: Record<string, unknown>): Person {
  return {
    id: String(r.id),
    displayName: String(r.display_name || ''),
    nameAliases: Array.isArray(r.name_aliases) ? (r.name_aliases as string[]) : [],
    phone1Normalized: String(r.phone1_normalized || ''),
    phone2Normalized: String(r.phone2_normalized || ''),
    avatarColor: String(r.avatar_color || '#2563EB'),
    creditLimitIQD: r.credit_limit_iqd != null ? Number(r.credit_limit_iqd) : undefined,
    creditLimitUSD: r.credit_limit_usd != null ? Number(r.credit_limit_usd) : undefined,
    dueDate: r.due_date ? String(r.due_date) : undefined,
    note: r.note ? String(r.note) : '',
    isArchived: Boolean(r.is_archived),
    createdAt: new Date(String(r.created_at)).getTime(),
    updatedAt: new Date(String(r.updated_at)).getTime(),
    createdByUserId: r.created_by_user_id ? String(r.created_by_user_id) : undefined,
    createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
    updatedByUserId: r.updated_by_user_id ? String(r.updated_by_user_id) : undefined,
    updatedByName: r.updated_by_name ? String(r.updated_by_name) : undefined
  };
}

function mapTxRow(r: Record<string, unknown>): DebtTransaction {
  return {
    id: String(r.id),
    personId: String(r.person_id),
    type: r.type as TransactionType,
    currency: (r.currency as CurrencyCode) || 'IQD',
    amount: Number(r.amount),
    txDate: String(r.tx_date),
    dueDate: r.due_date ? String(r.due_date) : undefined,
    note: String(r.note || ''),
    colorTag: r.color_tag ? String(r.color_tag) : undefined,
    receiptImage: r.receipt_image ? String(r.receipt_image) : undefined,
    createdAt: new Date(String(r.created_at)).getTime(),
    updatedAt: r.updated_at ? new Date(String(r.updated_at)).getTime() : undefined,
    createdByUserId: r.created_by_user_id ? String(r.created_by_user_id) : undefined,
    createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
    updatedByUserId: r.updated_by_user_id ? String(r.updated_by_user_id) : undefined,
    updatedByName: r.updated_by_name ? String(r.updated_by_name) : undefined,
    editCount: Number(r.edit_count || 0),
    deletedAt: r.deleted_at ? String(r.deleted_at) : null,
    deletedByUserId: r.deleted_by_user_id ? String(r.deleted_by_user_id) : null,
    deletedByName: r.deleted_by_name ? String(r.deleted_by_name) : null
  };
}

function mapInviteRow(r: Record<string, unknown>): WorkspaceInvite {
  return {
    code: String(r.code),
    workspaceId: String(r.workspace_id),
    label: String(r.label || ''),
    targetPhoneNormalized: String(r.target_phone_normalized || ''),
    presetRole: (r.preset_role as Exclude<MemberRole, 'CEO'>) || 'ACCOUNTANT',
    presetPermissions: (r.preset_permissions as Partial<MemberPermissions>) || {},
    expiresAt: String(r.expires_at),
    usedByUserId: r.used_by_user_id ? String(r.used_by_user_id) : null,
    usedAt: r.used_at ? String(r.used_at) : null,
    isRevoked: Boolean(r.is_revoked),
    createdAt: String(r.created_at)
  };
}

function mapAuditRow(r: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    actorUserId: r.actor_user_id ? String(r.actor_user_id) : null,
    actorName: String(r.actor_name || ''),
    actorRole: String(r.actor_role || ''),
    action: String(r.action),
    entityType: String(r.entity_type),
    entityId: r.entity_id ? String(r.entity_id) : null,
    personId: r.person_id ? String(r.person_id) : null,
    personName: String(r.person_name || ''),
    beforeData: (r.before_data as Record<string, unknown> | null) || null,
    afterData: (r.after_data as Record<string, unknown> | null) || null,
    summaryText: String(r.summary_text || ''),
    createdAt: String(r.created_at)
  };
}

export interface WorkspaceSnapshot {
  persons: Person[];
  transactions: DebtTransaction[];
  members: WorkspaceMember[];
  invites: WorkspaceInvite[];
  auditLogs: AuditLogEntry[];
}

export async function fetchWorkspaceData(
  workspaceId: string,
  opts: { isCeo: boolean; canViewAudit: boolean }
): Promise<WorkspaceSnapshot> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');

  const [pRes, txRes, mRes, invRes, audRes] = await Promise.all([
    client.from('persons').select('*').eq('workspace_id', workspaceId),
    client.from('transactions').select('*').eq('workspace_id', workspaceId),
    client.from('workspace_members').select('*').eq('workspace_id', workspaceId).order('created_at'),
    opts.isCeo
      ? client
          .from('workspace_invites')
          .select('*')
          .eq('workspace_id', workspaceId)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    opts.canViewAudit
      ? client
          .from('audit_logs')
          .select('*')
          .eq('workspace_id', workspaceId)
          .order('created_at', { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [], error: null })
  ]);

  if (pRes.error) throw new Error(pRes.error.message);
  if (txRes.error) throw new Error(txRes.error.message);
  if (mRes.error) throw new Error(mRes.error.message);

  return {
    persons: (pRes.data || []).map((r) => mapPersonRow(r as Record<string, unknown>)),
    transactions: (txRes.data || []).map((r) => mapTxRow(r as Record<string, unknown>)),
    members: (mRes.data || []).map((r) => mapMemberRow(r as Record<string, unknown>)),
    invites: ((invRes.data as Record<string, unknown>[]) || []).map(mapInviteRow),
    auditLogs: ((audRes.data as Record<string, unknown>[]) || []).map(mapAuditRow)
  };
}

export function subscribeWorkspaceRealtime(
  workspaceId: string,
  onChange: () => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channel = client
    .channel(`ws-${workspaceId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'transactions', filter: `workspace_id=eq.${workspaceId}` },
      onChange
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'persons', filter: `workspace_id=eq.${workspaceId}` },
      onChange
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'workspace_members', filter: `workspace_id=eq.${workspaceId}` },
      onChange
    )
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'audit_logs', filter: `workspace_id=eq.${workspaceId}` },
      onChange
    )
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}

// ============================================================================
// Cloud Write Operations (Unified Phone Deduplication + Server Attribution)
// ============================================================================

export async function cloudRecordTransaction(
  workspaceId: string,
  existingPersons: Person[],
  input: AddEntryInput
): Promise<{ personId: string; matchedExistingByPhone: boolean }> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');

  let targetPersonId = input.existingPersonId;
  let matchedExistingByPhone = false;

  if (!targetPersonId && input.newPerson) {
    const norm1 = input.newPerson.allowNoPhone
      ? ''
      : normalizePhone(input.newPerson.rawPhone1, input.newPerson.countryCode1 || '964');
    const norm2 = input.newPerson.rawPhone2
      ? normalizePhone(input.newPerson.rawPhone2, input.newPerson.countryCode2 || '964')
      : '';

    const match =
      (norm1 && findPersonByPhone(existingPersons, norm1, '964')) ||
      (norm2 && findPersonByPhone(existingPersons, norm2, '964'));

    const cleanName = input.newPerson.displayName.trim() || norm1 || 'کەسی بێ ناو';

    if (match) {
      matchedExistingByPhone = true;
      targetPersonId = match.id;
      const aliases = new Set(match.nameAliases || []);
      let nextDisplayName = match.displayName;
      if (cleanName && cleanName.toLowerCase() !== match.displayName.toLowerCase()) {
        if (input.newPerson.updateExistingDisplayName) {
          aliases.add(match.displayName);
          nextDisplayName = cleanName;
        } else {
          aliases.add(cleanName);
        }
      }
      const { error } = await client
        .from('persons')
        .update({
          display_name: nextDisplayName,
          name_aliases: Array.from(aliases),
          phone2_normalized:
            !match.phone2Normalized && norm2 && norm2 !== match.phone1Normalized
              ? norm2
              : match.phone2Normalized,
          due_date: input.dueDate !== undefined ? input.dueDate || null : match.dueDate || null
        })
        .eq('id', match.id);
      if (error) throw new Error(error.message);
    } else {
      const { data, error } = await client
        .from('persons')
        .insert({
          workspace_id: workspaceId,
          display_name: cleanName,
          name_aliases: [],
          phone1_normalized: norm1,
          phone2_normalized: norm2 && norm2 !== norm1 ? norm2 : '',
          avatar_color: pickAvatarColor(norm1 || cleanName),
          credit_limit_iqd: input.newPerson.creditLimitIQD ?? null,
          credit_limit_usd: input.newPerson.creditLimitUSD ?? null,
          due_date: input.dueDate || null,
          is_archived: false
        })
        .select('id')
        .single();
      if (error) throw new Error(error.message);
      targetPersonId = String(data.id);
    }
  } else if (targetPersonId && input.dueDate !== undefined) {
    await client
      .from('persons')
      .update({ due_date: input.dueDate || null, is_archived: false })
      .eq('id', targetPersonId);
  }

  if (!targetPersonId) throw new Error('Person is required');

  const { error: txErr } = await client.from('transactions').insert({
    workspace_id: workspaceId,
    person_id: targetPersonId,
    type: input.type,
    currency: input.currency,
    amount: Math.abs(Number(input.amount)),
    tx_date: input.txDateIso,
    due_date: input.dueDate || null,
    note: (input.note || '').trim(),
    color_tag: input.colorTag || null,
    receipt_image: input.receiptImage || null
  });

  if (txErr) throw new Error(txErr.message);
  return { personId: targetPersonId, matchedExistingByPhone };
}

export async function cloudUpdateTransaction(
  txId: string,
  patch: Partial<{
    amount: number;
    note: string;
    type: TransactionType;
    txDate: string;
    colorTag: string | null;
  }>
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');
  const payload: Record<string, unknown> = {};
  if (patch.amount !== undefined) payload.amount = patch.amount;
  if (patch.note !== undefined) payload.note = patch.note;
  if (patch.type !== undefined) payload.type = patch.type;
  if (patch.txDate !== undefined) payload.tx_date = patch.txDate;
  if (patch.colorTag !== undefined) payload.color_tag = patch.colorTag;

  const { error } = await client.from('transactions').update(payload).eq('id', txId);
  if (error) throw new Error(error.message);
}

export async function cloudSoftDeleteTransaction(txId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');
  const { error } = await client
    .from('transactions')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', txId);
  if (error) throw new Error(error.message);
}

export async function cloudRestoreTransaction(txId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');
  const { error } = await client
    .from('transactions')
    .update({ deleted_at: null })
    .eq('id', txId);
  if (error) throw new Error(error.message);
}

export async function cloudSettlePerson(
  workspaceId: string,
  personId: string,
  personTxs: DebtTransaction[],
  currency: CurrencyCode
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');
  const activeTxs = personTxs.filter((t) => !t.deletedAt);
  const summary = summarizeCurrencyLedger(activeTxs, currency);
  if (summary.netBalance === 0) return;

  const settleType: TransactionType = summary.netBalance > 0 ? 'RECEIVED_BACK' : 'PAID_BACK';
  const { error } = await client.from('transactions').insert({
    workspace_id: workspaceId,
    person_id: personId,
    type: settleType,
    currency,
    amount: Math.abs(summary.netBalance),
    tx_date: new Date().toISOString(),
    note: ''
  });
  if (error) throw new Error(error.message);

  const otherCurrency: CurrencyCode = currency === 'IQD' ? 'USD' : 'IQD';
  if (summarizeCurrencyLedger(activeTxs, otherCurrency).netBalance === 0) {
    await client.from('persons').update({ due_date: null }).eq('id', personId);
  }
}

export async function cloudUpdatePerson(
  personId: string,
  patch: Partial<{
    displayName: string;
    nameAliases: string[];
    phone1Normalized: string;
    phone2Normalized: string;
    creditLimitIQD: number | null;
    dueDate: string | null;
  }>
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');
  const payload: Record<string, unknown> = {};
  if (patch.displayName !== undefined) payload.display_name = patch.displayName;
  if (patch.nameAliases !== undefined) payload.name_aliases = patch.nameAliases;
  if (patch.phone1Normalized !== undefined) payload.phone1_normalized = patch.phone1Normalized;
  if (patch.phone2Normalized !== undefined) payload.phone2_normalized = patch.phone2Normalized;
  if (patch.creditLimitIQD !== undefined) payload.credit_limit_iqd = patch.creditLimitIQD;
  if (patch.dueDate !== undefined) payload.due_date = patch.dueDate;

  const { error } = await client.from('persons').update(payload).eq('id', personId);
  if (error) throw new Error(error.message);
}

export async function cloudMergePersons(
  sourcePerson: Person,
  targetPerson: Person
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');

  const { error: mvErr } = await client
    .from('transactions')
    .update({ person_id: targetPerson.id })
    .eq('person_id', sourcePerson.id);
  if (mvErr) throw new Error(mvErr.message);

  const aliases = new Set([...(targetPerson.nameAliases || []), ...(sourcePerson.nameAliases || [])]);
  if (sourcePerson.displayName.toLowerCase() !== targetPerson.displayName.toLowerCase()) {
    aliases.add(sourcePerson.displayName);
  }

  await client
    .from('persons')
    .update({
      name_aliases: Array.from(aliases),
      phone1_normalized: targetPerson.phone1Normalized || sourcePerson.phone1Normalized,
      phone2_normalized:
        targetPerson.phone2Normalized ||
        (sourcePerson.phone1Normalized !== targetPerson.phone1Normalized
          ? sourcePerson.phone1Normalized
          : '')
    })
    .eq('id', targetPerson.id);

  await client.from('persons').delete().eq('id', sourcePerson.id);
}

export async function cloudDeletePerson(personId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');
  const { error } = await client.from('persons').delete().eq('id', personId);
  if (error) throw new Error(error.message);
}

// ============================================================================
// 1-Tap Local v1 (IndexedDB) -> Private Cloud Workspace Migration
// ============================================================================

export async function migrateLocalDexieToCloud(workspaceId: string): Promise<{
  personsImported: number;
  transactionsImported: number;
}> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Not connected');

  const [localPersons, localTxs, remotePersonsRes] = await Promise.all([
    db.persons.toArray(),
    db.transactions.toArray(),
    client.from('persons').select('*').eq('workspace_id', workspaceId)
  ]);

  if (remotePersonsRes.error) throw new Error(remotePersonsRes.error.message);
  const remotePersons = (remotePersonsRes.data || []).map((r) =>
    mapPersonRow(r as Record<string, unknown>)
  );

  const idMap = new Map<string, string>();
  let personsImported = 0;

  for (const lp of localPersons) {
    const match =
      (lp.phone1Normalized && findPersonByPhone(remotePersons, lp.phone1Normalized)) ||
      (lp.phone2Normalized && findPersonByPhone(remotePersons, lp.phone2Normalized));

    if (match) {
      idMap.set(lp.id, match.id);
    } else {
      const { data, error } = await client
        .from('persons')
        .insert({
          workspace_id: workspaceId,
          display_name: lp.displayName,
          name_aliases: lp.nameAliases || [],
          phone1_normalized: lp.phone1Normalized || '',
          phone2_normalized: lp.phone2Normalized || '',
          avatar_color: lp.avatarColor || '#2563EB',
          credit_limit_iqd: lp.creditLimitIQD ?? null,
          credit_limit_usd: lp.creditLimitUSD ?? null,
          due_date: lp.dueDate || null,
          is_archived: lp.isArchived
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      const created = mapPersonRow(data as Record<string, unknown>);
      remotePersons.push(created);
      idMap.set(lp.id, created.id);
      personsImported += 1;
    }
  }

  let transactionsImported = 0;
  for (const tx of localTxs) {
    const targetPersonId = idMap.get(tx.personId);
    if (!targetPersonId) continue;
    const { error } = await client.from('transactions').insert({
      workspace_id: workspaceId,
      person_id: targetPersonId,
      type: tx.type,
      currency: tx.currency,
      amount: tx.amount,
      tx_date: tx.txDate,
      due_date: tx.dueDate || null,
      note: tx.note || '',
      color_tag: tx.colorTag || null,
      receipt_image: tx.receiptImage || null
    });
    if (!error) transactionsImported += 1;
  }

  return { personsImported, transactionsImported };
}
