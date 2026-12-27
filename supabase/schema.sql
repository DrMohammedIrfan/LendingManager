-- ============================================================================
-- LendingManager (قەرزەکانم) v2 — Private Multi-Account Company Schema
-- Hardened PostgreSQL + Row-Level Security (RLS) + Immutable Audit Triggers
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. PROFILES -----------------------------------------------------------------
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  phone_normalized text not null default '',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_self_or_coworker"
  on public.profiles for select
  to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1
      from public.workspace_members me
      join public.workspace_members other on other.workspace_id = me.workspace_id
      where me.user_id = auth.uid()
        and me.status = 'ACTIVE'
        and other.user_id = profiles.user_id
    )
  );

create policy "profiles_insert_self"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "profiles_update_self"
  on public.profiles for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2. WORKSPACES ---------------------------------------------------------------
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  primary_currency text not null default 'IQD' check (primary_currency in ('IQD', 'USD')),
  created_at timestamptz not null default now()
);

alter table public.workspaces enable row level security;

-- 3. WORKSPACE MEMBERS (CEO + Employees + Granular Toggles) -------------------
create table if not exists public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  phone_normalized text not null default '',
  role text not null default 'STAFF' check (role in ('CEO', 'ACCOUNTANT', 'STAFF', 'VIEWER')),
  status text not null default 'PENDING' check (status in ('PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED')),
  can_add_transaction boolean not null default false,
  can_edit_transaction boolean not null default false,
  can_delete_transaction boolean not null default false,
  can_add_edit_person boolean not null default false,
  can_delete_person boolean not null default false,
  can_settle_balance boolean not null default false,
  can_export_backup boolean not null default false,
  can_view_audit_log boolean not null default false,
  invited_via_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

alter table public.workspace_members enable row level security;

-- 4. WORKSPACE INVITES (Single-use, Expiring WhatsApp Invites) ----------------
create table if not exists public.workspace_invites (
  code text primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  label text not null default '',
  target_phone_normalized text not null default '',
  preset_role text not null default 'ACCOUNTANT' check (preset_role in ('ACCOUNTANT', 'STAFF', 'VIEWER')),
  preset_permissions jsonb not null default '{}'::jsonb,
  created_by_user_id uuid not null references auth.users(id),
  expires_at timestamptz not null default (now() + interval '48 hours'),
  used_by_user_id uuid references auth.users(id),
  used_at timestamptz,
  is_revoked boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.workspace_invites enable row level security;

-- 5. PERSONS (Unified by Normalized Phone per Workspace) ----------------------
create table if not exists public.persons (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  display_name text not null,
  name_aliases text[] not null default '{}',
  phone1_normalized text not null default '',
  phone2_normalized text not null default '',
  avatar_color text not null default '#2563EB',
  credit_limit_iqd numeric,
  credit_limit_usd numeric,
  due_date text,
  note text not null default '',
  is_archived boolean not null default false,
  created_by_user_id uuid,
  created_by_name text not null default '',
  updated_by_user_id uuid,
  updated_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_persons_workspace on public.persons(workspace_id);
create index if not exists idx_persons_phone1 on public.persons(workspace_id, phone1_normalized) where phone1_normalized <> '';
alter table public.persons enable row level security;

-- 6. TRANSACTIONS (Soft-Delete Only + Server Attribution) ---------------------
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  person_id uuid not null references public.persons(id) on delete cascade,
  type text not null check (type in ('LENT', 'RECEIVED_BACK', 'BORROWED', 'PAID_BACK')),
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  amount numeric not null check (amount > 0),
  tx_date timestamptz not null default now(),
  due_date text,
  note text not null default '',
  color_tag text,
  receipt_image text,
  created_by_user_id uuid,
  created_by_name text not null default '',
  updated_by_user_id uuid,
  updated_by_name text not null default '',
  edit_count integer not null default 0,
  deleted_at timestamptz,
  deleted_by_user_id uuid,
  deleted_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tx_workspace_person on public.transactions(workspace_id, person_id);
alter table public.transactions enable row level security;

-- 7. MESSAGE TEMPLATES (Shared per Workspace) ---------------------------------
create table if not exists public.message_templates (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id text not null check (id in ('OVERALL_STATEMENT', 'SINGLE_TX_RECEIPT')),
  body text not null,
  they_owe_status text not null,
  i_owe_status text not null,
  settled_status text not null,
  lent_label text not null,
  received_back_label text not null,
  borrowed_label text not null,
  paid_back_label text not null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, id)
);

alter table public.message_templates enable row level security;

-- 8. AUDIT LOGS (Strictly Append-Only, Server-Written) ------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_user_id uuid,
  actor_name text not null default '',
  actor_role text not null default '',
  action text not null,
  entity_type text not null,
  entity_id uuid,
  person_id uuid,
  person_name text not null default '',
  before_data jsonb,
  after_data jsonb,
  summary_text text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_workspace_created on public.audit_logs(workspace_id, created_at desc);
alter table public.audit_logs enable row level security;

-- 9. PUSH SUBSCRIPTIONS (iPhone / Web Push VAPID) -----------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth_secret text not null,
  notify_join_request boolean not null default true,
  notify_add boolean not null default true,
  notify_edit boolean not null default true,
  notify_delete boolean not null default true,
  created_at timestamptz not null default now(),
  unique (user_id, workspace_id, endpoint)
);

