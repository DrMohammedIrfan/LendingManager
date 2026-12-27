import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  ShieldCheck,
  UserPlus,
  X,
  Ban,
  RotateCcw,
  RefreshCw
} from 'lucide-react';
import type {
  LanguageCode,
  MemberPermissions,
  MemberRole,
  PermissionKey,
  WorkspaceInvite,
  WorkspaceMember
} from '../types';
import { UI_STRINGS } from '../i18n/translations';
import { ROLE_PRESETS } from '../lib/permissions';
import { cloudCreateInvite, cloudRevokeInvite, cloudUpdateMember } from '../lib/cloudStore';
import { formatPhoneDisplay } from '../lib/phone';
import { Avatar, Sheet } from './Sheet';
import { WhatsAppIcon } from './Icons';
import { openWhatsApp } from './ShareSheets';

interface Props {
  lang: LanguageCode;
  workspaceId: string;
  workspaceName: string;
  members: WorkspaceMember[];
  invites: WorkspaceInvite[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const TeamPermissionsSheet: React.FC<Props> = ({
  lang,
  workspaceId,
  workspaceName,
  members,
  invites,
  onClose,
  onRefresh,
  onToast
}) => {
  const t = UI_STRINGS[lang];
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [targetPhone, setTargetPhone] = useState('');
  const [presetRole, setPresetRole] = useState<Exclude<MemberRole, 'CEO'>>('ACCOUNTANT');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    onRefresh().catch(() => {});
  }, []);

  const pending = members.filter((m) => m.status === 'PENDING');
  const activeOrSuspended = members.filter((m) => m.status === 'ACTIVE' || m.status === 'SUSPENDED');
  const activeInvites = invites.filter((i) => !i.isRevoked && !i.usedAt && new Date(i.expiresAt) > new Date());

  const permLabels: { key: PermissionKey; label: string }[] = [
    { key: 'canAddTransaction', label: t.permAddTx },
    { key: 'canEditTransaction', label: t.permEditTx },
    { key: 'canDeleteTransaction', label: t.permDeleteTx },
    { key: 'canAddEditPerson', label: t.permManagePeople },
    { key: 'canDeletePerson', label: t.permDeletePerson },
    { key: 'canSettleBalance', label: t.permSettle },
    { key: 'canExportBackup', label: t.permExport },
    { key: 'canViewAuditLog', label: t.permAudit }
  ];

