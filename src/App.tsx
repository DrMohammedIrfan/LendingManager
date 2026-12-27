import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Plus,
  Search,
  Settings,
  BellRing,
  ArrowUpDown,
  Download,
  Upload,
  FileSpreadsheet,
  Share,
  X,
  Wallet,
  ShieldCheck,
  Sparkles,
  Cloud,
  Users,
  History,
  Clock,
  ShieldAlert
} from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import {
  db,
  ensureInitialized,
  exportFullBackupJson,
  exportTransactionsCsv,
  importBackupJson,
  seedSampleData,
  DEFAULT_SETTINGS
} from './db/database';
import type {
  AppSettings,
  AuditLogEntry,
  CurrencyCode,
  DebtTransaction,
  LanguageCode,
  Person,
  PersonWithSummary,
  ColorSemanticMode,
  WorkspaceInvite,
  WorkspaceMember
} from './types';
import { UI_STRINGS } from './i18n/translations';
import { buildPersonSummary, computeGlobalTotals, formatMoney, toLocalDateString } from './lib/ledger';
import { formatPhoneDisplay, toAsciiDigits } from './lib/phone';
import { canMember } from './lib/permissions';
import {
  cloudDeletePerson,
  cloudMergePersons,
  cloudRecordTransaction,
  cloudRestoreTransaction,
  cloudSettlePerson,
  cloudSoftDeleteTransaction,
  cloudUpdatePerson,
  cloudUpdateTransaction,
  fetchWorkspaceData,
  getCloudConfig,
  getCurrentUser,
  listMyMemberships,
  setActiveWorkspaceId,
  subscribeWorkspaceRealtime
} from './lib/cloudStore';
import { AddTransactionSheet } from './components/AddTransactionSheet';
import { PersonDetailScreen } from './components/PersonDetailScreen';
import { CloudAuthSheet } from './components/CloudAuthSheet';
import { TeamPermissionsSheet } from './components/TeamPermissionsSheet';
import { AuditLogSheet } from './components/AuditLogSheet';
import { Avatar, Sheet } from './components/Sheet';
import { WhatsAppIcon, getBalanceSemantics } from './components/Icons';
import { openWhatsApp } from './components/ShareSheets';
import { DEFAULT_OVERALL_TEMPLATE_CKB, interpolateOverallStatement } from './i18n/translations';

type Filter = 'all' | 'theyOwe' | 'iOwe' | 'overdue' | 'settled';
type SortKey = 'recent' | 'amount' | 'due' | 'name';