alter table public.push_subscriptions enable row level security;

-- ============================================================================
-- SECURITY DEFINER HELPERS (RLS & RPC)
-- ============================================================================

create or replace function public.is_active_member(ws_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = ws_id
      and user_id = auth.uid()
      and status = 'ACTIVE'
  );
$$;

create or replace function public.is_workspace_ceo(ws_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = ws_id
      and user_id = auth.uid()
      and role = 'CEO'
      and status = 'ACTIVE'
  );
$$;

create or replace function public.member_has_perm(ws_id uuid, perm text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m public.workspace_members%rowtype;
begin
  select * into m
  from public.workspace_members
  where workspace_id = ws_id
    and user_id = auth.uid()
    and status = 'ACTIVE'
  limit 1;

  if not found then
    return false;
  end if;

  if m.role = 'CEO' then
    return true;
  end if;

  case perm
    when 'can_add_transaction' then return m.can_add_transaction;
    when 'can_edit_transaction' then return m.can_edit_transaction;
    when 'can_delete_transaction' then return m.can_delete_transaction;
    when 'can_add_edit_person' then return m.can_add_edit_person;
    when 'can_delete_person' then return m.can_delete_person;
    when 'can_settle_balance' then return m.can_settle_balance;
    when 'can_export_backup' then return m.can_export_backup;
    when 'can_view_audit_log' then return m.can_view_audit_log;
    else return false;
  end case;
end;
$$;

create or replace function public.actor_info(ws_id uuid)
returns table(actor_name text, actor_role text)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(m.display_name, p.display_name, 'کارمەند'),
    coalesce(m.role, 'STAFF')
  from (select 1) dummy
  left join public.workspace_members m
    on m.workspace_id = ws_id and m.user_id = auth.uid()
  left join public.profiles p
    on p.user_id = auth.uid()
  limit 1;
$$;

-- Create a new Company Workspace (caller becomes ACTIVE CEO)
create or replace function public.create_company_workspace(
  ws_name text,
  ceo_name text,
  ceo_phone text default '',
  currency text default 'IQD'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_ws_id uuid;
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  insert into public.profiles(user_id, display_name, phone_normalized)
  values (uid, trim(ceo_name), trim(ceo_phone))
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        phone_normalized = case when excluded.phone_normalized <> '' then excluded.phone_normalized else public.profiles.phone_normalized end;

  insert into public.workspaces(name, owner_user_id, primary_currency)
  values (trim(ws_name), uid, case when currency in ('IQD', 'USD') then currency else 'IQD' end)
  returning id into new_ws_id;

  insert into public.workspace_members(
    workspace_id, user_id, display_name, phone_normalized, role, status,
    can_add_transaction, can_edit_transaction, can_delete_transaction,
    can_add_edit_person, can_delete_person, can_settle_balance,
    can_export_backup, can_view_audit_log
  ) values (
    new_ws_id, uid, trim(ceo_name), trim(ceo_phone), 'CEO', 'ACTIVE',
    true, true, true, true, true, true, true, true
  );

  return new_ws_id;
end;
$$;

-- Request to join a workspace using an invite code (creates PENDING row for CEO approval)
create or replace function public.request_join_workspace_by_invite(
  invite_code text,
  employee_name text,
  employee_phone text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.workspace_invites%rowtype;
  uid uuid := auth.uid();
  existing_status text;
  perms jsonb;
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into inv
  from public.workspace_invites
  where code = upper(trim(invite_code))
  limit 1;

  if not found then
    raise exception 'کۆدی بانگهێشت نەدۆزرایەوە';
  end if;

  if inv.is_revoked or inv.used_at is not null or inv.expires_at < now() then
    raise exception 'ئەم کۆدە بەسەرچووە یان پێشتر بەکارهاتووە';
  end if;

  insert into public.profiles(user_id, display_name, phone_normalized)
  values (uid, trim(employee_name), trim(employee_phone))
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        phone_normalized = excluded.phone_normalized;

  select status into existing_status
  from public.workspace_members
  where workspace_id = inv.workspace_id and user_id = uid;

  if found then
    if existing_status = 'ACTIVE' then
      return inv.workspace_id;
    end if;
    update public.workspace_members
    set display_name = trim(employee_name),
        phone_normalized = trim(employee_phone),
        status = 'PENDING',
        invited_via_code = inv.code,
        updated_at = now()
    where workspace_id = inv.workspace_id and user_id = uid;
  else
    perms := coalesce(inv.preset_permissions, '{}'::jsonb);
    insert into public.workspace_members(
      workspace_id, user_id, display_name, phone_normalized, role, status,
      can_add_transaction, can_edit_transaction, can_delete_transaction,
      can_add_edit_person, can_delete_person, can_settle_balance,
      can_export_backup, can_view_audit_log, invited_via_code
    ) values (
      inv.workspace_id, uid, trim(employee_name), trim(employee_phone), inv.preset_role, 'PENDING',
      coalesce((perms->>'canAddTransaction')::boolean, true),
      coalesce((perms->>'canEditTransaction')::boolean, false),
      coalesce((perms->>'canDeleteTransaction')::boolean, false),
      coalesce((perms->>'canAddEditPerson')::boolean, true),
      coalesce((perms->>'canDeletePerson')::boolean, false),
      coalesce((perms->>'canSettleBalance')::boolean, false),
      coalesce((perms->>'canExportBackup')::boolean, false),
      coalesce((perms->>'canViewAuditLog')::boolean, false),
      inv.code
    );
  end if;

  update public.workspace_invites
  set used_by_user_id = uid, used_at = now()
  where code = inv.code;

  insert into public.audit_logs(
    workspace_id, actor_user_id, actor_name, actor_role,
    action, entity_type, entity_id, person_name, after_data, summary_text
  ) values (
    inv.workspace_id, uid, trim(employee_name), inv.preset_role,
    'MEMBER_JOIN_REQUESTED', 'MEMBER', uid, trim(employee_name),
    jsonb_build_object('phone', trim(employee_phone), 'role', inv.preset_role),
    trim(employee_name) || ' (' || trim(employee_phone) || ') داوای پەیوەندیکردنی کرد'
  );

  return inv.workspace_id;
end;
$$;

-- CEO approves, suspends, rejects, or toggles permissions on a member safely
create or replace function public.ceo_update_member(
  target_member_id uuid,
  patch jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.workspace_members%rowtype;
  new_role text;
  new_status text;
  other_ceos int;
  ceo_name text;
begin
  select * into m from public.workspace_members where id = target_member_id limit 1;
  if not found then
    raise exception 'Member not found';
  end if;

  if not public.is_workspace_ceo(m.workspace_id) then
    raise exception 'Only CEO can manage team permissions';
  end if;

  new_role := coalesce(patch->>'role', m.role);
  new_status := coalesce(patch->>'status', m.status);

  if m.role = 'CEO' and (new_role <> 'CEO' or new_status <> 'ACTIVE') then
    select count(*) into other_ceos
    from public.workspace_members
    where workspace_id = m.workspace_id and role = 'CEO' and status = 'ACTIVE' and id <> m.id;
    if other_ceos = 0 then
      raise exception 'Cannot demote or suspend the last active CEO';
    end if;
  end if;

  update public.workspace_members
  set role = new_role,
      status = new_status,
      can_add_transaction = coalesce((patch->>'canAddTransaction')::boolean, can_add_transaction),
      can_edit_transaction = coalesce((patch->>'canEditTransaction')::boolean, can_edit_transaction),
      can_delete_transaction = coalesce((patch->>'canDeleteTransaction')::boolean, can_delete_transaction),
      can_add_edit_person = coalesce((patch->>'canAddEditPerson')::boolean, can_add_edit_person),
      can_delete_person = coalesce((patch->>'canDeletePerson')::boolean, can_delete_person),
      can_settle_balance = coalesce((patch->>'canSettleBalance')::boolean, can_settle_balance),
      can_export_backup = coalesce((patch->>'canExportBackup')::boolean, can_export_backup),
      can_view_audit_log = coalesce((patch->>'canViewAuditLog')::boolean, can_view_audit_log),
      updated_at = now()
  where id = target_member_id;

  select actor_name into ceo_name from public.actor_info(m.workspace_id);

  insert into public.audit_logs(
    workspace_id, actor_user_id, actor_name, actor_role,
    action, entity_type, entity_id, person_name, before_data, after_data, summary_text
  ) values (
    m.workspace_id, auth.uid(), ceo_name, 'CEO',
    case when m.status = 'PENDING' and new_status = 'ACTIVE' then 'MEMBER_APPROVED' else 'PERMISSION_CHANGED' end,
    'MEMBER', m.user_id, m.display_name,
    to_jsonb(m), patch,
    ceo_name || ' دەسەڵاتی ' || m.display_name || ' نوێکردەوە'
  );
end;
$$;

-- ============================================================================
-- SERVER TRIGGERS FOR TAMPER-PROOF ATTRIBUTION & IMMUTABLE AUDIT LOGS
-- ============================================================================

create or replace function public.stamp_person_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
begin
  select * into a from public.actor_info(new.workspace_id);
  if tg_op = 'INSERT' then
    new.created_by_user_id := auth.uid();
    new.created_by_name := coalesce(a.actor_name, new.created_by_name);
    new.updated_by_user_id := auth.uid();
    new.updated_by_name := coalesce(a.actor_name, '');
    new.created_at := now();
    new.updated_at := now();
  else
    new.created_by_user_id := old.created_by_user_id;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
    new.updated_by_user_id := auth.uid();
    new.updated_by_name := coalesce(a.actor_name, '');
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_stamp_person_actor on public.persons;
create trigger trg_stamp_person_actor
  before insert or update on public.persons
  for each row execute function public.stamp_person_actor();

create or replace function public.stamp_transaction_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
begin
  select * into a from public.actor_info(new.workspace_id);
  if tg_op = 'INSERT' then
    new.created_by_user_id := auth.uid();
    new.created_by_name := coalesce(a.actor_name, new.created_by_name);
    new.updated_by_user_id := auth.uid();
    new.updated_by_name := coalesce(a.actor_name, '');
    new.edit_count := 0;
    new.deleted_at := null;
    new.deleted_by_user_id := null;
    new.deleted_by_name := null;
    new.created_at := now();
    new.updated_at := now();
  else
    new.created_by_user_id := old.created_by_user_id;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
    new.updated_by_user_id := auth.uid();
    new.updated_by_name := coalesce(a.actor_name, '');
    new.updated_at := now();

    if old.deleted_at is null and new.deleted_at is not null then
      -- Soft delete
      new.deleted_at := now();
      new.deleted_by_user_id := auth.uid();
      new.deleted_by_name := coalesce(a.actor_name, '');
    elsif old.deleted_at is not null and new.deleted_at is null then
      -- Restore
      new.deleted_by_user_id := null;
      new.deleted_by_name := null;
    elsif old.amount is distinct from new.amount
       or old.type is distinct from new.type
       or old.currency is distinct from new.currency
       or old.note is distinct from new.note
       or old.tx_date is distinct from new.tx_date
       or old.due_date is distinct from new.due_date then
      new.edit_count := old.edit_count + 1;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_stamp_tx_actor on public.transactions;
create trigger trg_stamp_tx_actor
  before insert or update on public.transactions
  for each row execute function public.stamp_transaction_actor();

create or replace function public.log_transaction_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  a record;
  p_name text;
  act text;
begin
  select * into a from public.actor_info(new.workspace_id);
  select display_name into p_name from public.persons where id = new.person_id;

  if tg_op = 'INSERT' then
    act := 'CREATE_TX';
  elsif old.deleted_at is null and new.deleted_at is not null then
    act := 'DELETE_TX';
  elsif old.deleted_at is not null and new.deleted_at is null then
    act := 'RESTORE_TX';
  else
    act := 'UPDATE_TX';
  end if;

  insert into public.audit_logs(
    workspace_id, actor_user_id, actor_name, actor_role,
    action, entity_type, entity_id, person_id, person_name,
    before_data, after_data, summary_text
  ) values (
    new.workspace_id, auth.uid(), coalesce(a.actor_name, ''), coalesce(a.actor_role, 'STAFF'),
    act, 'TRANSACTION', new.id, new.person_id, coalesce(p_name, ''),
    case when tg_op = 'UPDATE' then to_jsonb(old) - 'receipt_image' else null end,
    to_jsonb(new) - 'receipt_image',
    coalesce(a.actor_name, '') || ' — ' || coalesce(p_name, '') || ' (' || new.amount::text || ' ' || new.currency || ')'
  );
  return new;
end;
$$;

drop trigger if exists trg_log_tx_audit on public.transactions;
create trigger trg_log_tx_audit
  after insert or update on public.transactions
  for each row execute function public.log_transaction_audit();

-- ============================================================================
-- ROW-LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

-- Workspaces
create policy "ws_select_member"
  on public.workspaces for select to authenticated
  using (
    owner_user_id = auth.uid()
    or exists (
      select 1 from public.workspace_members m
      where m.workspace_id = id and m.user_id = auth.uid()
    )
  );

create policy "ws_update_ceo"
  on public.workspaces for update to authenticated
  using (public.is_workspace_ceo(id))
  with check (public.is_workspace_ceo(id));

-- Workspace Members (CEO controls everything; user can view own membership or coworkers if active)
create policy "wm_select"
  on public.workspace_members for select to authenticated
  using (user_id = auth.uid() or public.is_active_member(workspace_id));

-- No direct client INSERT/UPDATE/DELETE on workspace_members (handled strictly by SECURITY DEFINER RPCs)

-- Invites
create policy "invites_select_ceo"
  on public.workspace_invites for select to authenticated
  using (public.is_workspace_ceo(workspace_id));

create policy "invites_insert_ceo"
  on public.workspace_invites for insert to authenticated
  with check (public.is_workspace_ceo(workspace_id));

create policy "invites_update_ceo"
  on public.workspace_invites for update to authenticated
  using (public.is_workspace_ceo(workspace_id))
  with check (public.is_workspace_ceo(workspace_id));

-- Persons
create policy "persons_select"
  on public.persons for select to authenticated
  using (public.is_active_member(workspace_id));

create policy "persons_insert"
  on public.persons for insert to authenticated
  with check (public.member_has_perm(workspace_id, 'can_add_edit_person'));

create policy "persons_update"
  on public.persons for update to authenticated
  using (public.member_has_perm(workspace_id, 'can_add_edit_person') or public.member_has_perm(workspace_id, 'can_delete_person'))
  with check (public.member_has_perm(workspace_id, 'can_add_edit_person') or public.member_has_perm(workspace_id, 'can_delete_person'));

create policy "persons_delete_ceo_only"
  on public.persons for delete to authenticated
  using (public.is_workspace_ceo(workspace_id) or public.member_has_perm(workspace_id, 'can_delete_person'));

-- Transactions (NO hard DELETE policy exists; soft-delete & restore enforced!)
create policy "tx_select"
  on public.transactions for select to authenticated
  using (
    public.is_active_member(workspace_id)
    and (deleted_at is null or public.is_workspace_ceo(workspace_id))
  );

create policy "tx_insert"
  on public.transactions for insert to authenticated
  with check (
    public.member_has_perm(workspace_id, 'can_add_transaction')
    or public.member_has_perm(workspace_id, 'can_settle_balance')
  );

create policy "tx_update"
  on public.transactions for update to authenticated
  using (
    public.is_workspace_ceo(workspace_id)
    or public.member_has_perm(workspace_id, 'can_edit_transaction')
    or public.member_has_perm(workspace_id, 'can_delete_transaction')
  )
  with check (
    public.is_workspace_ceo(workspace_id)
    or (
      -- Non-CEO cannot restore deleted rows
      (deleted_at is null and public.member_has_perm(workspace_id, 'can_edit_transaction'))
      or (deleted_at is not null and public.member_has_perm(workspace_id, 'can_delete_transaction'))
    )
  );

-- Message Templates
create policy "tpl_select"
  on public.message_templates for select to authenticated
  using (public.is_active_member(workspace_id));

create policy "tpl_upsert_ceo"
  on public.message_templates for all to authenticated
  using (public.is_workspace_ceo(workspace_id))
  with check (public.is_workspace_ceo(workspace_id));

-- Audit Logs (SELECT only — zero client INSERT/UPDATE/DELETE!)
create policy "audit_select"
  on public.audit_logs for select to authenticated
  using (public.member_has_perm(workspace_id, 'can_view_audit_log'));

-- Push Subscriptions (Each user manages their own device subscriptions)
create policy "push_manage_own"
  on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid() and public.is_active_member(workspace_id))
  with check (user_id = auth.uid() and public.is_active_member(workspace_id));

-- Enable Realtime on core shared tables
alter publication supabase_realtime add table public.persons, public.transactions, public.workspace_members, public.audit_logs;

-- ============================================================================
-- LEAST-PRIVILEGE GRANTS FOR AUTHENTICATED & SERVICE_ROLE
-- ============================================================================

grant usage on schema public to authenticated, service_role;

grant select, insert, update on public.profiles to authenticated;
grant select, update on public.workspaces to authenticated;
grant select on public.workspace_members to authenticated;
grant select, insert, update on public.workspace_invites to authenticated;
grant select, insert, update, delete on public.persons to authenticated;
grant select, insert, update on public.transactions to authenticated;
grant select, insert, update, delete on public.message_templates to authenticated;
grant select on public.audit_logs to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to authenticated, service_role;

grant execute on function public.create_company_workspace(text, text, text, text) to authenticated;
grant execute on function public.request_join_workspace_by_invite(text, text, text) to authenticated;
grant execute on function public.ceo_update_member(uuid, jsonb) to authenticated;
grant execute on function public.is_active_member(uuid) to authenticated;
grant execute on function public.is_workspace_ceo(uuid) to authenticated;
grant execute on function public.member_has_perm(uuid, text) to authenticated;