  const handleTogglePerm = async (m: WorkspaceMember, key: PermissionKey) => {
    setBusy(true);
    try {
      await cloudUpdateMember(m.id, { [key]: !m[key] });
      await onRefresh();
    } catch (err) {
      onToast(String((err as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const handleRolePreset = async (m: WorkspaceMember, role: Exclude<MemberRole, 'CEO'>) => {
    setBusy(true);
    try {
      await cloudUpdateMember(m.id, { role, ...ROLE_PRESETS[role] });
      await onRefresh();
    } catch (err) {
      onToast(String((err as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const handleStatus = async (m: WorkspaceMember, status: 'ACTIVE' | 'SUSPENDED' | 'REJECTED') => {
    setBusy(true);
    try {
      await cloudUpdateMember(m.id, { status });
      await onRefresh();
      if (status === 'ACTIVE' && m.status === 'PENDING') {
        onToast(`${m.displayName} ✓`);
      }
    } catch (err) {
      onToast(String((err as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const buildInviteUrl = (code: string) => {
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?invite=${code}`;
  };

  const sendInviteWhatsApp = (inv: WorkspaceInvite) => {
    const link = buildInviteUrl(inv.code);
    const msg =
      lang === 'ckb'
        ? `سڵاو ${inv.label || ''}\nبانگهێشت کراویت بۆ کارکردن لە تۆماری (${workspaceName}) لە بەرنامەی قەرزەکانم.\nبەم لینکە بچۆرە ژوورەوە و بە ژمارەی مۆبایلەکەت هەژمار دروست بکە:\n${link}\nیان کۆدەکە بنووسە: ${inv.code}`
        : `Hi ${inv.label || ''},\nYou're invited to join (${workspaceName}) on LendingManager.\nOpen this link and sign up with your phone number:\n${link}\nOr enter code: ${inv.code}`;
    openWhatsApp(inv.targetPhoneNormalized, msg);
  };

  const handleCreateInvite = async (sendWa: boolean) => {
    setBusy(true);
    try {
      const perms: Partial<MemberPermissions> = ROLE_PRESETS[presetRole];
      const inv = await cloudCreateInvite({
        workspaceId,
        label: label || (presetRole === 'ACCOUNTANT' ? t.roleAccountant : t.roleStaff),
        targetRawPhone: targetPhone,
        presetRole,
        presetPermissions: perms
      });
      setLabel('');
      setTargetPhone('');
      await onRefresh();
      if (sendWa) {
        sendInviteWhatsApp(inv);
      } else {
        await navigator.clipboard?.writeText(buildInviteUrl(inv.code));
        onToast(t.copiedToast);
      }
    } catch (err) {
      onToast(String((err as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'w-full min-h-11 rounded-xl bg-slate-100 dark:bg-slate-800 px-3 text-base text-slate-900 dark:text-white outline-none';

  return (
    <Sheet title={t.teamPermissionsTitle} onClose={onClose} closeLabel={t.cancelBtn}>
      {/* 1. Pending Requests for CEO Approval */}
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-bold text-slate-500">
          {pending.length > 0 ? `${t.pendingRequestsSection} (${pending.length})` : t.activeStaffSection}
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onRefresh();
            } finally {
              setBusy(false);
            }
          }}
          aria-label="Refresh"
          className="min-h-9 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
          {lang === 'ckb' ? 'نوێکردنەوە' : 'Refresh'}
        </button>
      </div>
      {pending.length > 0 && (
        <section className="mb-5">
          <p className="text-xs font-bold text-amber-700 dark:text-amber-300 mb-2">
            {t.pendingRequestsSection} ({pending.length})
          </p>
          <div className="space-y-2">
            {pending.map((m) => (
              <div key={m.id} className="rounded-2xl border-2 border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-3">
                <div className="flex items-center gap-3">
                  <Avatar name={m.displayName} color="#D97706" size="sm" />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-sm truncate">{m.displayName}</p>
                    <bdi dir="ltr" className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                      {formatPhoneDisplay(m.phoneNormalized) || '—'}
                    </bdi>
                  </div>
                </div>
                <div className="flex gap-2 mt-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatus(m, 'ACTIVE')}
                    className="flex-1 min-h-11 rounded-xl bg-emerald-600 text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                    {t.approveBtn}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatus(m, 'REJECTED')}
                    className="min-h-11 px-4 rounded-xl bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-sm font-bold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                    {t.rejectBtn}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 2. Invite New Employee via WhatsApp */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 mb-5 space-y-2.5">
        <p className="font-bold text-sm flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-blue-600" aria-hidden="true" />
          {t.inviteEmployeeSection}
        </p>
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={t.inviteEmployeeLabel}
          className={inputCls}
        />
        <div dir="ltr" className="flex gap-2">
          <span className="min-h-11 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center font-bold text-xs text-slate-600 dark:text-slate-300 shrink-0">
            +964
          </span>
          <input
            dir="ltr"
            inputMode="tel"
            value={targetPhone}
            onChange={(e) => setTargetPhone(e.target.value)}
            placeholder={t.phonePlaceholder}
            className={`${inputCls} tabular-nums`}
          />
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(['ACCOUNTANT', 'STAFF', 'VIEWER'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setPresetRole(r)}
              className={`min-h-10 rounded-xl text-xs font-bold border cursor-pointer ${
                presetRole === r
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {r === 'ACCOUNTANT' ? t.roleAccountant : r === 'STAFF' ? t.roleStaff : t.roleViewer}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleCreateInvite(true)}
            className="flex-1 min-h-11 rounded-xl bg-[#25D366] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <WhatsAppIcon className="w-4 h-4" />
            {t.inviteViaWhatsAppBtn}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleCreateInvite(false)}
            aria-label={t.createInviteBtn}
            className="min-h-11 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Copy className="w-4 h-4" aria-hidden="true" />
            {t.createInviteBtn}
          </button>
        </div>

        {activeInvites.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
            <p className="text-[11px] font-bold text-slate-500">{t.activeInvitesLabel}</p>
            {activeInvites.map((inv) => (
              <div key={inv.code} className="flex items-center justify-between gap-2 text-xs bg-slate-50 dark:bg-slate-800/60 rounded-xl px-2.5 py-2">
                <div className="min-w-0">
                  <span className="font-mono font-bold text-blue-700 dark:text-blue-300">{inv.code}</span>
                  {inv.label && <span className="text-slate-500 ms-2">{inv.label}</span>}
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => sendInviteWhatsApp(inv)} className="px-2 py-1 rounded-lg bg-[#25D366]/15 text-[#16a34a] font-bold cursor-pointer">
                    WA
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await cloudRevokeInvite(inv.code);
                      await onRefresh();
                    }}
                    className="px-2 py-1 rounded-lg text-rose-600 font-bold cursor-pointer"
                  >
                    {t.revokeBtn}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Active & Suspended Team Members with Granular Toggles */}
      <section>
        <p className="text-xs font-bold text-slate-500 mb-2">
          {t.activeStaffSection} ({activeOrSuspended.length})
        </p>
        <div className="space-y-2.5">
          {activeOrSuspended.map((m) => {
            const isCeo = m.role === 'CEO';
            const isExpanded = expandedId === m.id;
            return (
              <div key={m.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <button
                  type="button"
                  onClick={() => !isCeo && setExpandedId(isExpanded ? null : m.id)}
                  className="w-full p-3 flex items-center gap-3 text-start cursor-pointer"
                >
                  <Avatar name={m.displayName} color={isCeo ? '#1D4ED8' : m.status === 'SUSPENDED' ? '#64748B' : '#059669'} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm truncate">{m.displayName}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isCeo ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300' : m.status === 'SUSPENDED' ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                        {isCeo ? t.roleCeo : m.status === 'SUSPENDED' ? t.suspendedTitle : m.role === 'ACCOUNTANT' ? t.roleAccountant : m.role === 'VIEWER' ? t.roleViewer : t.roleStaff}
                      </span>
                    </div>
                    {m.phoneNormalized && (
                      <bdi dir="ltr" className="text-xs text-slate-500 tabular-nums">
                        {formatPhoneDisplay(m.phoneNormalized)}
                      </bdi>
                    )}
                  </div>
                  {!isCeo && (
                    <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                  )}
                  {isCeo && <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0" aria-hidden="true" />}
                </button>

                {!isCeo && isExpanded && (
                  <div className="px-3 pb-3 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['ACCOUNTANT', 'STAFF', 'VIEWER'] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          disabled={busy}
                          onClick={() => handleRolePreset(m, r)}
                          className={`min-h-9 rounded-lg text-xs font-bold border cursor-pointer ${
                            m.role === r ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700' : 'border-slate-200 dark:border-slate-700 text-slate-500'
                          }`}
                        >
                          {r === 'ACCOUNTANT' ? t.roleAccountant : r === 'STAFF' ? t.roleStaff : t.roleViewer}
                        </button>
                      ))}
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {permLabels.map(({ key, label: pLabel }) => (
                        <label key={key} className="flex items-center justify-between min-h-11 py-1 text-sm cursor-pointer">
                          <span className="text-slate-700 dark:text-slate-200">{pLabel}</span>
                          <input
                            type="checkbox"
                            disabled={busy}
                            checked={Boolean(m[key])}
                            onChange={() => handleTogglePerm(m, key)}
                            className="w-5 h-5 accent-blue-600"
                          />
                        </label>
                      ))}
                    </div>

                    {m.status === 'ACTIVE' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStatus(m, 'SUSPENDED')}
                        className="w-full min-h-11 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Ban className="w-4 h-4" aria-hidden="true" />
                        {t.suspendBtn}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStatus(m, 'ACTIVE')}
                        className="w-full min-h-11 rounded-xl bg-emerald-600 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" aria-hidden="true" />
                        {t.activateBtn}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </Sheet>
  );
};