function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const file = new File([blob], filename, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  // On iPhone, the share sheet lets the user "Save to Files" / iCloud Drive
  if (/iPhone|iPad/.test(navigator.userAgent) && nav.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function App() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    ensureInitialized().then(() => setReady(true));
  }, []);

  const settings = useLiveQuery(() => db.settings.get('app_settings'), []) || DEFAULT_SETTINGS;
  const persons = useLiveQuery(() => db.persons.toArray(), []);
  const transactions = useLiveQuery(() => db.transactions.toArray(), []);

  const lang: LanguageCode = settings.language;
  const t = UI_STRINGS[lang];
  const colorMode: ColorSemanticMode = settings.colorMode;

  // Theme + direction
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'ckb' ? 'rtl' : 'ltr';
    const dark =
      settings.theme === 'dark' ||
      (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.classList.toggle('dark', dark);
  }, [lang, settings.theme]);

  const [unlocked, setUnlocked] = useState(false);
  const [openPersonId, setOpenPersonId] = useState<string | null>(null);
  const [addState, setAddState] = useState<{ personId?: string } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showOverdue, setShowOverdue] = useState(false);
  const [showCloudAuth, setShowCloudAuth] = useState(false);
  const [showTeam, setShowTeam] = useState(false);
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [initialInviteCode, setInitialInviteCode] = useState<string | undefined>();

  // v2 Cloud state
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [memberships, setMemberships] = useState<WorkspaceMember[]>([]);
  const [cloudPersons, setCloudPersons] = useState<Person[]>([]);
  const [cloudTxs, setCloudTxs] = useState<DebtTransaction[]>([]);
  const [cloudMembers, setCloudMembers] = useState<WorkspaceMember[]>([]);
  const [cloudInvites, setCloudInvites] = useState<WorkspaceInvite[]>([]);
  const [cloudAuditLogs, setCloudAuditLogs] = useState<AuditLogEntry[]>([]);

  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<SortKey>('recent');
  const [sortAsc, setSortAsc] = useState(false);
  const [query, setQuery] = useState('');
  const [toast, setToast] = useState('');
  const [currencyView, setCurrencyView] = useState<CurrencyCode>(settings.primaryCurrency);
  useEffect(() => {
    setCurrencyView(settings.primaryCurrency);
  }, [settings.primaryCurrency]);

  const [activeWsId, setActiveWsId] = useState<string | undefined>(() => getCloudConfig()?.activeWorkspaceId);
  const activeMember = useMemo(() => {
    if (!cloudUser || !activeWsId) return null;
    return memberships.find((m) => m.workspaceId === activeWsId) || null;
  }, [cloudUser, activeWsId, memberships]);

  const isCloudMode = Boolean(cloudUser && activeMember);
  const isCeo = activeMember?.role === 'CEO' && activeMember.status === 'ACTIVE';

  const refreshCloudSession = async () => {
    const cfg = getCloudConfig();
    if (!cfg) {
      setCloudUser(null);
      setMemberships([]);
      setActiveWsId(undefined);
      return;
    }
    const u = await getCurrentUser();
    setCloudUser(u);
    if (!u) {
      setMemberships([]);
      setActiveWsId(undefined);
      return;
    }
    const ms = await listMyMemberships();
    setMemberships(ms);
    let nextWsId = cfg.activeWorkspaceId;
    if (!nextWsId && ms.length > 0) {
      nextWsId = ms[0].workspaceId;
      setActiveWorkspaceId(nextWsId);
    }
    setActiveWsId(nextWsId);
  };

  const refreshCloudWorkspaceData = async () => {
    if (!activeMember || activeMember.status !== 'ACTIVE') return;
    const snap = await fetchWorkspaceData(activeMember.workspaceId, {
      isCeo: activeMember.role === 'CEO',
      canViewAudit: canMember(activeMember, 'canViewAuditLog')
    });
    setCloudPersons(snap.persons);
    setCloudTxs(snap.transactions);
    setCloudMembers(snap.members);
    setCloudInvites(snap.invites);
    setCloudAuditLogs(snap.auditLogs);
  };

  useEffect(() => {
    refreshCloudSession().catch(() => {});
    const params = new URLSearchParams(window.location.search);
    const inv = params.get('invite');
    const personParam = params.get('person');
    const openParam = params.get('open');
    if (inv) {
      setInitialInviteCode(inv.toUpperCase());
      setShowCloudAuth(true);
    }
    if (personParam) setOpenPersonId(personParam);
    if (openParam === 'team') setShowTeam(true);
  }, []);

  useEffect(() => {
    if (!activeMember || activeMember.status !== 'ACTIVE') return;
    const syncNow = () => {
      refreshCloudWorkspaceData().catch(() => {});
    };
    syncNow();
    const unsub = subscribeWorkspaceRealtime(activeMember.workspaceId, syncNow);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncNow();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', syncNow);
    window.addEventListener('online', syncNow);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') syncNow();
    }, 20000);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', syncNow);
      window.removeEventListener('online', syncNow);
      window.clearInterval(timer);
    };
  }, [activeMember?.workspaceId, activeMember?.status, activeMember?.role]);

  const effectivePersons = isCloudMode ? cloudPersons : persons;
  const effectiveTransactions = isCloudMode ? cloudTxs : transactions;
  const activeTransactions = useMemo(
    () => (effectiveTransactions || []).filter((tx) => !tx.deletedAt),
    [effectiveTransactions]
  );

  const showToast = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 2200);
  };

  const summaries: PersonWithSummary[] = useMemo(() => {
    if (!effectivePersons || !activeTransactions) return [];
    const byPerson = new Map<string, typeof activeTransactions>();
    for (const tx of activeTransactions) {
      const arr = byPerson.get(tx.personId) || [];
      arr.push(tx);
      byPerson.set(tx.personId, arr);
    }
    const today = toLocalDateString();
    return effectivePersons.map((p) => buildPersonSummary(p, byPerson.get(p.id) || [], today));
  }, [effectivePersons, activeTransactions]);

  const hasUSD = summaries.some((s) => s.usd.transactionCount > 0);
  const totals = computeGlobalTotals(summaries, currencyView);
  const overdueList = summaries.filter((s) => s.isOverdue);

  const list = useMemo(() => {
    const q = toAsciiDigits(query.trim().toLowerCase());
    const qDigits = q.replace(/\D/g, '').replace(/^0+/, '');
    let rows = summaries.filter((s) => {
      const open = s.iqd.netBalance !== 0 || s.usd.netBalance !== 0;
      const bal = currencyView === 'IQD' ? s.iqd.netBalance : s.usd.netBalance;
      switch (filter) {
        case 'theyOwe':
          return bal > 0;
        case 'iOwe':
          return bal < 0;
        case 'overdue':
          return s.isOverdue;
        case 'settled':
          return !open;
        default:
          return true;
      }
    });
    if (q) {
      const notesByPerson = new Map<string, string>();
      for (const tx of activeTransactions || []) {
        notesByPerson.set(tx.personId, (notesByPerson.get(tx.personId) || '') + ' ' + tx.note.toLowerCase());
      }
      rows = rows.filter((s) => {
        const p = s.person;
        const hay = [p.displayName, ...p.nameAliases].join(' ').toLowerCase();
        if (hay.includes(q)) return true;
        if (qDigits.length >= 3 && (p.phone1Normalized.includes(qDigits) || p.phone2Normalized.includes(qDigits))) return true;
        return (notesByPerson.get(p.id) || '').includes(q);
      });
    }
    const dir = sortAsc ? 1 : -1;
    rows.sort((a, b) => {
      switch (sort) {
        case 'amount': {
          const av = Math.abs(currencyView === 'IQD' ? a.iqd.netBalance : a.usd.netBalance);
          const bv = Math.abs(currencyView === 'IQD' ? b.iqd.netBalance : b.usd.netBalance);
          return (av - bv) * dir;
        }
        case 'due':
          return (a.effectiveDueDate || '9999-12-31').localeCompare(b.effectiveDueDate || '9999-12-31') * (sortAsc ? -1 : 1);
        case 'name':
          return a.person.displayName.localeCompare(b.person.displayName) * (sortAsc ? -1 : 1);
        default:
          return (a.lastActivityAt - b.lastActivityAt) * dir;
      }
    });
    return rows;
  }, [summaries, filter, query, sort, sortAsc, currencyView, transactions]);

  const lastBackup = settings.lastBackupAt;
  const needsBackupReminder =
    (transactions?.length || 0) > 0 && (!lastBackup || Date.now() - lastBackup > 7 * 86400000);

  const isIOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);
  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true);
  const showIosHint = isIOS && !isStandalone && !settings.dismissedIosInstallHint;

  if (!ready || !persons || !transactions) {
    return <div className="min-h-dvh flex items-center justify-center text-slate-400">…</div>;
  }

  if (settings.pinCode && !unlocked) {
    return <PinLock lang={lang} pin={settings.pinCode} onUnlock={() => setUnlocked(true)} />;
  }

  const openSummary = openPersonId ? summaries.find((s) => s.person.id === openPersonId) : undefined;
  const pendingStaffCount = cloudMembers.filter((m) => m.status === 'PENDING').length;

  if (isCloudMode && activeMember && activeMember.status !== 'ACTIVE') {
    return (
      <div className="min-h-dvh bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-6 text-center">
        <div className="max-w-sm w-full rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-xl border border-slate-200 dark:border-slate-800 space-y-4">
          {activeMember.status === 'PENDING' ? (
            <>
              <Clock className="w-12 h-12 text-amber-500 mx-auto" aria-hidden="true" />
              <h1 className="text-xl font-extrabold">{t.pendingApprovalTitle}</h1>
              <p className="text-sm text-slate-500">{t.pendingApprovalDesc}</p>
            </>
          ) : (
            <>
              <ShieldAlert className="w-12 h-12 text-rose-500 mx-auto" aria-hidden="true" />
              <h1 className="text-xl font-extrabold">{t.suspendedTitle}</h1>
              <p className="text-sm text-slate-500">{t.suspendedDesc}</p>
            </>
          )}
          <button
            type="button"
            onClick={() => refreshCloudSession()}
            className="w-full min-h-12 rounded-2xl bg-blue-600 text-white font-bold cursor-pointer"
          >
            {lang === 'ckb' ? 'پشکنینەوە' : 'Check Status'}
          </button>
          <button
            type="button"
            onClick={() => setShowCloudAuth(true)}
            className="w-full min-h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-bold cursor-pointer"
          >
            {t.cloudServerTitle}
          </button>
        </div>
        {showCloudAuth && (
          <CloudAuthSheet
            lang={lang}
            user={cloudUser}
            memberships={memberships}
            activeWorkspaceId={activeMember.workspaceId}
            initialInviteCode={initialInviteCode}
            onClose={() => setShowCloudAuth(false)}
            onAuthChanged={refreshCloudSession}
            onSwitchToLocal={() => refreshCloudSession()}
            onToast={showToast}
          />
        )}
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {openSummary ? (
        <PersonDetailScreen
          lang={lang}
          colorMode={colorMode}
          summary={openSummary}
          transactions={(effectiveTransactions || []).filter((tx) => tx.personId === openSummary.person.id)}
          allSummaries={summaries}
          currentMember={activeMember}
          auditLogs={cloudAuditLogs}
          onCloudSettle={
            isCloudMode && activeMember
              ? async (pid, cur) => {
                  await cloudSettlePerson(
                    activeMember.workspaceId,
                    pid,
                    (effectiveTransactions || []).filter((tx) => tx.personId === pid),
                    cur
                  );
                  await refreshCloudWorkspaceData();
                }
              : undefined
          }
          onCloudUpdateTx={
            isCloudMode
              ? async (txId, patch) => {
                  await cloudUpdateTransaction(txId, patch);
                  await refreshCloudWorkspaceData();
                }
              : undefined
          }
          onCloudDeleteTx={
            isCloudMode
              ? async (txId) => {
                  await cloudSoftDeleteTransaction(txId);
                  await refreshCloudWorkspaceData();
                }
              : undefined
          }
          onCloudRestoreTx={
            isCloudMode
              ? async (txId) => {
                  await cloudRestoreTransaction(txId);
                  await refreshCloudWorkspaceData();
                }
              : undefined
          }
          onCloudUpdatePerson={
            isCloudMode
              ? async (pid, patch) => {
                  await cloudUpdatePerson(pid, patch);
                  await refreshCloudWorkspaceData();
                }
              : undefined
          }
          onCloudMergePerson={
            isCloudMode
              ? async (src, tgt) => {
                  await cloudMergePersons(src, tgt);
                  await refreshCloudWorkspaceData();
                }
              : undefined
          }
          onCloudDeletePerson={
            isCloudMode
              ? async (pid) => {
                  await cloudDeletePerson(pid);
                  await refreshCloudWorkspaceData();
                }
              : undefined
          }
          onBack={() => setOpenPersonId(null)}
          onAdd={() => setAddState({ personId: openSummary.person.id })}
          onToast={showToast}
        />
      ) : (
        <div className="pb-safe-fab">
          {/* ---------- Header ---------- */}
          <header className="relative bg-gradient-to-br from-blue-800 via-blue-700 to-blue-600 text-white pt-safe px-4 pb-20 rounded-b-[2rem] shadow-md">
            <div className="flex items-center justify-between max-w-2xl mx-auto">
              <div className="flex items-center gap-2 min-w-0">
                <Wallet className="w-6 h-6 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <h1 className="text-xl font-extrabold leading-tight truncate">
                    {isCloudMode && activeMember?.workspace ? activeMember.workspace.name : t.appName}
                  </h1>
                  <p className="text-xs text-white/75 truncate">
                    {isCloudMode && activeMember
                      ? `${activeMember.displayName} · ${activeMember.role === 'CEO' ? t.roleCeo : activeMember.role === 'ACCOUNTANT' ? t.roleAccountant : activeMember.role === 'VIEWER' ? t.roleViewer : t.roleStaff}`
                      : t.appSubtitle}
                  </p>
                </div>
              </div>
              <div className="flex items-center shrink-0">
                {isCeo && (
                  <button
                    type="button"
                    onClick={() => {
                      refreshCloudWorkspaceData().catch(() => {});
                      setShowTeam(true);
                    }}
                    aria-label={t.teamPermissionsTitle}
                    className="relative min-w-11 min-h-11 flex items-center justify-center rounded-full hover:bg-white/15 cursor-pointer"
                  >
                    <Users className="w-5 h-5" />
                    {pendingStaffCount > 0 && (
                      <span className="absolute top-1 end-1 min-w-5 h-5 px-1 rounded-full bg-amber-400 text-slate-900 text-[11px] font-bold flex items-center justify-center tabular-nums">
                        {pendingStaffCount}
                      </span>
                    )}
                  </button>
                )}
                {isCloudMode && canMember(activeMember, 'canViewAuditLog') && (
                  <button
                    type="button"
                    onClick={() => {
                      refreshCloudWorkspaceData().catch(() => {});
                      setShowAuditLog(true);
                    }}
                    aria-label={t.auditLogTitle}
                    className="min-w-11 min-h-11 flex items-center justify-center rounded-full hover:bg-white/15 cursor-pointer"
                  >
                    <History className="w-5 h-5" />
                  </button>
                )}
                <button type="button" onClick={() => setShowOverdue(true)} aria-label={`${t.overdueModalTitle} (${overdueList.length})`} className="relative min-w-11 min-h-11 flex items-center justify-center rounded-full hover:bg-white/15 cursor-pointer">
                  <BellRing className="w-5 h-5" />
                  {overdueList.length > 0 && (
                    <span className="absolute top-1 end-1 min-w-5 h-5 px-1 rounded-full bg-rose-500 text-[11px] font-bold flex items-center justify-center tabular-nums">
                      {overdueList.length}
                    </span>
                  )}
                </button>
                <button type="button" onClick={() => setShowSettings(true)} aria-label={t.settingsTitle} className="min-w-11 min-h-11 flex items-center justify-center rounded-full hover:bg-white/15 cursor-pointer">
                  <Settings className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="max-w-2xl mx-auto mt-5 text-center">
              <p className="text-sm text-white/80">{t.netDebtsTitle}</p>
              <p className="text-3xl font-extrabold tabular-nums mt-1">
                {currencyView === 'USD' ? (
                  <bdi dir="ltr">
                    {totals.netOverall < 0 ? '−' : ''}${Math.abs(totals.netOverall).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                  </bdi>
                ) : (
                  <>
                    <bdi dir="ltr">
                      {totals.netOverall < 0 ? '−' : ''}
                      {Math.abs(Math.round(totals.netOverall)).toLocaleString('en-US')}
                    </bdi>{' '}
                    {lang === 'ckb' ? 'دینار' : 'IQD'}
                  </>
                )}
              </p>
              {hasUSD && (
                <div className="inline-flex mt-2 p-0.5 rounded-full bg-white/15">
                  {(['IQD', 'USD'] as CurrencyCode[]).map((c) => (
                    <button key={c} type="button" aria-pressed={currencyView === c} onClick={() => setCurrencyView(c)} className={`min-h-8 px-3 rounded-full text-xs font-bold cursor-pointer ${currencyView === c ? 'bg-white text-blue-700' : 'text-white/85'}`}>
                      {c === 'IQD' ? (lang === 'ckb' ? 'دینار' : 'IQD') : '$'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </header>

          <main className="px-4 -mt-14 max-w-2xl mx-auto relative z-10">
            {/* ---------- Summary card (tappable filters) ---------- */}
            <div className="grid grid-cols-2 gap-3 rounded-3xl bg-white dark:bg-slate-900 p-3 shadow-lg border border-slate-200/60 dark:border-slate-800">
              {(
                [
                  { f: 'theyOwe' as Filter, label: t.theyOweMeCard, value: totals.theyOweMeTotal, count: totals.theyOweMePeopleCount, sign: 1 },
                  { f: 'iOwe' as Filter, label: t.iOweThemCard, value: totals.iOweThemTotal, count: totals.iOweThemPeopleCount, sign: -1 }
                ]
              ).map((c) => {
                const sem = getBalanceSemantics(c.sign, colorMode);
                const active = filter === c.f;
                return (
                  <button key={c.f} type="button" aria-pressed={active} onClick={() => setFilter(active ? 'all' : c.f)} className={`flex flex-col justify-between rounded-2xl p-3 text-start cursor-pointer transition-colors border-2 ${active ? `${sem.bgClass} ${sem.borderClass}` : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}>
                    <p className="text-[11px] leading-snug font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-h-8">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${sem.dotClass}`} aria-hidden="true" />
                      <span>{c.label}</span>
                    </p>
                    <div>
                      <p className={`text-lg font-extrabold tabular-nums mt-1 ${sem.textClass}`}>{formatMoney(c.value, currencyView, lang)}</p>
                      <p className="text-xs text-slate-500 tabular-nums">{c.count} {t.peopleCount}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {isCeo && pendingStaffCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  refreshCloudWorkspaceData().catch(() => {});
                  setShowTeam(true);
                }}
                className="mt-3 w-full rounded-2xl bg-amber-100 dark:bg-amber-950/60 border-2 border-amber-400 dark:border-amber-700 p-3.5 flex items-center justify-between gap-2 text-sm font-extrabold text-amber-900 dark:text-amber-200 cursor-pointer text-start shadow-sm"
              >
                <span className="flex items-center gap-2">
                  <Users className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  {t.pendingRequestsSection} ({pendingStaffCount})
                </span>
                <span className="px-2.5 py-1 rounded-full bg-amber-500 text-white text-xs shrink-0">
                  {t.approveBtn}
                </span>
              </button>
            )}

            {showIosHint && (
              <div className="mt-3 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-3 flex gap-3">
                <Share className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 text-sm">
                  <p className="font-bold text-slate-900 dark:text-white">{t.iosInstallBannerTitle}</p>
                  <p className="text-slate-600 dark:text-slate-300">{t.iosInstallBannerDesc}</p>
                </div>
                <button type="button" aria-label={t.cancelBtn} onClick={() => db.settings.update('app_settings', { dismissedIosInstallHint: true })} className="min-w-11 min-h-11 flex items-center justify-center text-slate-500 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {needsBackupReminder && (
              <button type="button" onClick={() => setShowSettings(true)} className="mt-3 w-full rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3 flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300 cursor-pointer text-start">
                <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" /> {t.backupReminderBanner}
              </button>
            )}

            {/* ---------- Search + sort ---------- */}
            <div className="flex gap-2 mt-4">
              <div className="relative flex-1">
                <Search className="absolute top-1/2 -translate-y-1/2 start-3 w-5 h-5 text-slate-400" aria-hidden="true" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.searchPlaceholder} aria-label={t.searchPlaceholder} className="w-full min-h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ps-10 pe-3 text-sm outline-none focus:border-blue-500" />
              </div>
              <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort" className="h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 text-sm font-semibold py-0">
                <option value="recent">{t.sortRecent}</option>
                <option value="amount">{t.sortAmount}</option>
                <option value="due">{t.sortDueDate}</option>
                <option value="name">{t.sortName}</option>
              </select>
              <button type="button" onClick={() => setSortAsc((v) => !v)} aria-label="Toggle sort direction" aria-pressed={sortAsc} className="min-w-12 min-h-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center cursor-pointer">
                <ArrowUpDown className="w-5 h-5 text-slate-600 dark:text-slate-300" />
              </button>
            </div>

            {/* ---------- Filter pills ---------- */}
            <div className="flex gap-2 overflow-x-auto no-scrollbar py-3 -mx-4 px-4">
              {(
                [
                  ['all', t.filterAll],
                  ['theyOwe', t.filterTheyOwe],
                  ['iOwe', t.filterIOwe],
                  ['overdue', `${t.filterOverdue}${overdueList.length ? ` (${overdueList.length})` : ''}`],
                  ['settled', t.filterSettled]
                ] as [Filter, string][]
              ).map(([f, label]) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`shrink-0 min-h-10 px-4 rounded-full text-sm font-bold cursor-pointer border transition-colors ${filter === f ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'}`}>
                  {label}
                </button>
              ))}
            </div>

            {/* ---------- People list ---------- */}
            {summaries.length === 0 ? (
              <div className="text-center py-14">
                <div className="w-16 h-16 mx-auto rounded-full bg-blue-100 dark:bg-blue-950 flex items-center justify-center">
                  <Wallet className="w-8 h-8 text-blue-600" aria-hidden="true" />
                </div>
                <p className="font-bold text-lg mt-4">{t.emptyStateTitle}</p>
                <p className="text-sm text-slate-500 mt-1 max-w-xs mx-auto">{t.emptyStateDesc}</p>
                <button type="button" onClick={() => seedSampleData()} className="mt-5 min-h-11 px-4 rounded-xl text-sm font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 inline-flex items-center gap-2 cursor-pointer">
                  <Sparkles className="w-4 h-4" aria-hidden="true" /> {t.loadDemoDataBtn}
                </button>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {list.map((s) => (
                  <PersonCard key={s.person.id} s={s} lang={lang} colorMode={colorMode} onOpen={() => setOpenPersonId(s.person.id)} />
                ))}
                {list.length === 0 && <p className="text-center text-sm text-slate-500 py-10">{t.noSearchMatch}</p>}
              </ul>
            )}
          </main>

          {canMember(activeMember, 'canAddTransaction') && (
            <button type="button" onClick={() => setAddState({})} className="fixed bottom-safe-fab start-1/2 -translate-x-1/2 rtl:translate-x-1/2 z-30 min-h-14 px-6 rounded-full bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold shadow-xl shadow-blue-600/30 flex items-center gap-2 cursor-pointer">
              <Plus className="w-6 h-6" aria-hidden="true" /> {t.addTransactionBtn}
            </button>
          )}
        </div>
      )}

      {addState && (
        <AddTransactionSheet
          lang={lang}
          colorMode={colorMode}
          summaries={summaries}
          defaultCurrency={settings.primaryCurrency}
          presetPersonId={addState.personId}
          canAddNewPerson={canMember(activeMember, 'canAddEditPerson')}
          onRecordEntry={
            isCloudMode && activeMember
              ? async (input) => {
                  const res = await cloudRecordTransaction(
                    activeMember.workspaceId,
                    effectivePersons || [],
                    input
                  );
                  await refreshCloudWorkspaceData();
                  return res;
                }
              : undefined
          }
          onClose={() => setAddState(null)}
          onSaved={(pid, matched) => {
            setAddState(null);
            if (matched) showToast(lang === 'ckb' ? 'زیادکرا بۆ هەمان کەس (هەمان ژمارە)' : 'Added to the same person (same phone)');
            else showToast(lang === 'ckb' ? 'تۆمارکرا ✓' : 'Saved ✓');
            setOpenPersonId(pid);
          }}
        />
      )}

      {showOverdue && (
        <Sheet title={t.overdueModalTitle} onClose={() => setShowOverdue(false)} closeLabel={t.cancelBtn}>
          {overdueList.length === 0 ? (
            <p className="text-center text-slate-500 py-8">{t.noOverdueDesc}</p>
          ) : (
            <ul className="space-y-2">
              {overdueList.map((s) => (
                <PersonCard key={s.person.id} s={s} lang={lang} colorMode={colorMode} onOpen={() => { setShowOverdue(false); setOpenPersonId(s.person.id); }} />
              ))}
            </ul>
          )}
        </Sheet>
      )}

      {showSettings && (
        <SettingsSheet
          lang={lang}
          settings={settings}
          isCloudMode={isCloudMode}
          isCeo={isCeo}
          pendingStaffCount={pendingStaffCount}
          workspaceName={activeMember?.workspace?.name}
          canExport={canMember(activeMember, 'canExportBackup')}
          onOpenCloud={() => {
            setShowSettings(false);
            setShowCloudAuth(true);
          }}
          onOpenTeam={() => {
            setShowSettings(false);
            refreshCloudWorkspaceData().catch(() => {});
            setShowTeam(true);
          }}
          onClose={() => setShowSettings(false)}
          onToast={showToast}
        />
      )}

      {showCloudAuth && (
        <CloudAuthSheet
          lang={lang}
          user={cloudUser}
          memberships={memberships}
          activeWorkspaceId={activeMember?.workspaceId}
          initialInviteCode={initialInviteCode}
          onClose={() => setShowCloudAuth(false)}
          onAuthChanged={refreshCloudSession}
          onSwitchToLocal={() => refreshCloudSession()}
          onToast={showToast}
        />
      )}

      {showTeam && isCeo && activeMember && (
        <TeamPermissionsSheet
          lang={lang}
          workspaceId={activeMember.workspaceId}
          workspaceName={activeMember.workspace?.name || t.appName}
          members={cloudMembers}
          invites={cloudInvites}
          onClose={() => setShowTeam(false)}
          onRefresh={refreshCloudWorkspaceData}
          onToast={showToast}
        />
      )}

      {showAuditLog && activeMember && (
        <AuditLogSheet
          lang={lang}
          workspaceId={activeMember.workspaceId}
          userId={activeMember.userId}
          isCeo={isCeo}
          logs={cloudAuditLogs}
          members={cloudMembers}
          onClose={() => setShowAuditLog(false)}
          onOpenPerson={(pid) => setOpenPersonId(pid)}
          onToast={showToast}
        />
      )}

      {toast && (
        <div role="status" aria-live="polite" className="fixed top-[max(1rem,env(safe-area-inset-top))] inset-x-0 z-[80] flex justify-center pointer-events-none">
          <span className="rounded-full bg-slate-900/95 dark:bg-white text-white dark:text-slate-900 px-4 py-2.5 text-sm font-bold shadow-xl">{toast}</span>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

const PersonCard: React.FC<{ s: PersonWithSummary; lang: LanguageCode; colorMode: ColorSemanticMode; onOpen: () => void }> = ({ s, lang, colorMode, onOpen }) => {
  const t = UI_STRINGS[lang];
  const p = s.person;
  const balances = [s.iqd, s.usd].filter((c) => c.netBalance !== 0);
  const primaryBal = balances[0]?.netBalance ?? 0;
  const lastDate = toLocalDateString(new Date(s.lastActivityAt));

  const remind = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const tpl = (await db.templates.get('OVERALL_STATEMENT')) || DEFAULT_OVERALL_TEMPLATE_CKB;
    const cur = balances[0] || s.iqd;
    openWhatsApp(p.phone1Normalized, interpolateOverallStatement(tpl, p, cur, s.effectiveDueDate, lang));
  };

  return (
    <li>
      <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onOpen()} className="w-full flex items-center gap-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 p-3.5 text-start shadow-sm hover:shadow-md active:scale-[0.99] transition cursor-pointer">
        <Avatar name={p.displayName} color={p.avatarColor} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-bold truncate">{p.displayName}</span>
            {s.isOverdue && <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">{t.filterOverdue}</span>}
          </div>
          {p.phone1Normalized && <bdi dir="ltr" className="block text-xs text-slate-500 tabular-nums">{formatPhoneDisplay(p.phone1Normalized)}</bdi>}
          <p className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5">
            <span className="whitespace-nowrap">{s.totalTransactions} {t.txCountUnit}</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              {s.effectiveDueDate && primaryBal !== 0
                ? <>{primaryBal > 0 ? t.dueDateCollect : t.dueDateRepay}: <bdi dir="ltr">{s.effectiveDueDate}</bdi></>
                : <>{t.lastUpdated}: <bdi dir="ltr">{lastDate}</bdi></>}
            </span>
          </p>
          {s.lastActivityByName && (
            <p className="text-[10.5px] leading-tight mt-1 flex items-center gap-1 truncate">
              <span
                className={
                  s.lastActivityWasEdit
                    ? 'text-amber-700 dark:text-amber-300 font-semibold'
                    : 'text-slate-400 dark:text-slate-500'
                }
              >
                {s.lastActivityWasEdit ? t.lastEditByLabel : t.lastActivityByLabel}{' '}
                <strong className="font-bold text-slate-600 dark:text-slate-300">
                  {s.lastActivityByName}
                </strong>
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-col items-end gap-1">
          {balances.length === 0 ? (
            <span className="text-xs font-bold px-2 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">{t.settledBadge}</span>
          ) : (
            balances.map((c) => {
              const sem = getBalanceSemantics(c.netBalance, colorMode);
              return (
                <div key={c.currency} className="text-end">
                  <p className={`font-extrabold tabular-nums ${sem.textClass}`}>{formatMoney(Math.abs(c.netBalance), c.currency, lang)}</p>
                  <p className={`text-[11px] font-semibold flex items-center justify-end gap-0.5 ${sem.textClass}`}>
                    <sem.Icon className="w-3 h-3" aria-hidden="true" />
                    {c.netBalance > 0 ? t.theyOweYouBadge : t.youOweThemBadge}
                  </p>
                </div>
              );
            })
          )}
          {balances.length > 0 && (
            <button type="button" onClick={remind} aria-label={`${t.sendWhatsApp} — ${p.displayName}`} className="min-w-11 min-h-9 -me-1 rounded-full flex items-center justify-center text-[#1da851] hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer">
              <WhatsAppIcon className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </li>
  );
};

/* ------------------------------------------------------------------ */

const SettingsSheet: React.FC<{
  lang: LanguageCode;
  settings: AppSettings;
  isCloudMode: boolean;
  isCeo: boolean;
  pendingStaffCount: number;
  workspaceName?: string;
  canExport: boolean;
  onOpenCloud: () => void;
  onOpenTeam: () => void;
  onClose: () => void;
  onToast: (m: string) => void;
}> = ({ lang, settings, isCloudMode, isCeo, pendingStaffCount, workspaceName, canExport, onOpenCloud, onOpenTeam, onClose, onToast }) => {
  const t = UI_STRINGS[lang];
  const fileRef = useRef<HTMLInputElement>(null);
  const [pinDraft, setPinDraft] = useState('');
  const set = (patch: Partial<AppSettings>) => db.settings.update('app_settings', patch);

  const exportJson = async () => {
    const json = await exportFullBackupJson();
    downloadFile(json, `lending-backup-${toLocalDateString()}.json`, 'application/json');
  };
  const exportCsv = async () => {
    downloadFile(await exportTransactionsCsv(), `lending-${toLocalDateString()}.csv`, 'text/csv;charset=utf-8');
  };
  const onImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      await importBackupJson(await f.text());
      onToast(t.importSuccessToast);
    } catch (err) {
      onToast(String((err as Error).message));
    }
    e.target.value = '';
  };

  const seg = (active: boolean) => `flex-1 min-h-11 rounded-xl text-sm font-bold cursor-pointer ${active ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-500'}`;
  const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <div className="mb-4">
      <p className="text-sm font-bold text-slate-700 dark:text-slate-300 mb-1.5">{label}</p>
      {children}
    </div>
  );

  return (
    <Sheet title={t.settingsTitle} onClose={onClose} closeLabel={t.cancelBtn}>
      <section className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/30 p-3.5 mb-4">
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold text-sm flex items-center gap-2">
            <Cloud className="w-5 h-5 text-indigo-600" aria-hidden="true" />
            {t.cloudServerTitle}
          </p>
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${isCloudMode ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
            {isCloudMode ? (workspaceName || t.cloudModeOnlineBadge) : t.cloudModeLocalBadge}
          </span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t.cloudSetupDesc}</p>
        <button
          type="button"
          onClick={onOpenCloud}
          className="mt-2.5 w-full min-h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold cursor-pointer"
        >
          {t.cloudServerTitle}
        </button>
        {isCeo && (
          <button
            type="button"
            onClick={onOpenTeam}
            className="mt-2 w-full min-h-11 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Users className="w-4 h-4" aria-hidden="true" />
            <span>{t.teamPermissionsTitle}</span>
            {pendingStaffCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-900 text-xs font-extrabold tabular-nums">
                {pendingStaffCount}
              </span>
            )}
          </button>
        )}
      </section>

      {canExport && (
      <section className="rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900 p-3.5 mb-5">
        <p className="font-bold flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-blue-600" aria-hidden="true" /> {t.backupSectionTitle}</p>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t.backupSectionDesc}</p>
        <p className="text-xs text-slate-500 mt-1">{t.lastBackupLabel} <bdi dir="ltr">{settings.lastBackupAt ? new Date(settings.lastBackupAt).toLocaleString() : t.neverBackedUp}</bdi></p>
        <div className="grid grid-cols-1 gap-2 mt-3">
          <button type="button" onClick={exportJson} className="min-h-12 rounded-xl bg-blue-600 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"><Download className="w-4 h-4" aria-hidden="true" /> {t.exportJsonBtn}</button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => fileRef.current?.click()} className="min-h-12 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"><Upload className="w-4 h-4" aria-hidden="true" /> {t.importJsonBtn}</button>
            <button type="button" onClick={exportCsv} className="min-h-12 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"><FileSpreadsheet className="w-4 h-4" aria-hidden="true" /> {t.exportCsvBtn}</button>
          </div>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={onImport} />
        </div>
      </section>
      )}

      <Row label={t.languageLabel}>
        <div className="flex gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
          <button type="button" aria-pressed={lang === 'ckb'} onClick={() => set({ language: 'ckb' })} className={seg(lang === 'ckb')}>کوردی</button>
          <button type="button" aria-pressed={lang === 'en'} onClick={() => set({ language: 'en' })} className={seg(lang === 'en')}>English</button>
        </div>
      </Row>
      <Row label={t.themeLabel}>
        <div className="flex gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
          {(['light', 'dark', 'system'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={settings.theme === m} onClick={() => set({ theme: m })} className={seg(settings.theme === m)}>
              {m === 'light' ? t.themeLight : m === 'dark' ? t.themeDark : t.themeSystem}
            </button>
          ))}
        </div>
      </Row>
      <Row label={t.primaryCurrencyLabel}>
        <div className="flex gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
          {(['IQD', 'USD'] as CurrencyCode[]).map((c) => (
            <button key={c} type="button" aria-pressed={settings.primaryCurrency === c} onClick={() => set({ primaryCurrency: c })} className={seg(settings.primaryCurrency === c)}>{c === 'IQD' ? (lang === 'ckb' ? 'دینار' : 'IQD') : '$ USD'}</button>
          ))}
        </div>
      </Row>
      <Row label={t.colorModeLabel}>
        <div className="space-y-1.5">
          {(['asset_green', 'cashflow_wisebudget'] as ColorSemanticMode[]).map((m) => (
            <label key={m} className="flex items-center gap-2 min-h-11 rounded-xl px-3 bg-slate-100 dark:bg-slate-800 text-sm cursor-pointer">
              <input type="radio" name="colormode" checked={settings.colorMode === m} onChange={() => set({ colorMode: m })} className="w-5 h-5 accent-blue-600" />
              {m === 'asset_green' ? t.colorModeAsset : t.colorModeWise}
            </label>
          ))}
        </div>
      </Row>
      <Row label={t.pinLockLabel}>
        {settings.pinCode ? (
          <button type="button" onClick={() => set({ pinCode: undefined })} className="w-full min-h-12 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold cursor-pointer">{t.pinRemoveBtn}</button>
        ) : (
          <div className="flex gap-2">
            <input dir="ltr" inputMode="numeric" maxLength={4} value={pinDraft} onChange={(e) => setPinDraft(toAsciiDigits(e.target.value).replace(/\D/g, '').slice(0, 4))} placeholder="••••" aria-label={t.pinLockLabel} className="flex-1 min-h-12 rounded-xl bg-slate-100 dark:bg-slate-800 px-3 text-center text-xl tracking-[0.5em] tabular-nums" />
            <button type="button" disabled={pinDraft.length !== 4} onClick={() => { set({ pinCode: pinDraft }); setPinDraft(''); }} className="min-h-12 px-4 rounded-xl bg-blue-600 disabled:opacity-40 text-white font-bold cursor-pointer">{t.pinSetBtn}</button>
          </div>
        )}
      </Row>
    </Sheet>
  );
};

/* ------------------------------------------------------------------ */

const PinLock: React.FC<{ lang: LanguageCode; pin: string; onUnlock: () => void }> = ({ lang, pin, onUnlock }) => {
  const t = UI_STRINGS[lang];
  const [val, setVal] = useState('');
  const [err, setErr] = useState(false);
  const press = (d: string) => {
    const next = (val + d).slice(0, 4);
    setVal(next);
    setErr(false);
    if (next.length === 4) {
      if (next === pin) onUnlock();
      else {
        setErr(true);
        setTimeout(() => setVal(''), 350);
      }
    }
  };
  return (
    <div className="min-h-dvh flex flex-col items-center justify-center bg-gradient-to-br from-blue-800 to-blue-600 text-white px-6">
      <Wallet className="w-12 h-12 mb-3" aria-hidden="true" />
      <p className="text-lg font-bold mb-5">{t.pinPromptTitle}</p>
      <div dir="ltr" className={`flex gap-3 mb-8 ${err ? 'animate-pulse' : ''}`}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`w-4 h-4 rounded-full ${i < val.length ? (err ? 'bg-rose-400' : 'bg-white') : 'bg-white/30'}`} />
        ))}
      </div>
      <div dir="ltr" className="grid grid-cols-3 gap-4">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) =>
          k === '' ? <span key={i} /> : (
            <button key={i} type="button" onClick={() => (k === '⌫' ? setVal((v) => v.slice(0, -1)) : press(k))} className="w-18 h-18 rounded-full bg-white/15 hover:bg-white/25 active:bg-white/35 text-2xl font-bold cursor-pointer">
              {k}
            </button>
          )
        )}
      </div>
    </div>
  );
};
