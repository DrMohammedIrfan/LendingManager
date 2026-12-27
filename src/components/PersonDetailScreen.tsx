import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  ChevronLeft,
  Phone,
  Share2,
  FileText,
  MoreVertical,
  Plus,
  Search,
  CheckCheck,
  LayoutList,
  Table2,
  Pencil,
  Trash2,
  AlertTriangle,
  Palette,
  RotateCcw,
  History
} from 'lucide-react';
import type {
  AuditLogEntry,
  ColorSemanticMode,
  CurrencyCode,
  DebtTransaction,
  EnrichedTransaction,
  LanguageCode,
  Person,
  PersonWithSummary,
  TransactionType,
  WorkspaceMember
} from '../types';
import { TRANSACTION_PALETTE } from '../types';
import { UI_STRINGS, getTxTypeLabel } from '../i18n/translations';
import {
  enrichTransactionsWithRunningBalance,
  formatMoney,
  formatTxDateTime,
  toLocalDateString
} from '../lib/ledger';
import { formatPhoneDisplay, normalizePhone, findPersonByPhone } from '../lib/phone';
import { canMember } from '../lib/permissions';
import { db, mergePersonRecords, settlePersonBalance } from '../db/database';
import { Avatar, Sheet } from './Sheet';
import { WhatsAppIcon, getBalanceSemantics } from './Icons';
import { PrintSheet, ShareSheet, TemplateStudioSheet, openWhatsApp } from './ShareSheets';
import { AuditLogSheet } from './AuditLogSheet';
import { interpolateOverallStatement, DEFAULT_OVERALL_TEMPLATE_CKB } from '../i18n/translations';

interface Props {
  lang: LanguageCode;
  colorMode: ColorSemanticMode;
  summary: PersonWithSummary;
  transactions: DebtTransaction[];
  allSummaries: PersonWithSummary[];
  currentMember?: WorkspaceMember | null;
  auditLogs?: AuditLogEntry[];
  onCloudSettle?: (personId: string, currency: CurrencyCode) => Promise<void>;
  onCloudUpdateTx?: (txId: string, patch: Partial<{ amount: number; note: string; type: TransactionType; txDate: string; colorTag: string | null }>) => Promise<void>;
  onCloudDeleteTx?: (txId: string) => Promise<void>;
  onCloudRestoreTx?: (txId: string) => Promise<void>;
  onCloudUpdatePerson?: (personId: string, patch: Partial<{ displayName: string; nameAliases: string[]; phone1Normalized: string; phone2Normalized: string; creditLimitIQD: number | null; dueDate: string | null }>) => Promise<void>;
  onCloudMergePerson?: (source: Person, target: Person) => Promise<void>;
  onCloudDeletePerson?: (personId: string) => Promise<void>;
  onBack: () => void;
  onAdd: () => void;
  onToast: (m: string) => void;
}

export const PersonDetailScreen: React.FC<Props> = ({
  lang,
  colorMode,
  summary,
  transactions,
  allSummaries,
  currentMember,
  auditLogs = [],
  onCloudSettle,
  onCloudUpdateTx,
  onCloudDeleteTx,
  onCloudRestoreTx,
  onCloudUpdatePerson,
  onCloudMergePerson,
  onCloudDeletePerson,
  onBack,
  onAdd,
  onToast
}) => {
  const t = UI_STRINGS[lang];
  const { person } = summary;
  const BackIcon = lang === 'ckb' ? ChevronRight : ChevronLeft;

  const isCeo = !currentMember || currentMember.role === 'CEO';
  const canAddTx = canMember(currentMember, 'canAddTransaction');
  const canEditTx = canMember(currentMember, 'canEditTransaction');
  const canDeleteTx = canMember(currentMember, 'canDeleteTransaction');
  const canSettle = canMember(currentMember, 'canSettleBalance');
  const canManagePerson = canMember(currentMember, 'canAddEditPerson');
  const canDeletePerson = canMember(currentMember, 'canDeletePerson');
  const [showDeleted, setShowDeleted] = useState(false);
  const [historyTxId, setHistoryTxId] = useState<string | null>(null);

  const usedCurrencies: CurrencyCode[] = (['IQD', 'USD'] as CurrencyCode[]).filter(
    (c) => (c === 'IQD' ? summary.iqd : summary.usd).transactionCount > 0
  );
  const [currency, setCurrency] = useState<CurrencyCode>(usedCurrencies[0] || 'IQD');
  const cur = currency === 'IQD' ? summary.iqd : summary.usd;

  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [query, setQuery] = useState('');
  const [newestFirst, setNewestFirst] = useState(true);

  const [shareTx, setShareTx] = useState<EnrichedTransaction | null | undefined>(undefined);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showPrint, setShowPrint] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [confirmSettle, setConfirmSettle] = useState(false);
  const [editTx, setEditTx] = useState<EnrichedTransaction | null>(null);
  const [printData, setPrintData] = useState<{ rows: EnrichedTransaction[]; format: 'detailed' | 'compact'; from: string; to: string } | null>(null);

  const activeTxs = useMemo(() => transactions.filter((tx) => !tx.deletedAt), [transactions]);
  const deletedTxs = useMemo(() => transactions.filter((tx) => Boolean(tx.deletedAt)), [transactions]);
  const enriched = useMemo(() => enrichTransactionsWithRunningBalance(activeTxs), [activeTxs]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let rows = enriched.filter((e) => e.currency === currency);
    if (q) {
      rows = rows.filter(
        (e) =>
          e.note.toLowerCase().includes(q) ||
          String(e.amount).includes(q.replace(/,/g, '')) ||
          getTxTypeLabel(e.type, lang).includes(q) ||
          e.txDate.includes(q)
      );
    }
    return newestFirst ? [...rows].reverse() : rows;
  }, [enriched, currency, query, newestFirst, lang]);

  const sem = getBalanceSemantics(cur.netBalance, colorMode);
  const statusText =
    cur.netBalance > 0 ? t.theyOweYouBadge : cur.netBalance < 0 ? t.youOweThemBadge : t.settledBadge;
  const limit = currency === 'IQD' ? person.creditLimitIQD : person.creditLimitUSD;
  const limitExceeded = currency === 'IQD' ? summary.isCreditLimitExceededIQD : summary.isCreditLimitExceededUSD;
  const paidPct =
    cur.netBalance === 0
      ? 100
      : cur.netBalance > 0
      ? Math.min(100, Math.round((cur.totalReceivedBack / Math.max(1, cur.totalLentPrincipal)) * 100))
      : Math.min(100, Math.round((cur.totalPaidBack / Math.max(1, cur.totalBorrowedPrincipal)) * 100));

  const quickWhatsApp = async () => {
    const tpl = (await db.templates.get('OVERALL_STATEMENT')) || DEFAULT_OVERALL_TEMPLATE_CKB;
    openWhatsApp(person.phone1Normalized, interpolateOverallStatement(tpl, person, cur, summary.effectiveDueDate, lang));
  };

  const doSettle = async () => {
    if (onCloudSettle) await onCloudSettle(person.id, currency);
    else await settlePersonBalance(person.id, currency);
    setConfirmSettle(false);
    onToast(t.settledBadge);
  };

  const deleteTx = async (tx: EnrichedTransaction) => {
    if (!window.confirm(t.deleteTxConfirm)) return;
    if (onCloudDeleteTx) {
      await onCloudDeleteTx(tx.id);
    } else {
      await db.transactions.delete(tx.id);
      await db.persons.update(person.id, { updatedAt: Date.now() });
    }
  };

  const setTxColor = async (tx: EnrichedTransaction, color?: string) => {
    if (onCloudUpdateTx) {
      await onCloudUpdateTx(tx.id, { colorTag: color ?? null });
    } else {
      await db.transactions.update(tx.id, { colorTag: color });
    }
  };

  const handlePrint = (opts: { from: string; to: string; format: 'detailed' | 'compact' }) => {
    const rows = enriched.filter((e) => {
      const d = toLocalDateString(new Date(e.txDate));
      return e.currency === currency && d >= opts.from && d <= opts.to;
    });
    setShowPrint(false);
    setShareTx(undefined);
    setPrintData({ rows, ...opts });
    setTimeout(() => {
      window.print();
      setPrintData(null);
    }, 150);
  };

  const iconBtn =
    'min-w-10 min-h-11 flex items-center justify-center rounded-full text-white hover:bg-white/15 active:bg-white/25 cursor-pointer shrink-0';

  const firstDate = enriched[0] ? toLocalDateString(new Date(enriched[0].txDate)) : toLocalDateString();

  return (
    <div className="min-h-dvh pb-safe-fab">
      {/* ---------- Header ---------- */}
      <header className="no-print sticky top-0 z-30 bg-gradient-to-br from-blue-800 to-blue-600 text-white pt-safe px-2 pb-3 shadow-md">
        <div className="flex items-center gap-1">
          <button type="button" onClick={onBack} aria-label="Back" className={iconBtn}>
            <BackIcon className="w-6 h-6" />
          </button>
          <div className="flex-1 min-w-0 px-1">
            <h1 className="text-base font-bold truncate">{person.displayName}</h1>
            {person.phone1Normalized && (
              <bdi dir="ltr" className="block text-xs text-white/80 tabular-nums whitespace-nowrap truncate">
                {formatPhoneDisplay(person.phone1Normalized)}
              </bdi>
            )}
          </div>
          <button type="button" onClick={quickWhatsApp} aria-label={t.sendWhatsApp} className={iconBtn}>
            <WhatsAppIcon className="w-5 h-5" />
          </button>
          {person.phone1Normalized && (
            <a href={`tel:${person.phone1Normalized}`} aria-label={t.callPerson} className={iconBtn}>
              <Phone className="w-5 h-5" />
            </a>
          )}
          <button type="button" onClick={() => setShareTx(null)} aria-label={t.shareSheetTitle} className={iconBtn}>
            <Share2 className="w-5 h-5" />
          </button>
          <button type="button" onClick={() => setShowTemplates(true)} aria-label={t.templateStudioTitle} className={iconBtn}>
            <FileText className="w-5 h-5" />
          </button>
          {(canManagePerson || canDeletePerson) && (
            <button type="button" onClick={() => setShowEdit(true)} aria-label={t.editPersonTitle} className={iconBtn}>
              <MoreVertical className="w-5 h-5" />
            </button>
          )}
        </div>
        {person.nameAliases.length > 0 && (
          <p className="px-3 mt-1 text-xs text-white/70 truncate">
            {lang === 'ckb' ? 'ناوەکانی تر: ' : 'Also known as: '}
            {person.nameAliases.join('، ')}
          </p>
        )}
      </header>

      <main className="no-print px-4 pt-4 max-w-2xl mx-auto">
        {usedCurrencies.length > 1 && (
          <div role="tablist" className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800 mb-3">
            {usedCurrencies.map((c) => (
              <button key={c} role="tab" aria-selected={currency === c} type="button" onClick={() => setCurrency(c)} className={`min-h-11 rounded-xl text-sm font-bold cursor-pointer ${currency === c ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-500'}`}>
                {c === 'IQD' ? (lang === 'ckb' ? 'دینار' : 'IQD') : '$ USD'}
              </button>
            ))}
          </div>
        )}

        {/* ---------- Summary ---------- */}
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className={`rounded-2xl ${sem.bgClass} p-4 text-center`}>
            <p className={`text-sm font-bold flex items-center justify-center gap-1 ${sem.textClass}`}>
              <sem.Icon className="w-4 h-4" aria-hidden="true" /> {t.remainingCol} · {statusText}
            </p>
            <p className={`text-3xl font-extrabold tabular-nums mt-1 ${sem.textClass}`}>
              {formatMoney(Math.abs(cur.netBalance), currency, lang)}
            </p>
            {summary.effectiveDueDate && cur.netBalance !== 0 && (
              <p className={`text-xs mt-1 font-semibold ${summary.isOverdue ? 'text-rose-600' : 'text-slate-500'}`}>
                {cur.netBalance > 0 ? t.dueDateCollect : t.dueDateRepay}: <bdi dir="ltr">{summary.effectiveDueDate}</bdi>
              </p>
            )}
          </div>

          <div className="mt-3 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={paidPct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${paidPct}%` }} />
          </div>
          <p className="text-xs text-slate-500 mt-1 text-center tabular-nums">{paidPct}% {lang === 'ckb' ? 'گەڕێندراوەتەوە' : 'repaid'}</p>

          <div className="grid grid-cols-3 gap-2 mt-3 text-center">
            <Stat label={t.totalGivenCol} value={formatMoney(cur.totalGiven, currency, lang)} />
            <Stat label={t.totalReceivedCol} value={formatMoney(cur.totalReceived, currency, lang)} />
            <Stat label={t.txCountUnit} value={String(cur.transactionCount)} />
          </div>

          {limit ? (
            <div className={`mt-3 rounded-xl p-2.5 text-xs font-semibold flex items-center gap-2 ${limitExceeded ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' : 'bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
              {limitExceeded && <AlertTriangle className="w-4 h-4" aria-hidden="true" />}
              {limitExceeded ? t.creditLimitWarning : t.creditLimitLabel}: {formatMoney(limit, currency, lang)}
            </div>
          ) : null}

          {cur.netBalance !== 0 && canSettle && (
            <button type="button" onClick={() => setConfirmSettle(true)} className="mt-3 w-full min-h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-2 cursor-pointer">
              <CheckCheck className="w-5 h-5" aria-hidden="true" /> {t.settleAllBtn}
            </button>
          )}
        </section>

        {/* ---------- Toolbar ---------- */}
        <div className="flex items-center gap-2 mt-5 mb-3">
          <div className="relative flex-1">
            <Search className="absolute top-1/2 -translate-y-1/2 start-3 w-4 h-4 text-slate-400" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.searchInLedger} aria-label={t.searchInLedger} className="w-full min-h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ps-9 pe-3 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500" />
          </div>
          <div role="tablist" className="flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
            <button type="button" role="tab" aria-selected={view === 'cards'} aria-label={t.showAsCards} onClick={() => setView('cards')} className={`min-w-10 min-h-9 rounded-lg flex items-center justify-center cursor-pointer ${view === 'cards' ? 'bg-white dark:bg-slate-950 text-blue-700 shadow-sm' : 'text-slate-500'}`}>
              <LayoutList className="w-4 h-4" />
            </button>
            <button type="button" role="tab" aria-selected={view === 'table'} aria-label={t.showAsTable} onClick={() => setView('table')} className={`min-w-10 min-h-9 rounded-lg flex items-center justify-center cursor-pointer ${view === 'table' ? 'bg-white dark:bg-slate-950 text-blue-700 shadow-sm' : 'text-slate-500'}`}>
              <Table2 className="w-4 h-4" />
            </button>
          </div>
          <button type="button" onClick={() => setNewestFirst((v) => !v)} className="min-h-11 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
            {newestFirst ? (lang === 'ckb' ? 'نوێترین' : 'Newest') : (lang === 'ckb' ? 'کۆنترین' : 'Oldest')}
          </button>
        </div>

        {isCeo && deletedTxs.length > 0 && (
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              onClick={() => setShowDeleted((v) => !v)}
              className={`min-h-9 px-3 rounded-full text-xs font-bold border cursor-pointer ${
                showDeleted
                  ? 'bg-rose-600 border-rose-600 text-white'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-rose-600'
              }`}
            >
              {t.showDeletedToggle} ({deletedTxs.length})
            </button>
          </div>
        )}

        {/* ---------- Ledger ---------- */}
        {view === 'cards' ? (
          <ul className="space-y-3">
            {visible.map((tx) => (
              <TxCard
                key={tx.id}
                tx={tx}
                lang={lang}
                colorMode={colorMode}
                canEdit={canEditTx}
                canDelete={canDeleteTx}
                onShare={() => setShareTx(tx)}
                onEdit={() => setEditTx(tx)}
                onDelete={() => deleteTx(tx)}
                onColor={(c) => setTxColor(tx, c)}
                onShowHistory={() => setHistoryTxId(tx.id)}
              />
            ))}
            {showDeleted &&
              deletedTxs
                .filter((d) => d.currency === currency)
                .map((d) => (
                  <li key={d.id} className="rounded-2xl border border-dashed border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20 p-3.5 opacity-80">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold line-through text-rose-700 dark:text-rose-300">
                          {getTxTypeLabel(d.type, lang)} · {formatMoney(d.amount, d.currency, lang)}
                        </p>
                        <p className="text-xs text-rose-600 dark:text-rose-400 mt-0.5">
                          {t.deletedByLabel} {d.deletedByName || '—'}
                        </p>
                      </div>
                      {onCloudRestoreTx && (
                        <button
                          type="button"
                          onClick={() => onCloudRestoreTx(d.id)}
                          className="min-h-10 px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          {t.restoreBtn}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
            {visible.length === 0 && <p className="text-center text-sm text-slate-500 py-8">{t.noSearchMatch}</p>}
          </ul>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <LedgerTable rows={visible} lang={lang} onRowClick={(tx) => canEditTx && setEditTx(tx)} />
          </div>
        )}
      </main>

      {/* ---------- FAB ---------- */}
      {canAddTx && (
        <button
          type="button"
          onClick={onAdd}
          className="no-print fixed bottom-safe-fab end-5 z-30 min-h-14 px-5 rounded-full bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold shadow-xl flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-6 h-6" aria-hidden="true" /> {t.addTransactionBtn}
        </button>
      )}

      {/* ---------- Print area ---------- */}
      {printData && (
        <div className="print-only hidden p-6 text-black" dir={lang === 'ckb' ? 'rtl' : 'ltr'}>
          <h1 className="text-2xl font-bold">{person.displayName}</h1>
          {person.phone1Normalized && <p dir="ltr">{formatPhoneDisplay(person.phone1Normalized)}</p>}
          <p className="text-sm">
            {printData.from} → {printData.to}
          </p>
          <p className="text-lg font-bold my-3">
            {t.remainingCol}: {formatMoney(Math.abs(cur.netBalance), currency, lang)} ({statusText})
          </p>
          {printData.format === 'detailed' ? (
            <LedgerTable rows={printData.rows} lang={lang} print />
          ) : (
            <ul className="text-sm space-y-1">
              {printData.rows.map((r) => (
                <li key={r.id}>
                  {formatTxDateTime(r.txDate, lang).dateStr} · {getTxTypeLabel(r.type, lang)} · {formatMoney(r.amount, r.currency, lang)} · {t.runningBalanceLabel} {formatMoney(r.runningBalance, r.currency, lang)}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs mt-6">{t.appName} · {toLocalDateString()}</p>
        </div>
      )}

      {/* ---------- Sheets ---------- */}
      {shareTx !== undefined && (
        <ShareSheet
          lang={lang}
          summary={summary}
          currency={currency}
          singleTx={shareTx || undefined}
          onClose={() => setShareTx(undefined)}
          onOpenPrint={() => setShowPrint(true)}
          onToast={onToast}
        />
      )}
      {showTemplates && <TemplateStudioSheet lang={lang} onClose={() => setShowTemplates(false)} onToast={onToast} />}
      {showPrint && <PrintSheet lang={lang} onClose={() => setShowPrint(false)} onPrint={handlePrint} defaultFrom={firstDate} defaultTo={toLocalDateString()} />}
      {confirmSettle && (
        <Sheet title={t.settleConfirmTitle} onClose={() => setConfirmSettle(false)} closeLabel={t.cancelBtn}>
          <p className="text-slate-600 dark:text-slate-300 mb-2">{t.settleConfirmDesc}</p>
          <p className={`text-2xl font-extrabold tabular-nums mb-4 ${sem.textClass}`}>{formatMoney(Math.abs(cur.netBalance), currency, lang)}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirmSettle(false)} className="flex-1 min-h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">{t.cancelBtn}</button>
            <button type="button" onClick={doSettle} className="flex-1 min-h-12 rounded-2xl bg-emerald-600 text-white font-bold cursor-pointer">{t.confirmYes}</button>
          </div>
        </Sheet>
      )}
      {showEdit && (
        <EditPersonSheet
          lang={lang}
          summary={summary}
          allSummaries={allSummaries}
          canDelete={canDeletePerson}
          onCloudUpdate={onCloudUpdatePerson}
          onCloudMerge={onCloudMergePerson}
          onCloudDelete={onCloudDeletePerson}
          onClose={() => setShowEdit(false)}
          onDeleted={onBack}
          onMerged={onBack}
        />
      )}
      {editTx && <EditTxSheet lang={lang} tx={editTx} onCloudUpdate={onCloudUpdateTx} onClose={() => setEditTx(null)} />}
      {historyTxId && currentMember && (
        <AuditLogSheet
          lang={lang}
          workspaceId={currentMember.workspaceId}
          userId={currentMember.userId}
          isCeo={isCeo}
          logs={auditLogs}
          members={[]}
          filterEntityId={historyTxId}
          onClose={() => setHistoryTxId(null)}
          onToast={onToast}
        />
      )}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2">
    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{label}</p>
    <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{value}</p>
  </div>
);

const TxCard: React.FC<{
  tx: EnrichedTransaction;
  lang: LanguageCode;
  colorMode: ColorSemanticMode;
  canEdit: boolean;
  canDelete: boolean;
  onShare: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onColor: (c?: string) => void;
  onShowHistory: () => void;
}> = ({ tx, lang, colorMode, canEdit, canDelete, onShare, onEdit, onDelete, onColor, onShowHistory }) => {
  const t = UI_STRINGS[lang];
  const { dateStr, timeStr, weekday } = formatTxDateTime(tx.txDate, lang);
  const deltaSem = getBalanceSemantics(tx.signedDelta, colorMode);
  const balSem = getBalanceSemantics(tx.runningBalance, colorMode);
  const [palette, setPalette] = useState(false);
  const accent = tx.colorTag || '#2563EB';
  const actBtn = 'min-w-11 min-h-11 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer';

  return (
    <li className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm" style={{ borderInlineStartWidth: 5, borderInlineStartColor: accent }}>
      <div className="px-3.5 pt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span className="font-semibold">{weekday} · <bdi dir="ltr">{dateStr} {timeStr}</bdi></span>
        <span className={`font-bold ${deltaSem.textClass}`}>{getTxTypeLabel(tx.type, lang)}</span>
      </div>
      <div className="px-3.5 py-2 flex items-end justify-between gap-3">
        <div>
          <p className={`text-xl font-extrabold tabular-nums ${deltaSem.textClass}`}>
            {tx.currency === 'USD' ? (
              <bdi dir="ltr">
                {tx.signedDelta > 0 ? '+' : '−'}${Math.abs(tx.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </bdi>
            ) : (
              <>
                <bdi dir="ltr">
                  {tx.signedDelta > 0 ? '+' : '−'}
                  {Math.round(Math.abs(tx.amount)).toLocaleString('en-US')}
                </bdi>{' '}
                {lang === 'ckb' ? 'دینار' : 'IQD'}
              </>
            )}
          </p>
          {tx.note && <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{tx.note}</p>}
        </div>
        <div className="text-end">
          <p className="text-[11px] text-slate-500">{t.runningBalanceLabel}</p>
          <p className={`text-sm font-bold tabular-nums ${balSem.textClass}`}>{formatMoney(Math.abs(tx.runningBalance), tx.currency, lang)}</p>
        </div>
      </div>
      {tx.receiptImage && (
        <a href={tx.receiptImage} target="_blank" rel="noreferrer" className="block px-3.5 pb-2">
          <img src={tx.receiptImage} alt={t.receiptPhotoLabel} className="h-20 rounded-lg object-cover" />
        </a>
      )}
      {(tx.createdByName || (tx.editCount && tx.editCount > 0)) && (
        <div className="px-3.5 pb-2 flex flex-wrap items-center gap-2 text-[11px]">
          {tx.createdByName && (
            <span className="text-slate-400">
              {t.createdByLabel} <strong className="text-slate-600 dark:text-slate-300">{tx.createdByName}</strong>
            </span>
          )}
          {Boolean(tx.editCount && tx.editCount > 0) && (
            <button
              type="button"
              onClick={onShowHistory}
              className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <History className="w-3 h-3" aria-hidden="true" />
              {t.editedByLabel} {tx.updatedByName || '—'} ({tx.editCount} {t.timesUnit})
            </button>
          )}
        </div>
      )}
      <div className="flex items-center justify-end gap-0.5 px-1.5 pb-1.5 border-t border-slate-100 dark:border-slate-800">
        <button type="button" onClick={onShare} aria-label={t.shareSheetTitle} className={actBtn}><Share2 className="w-4 h-4" /></button>
        {canEdit && (
          <>
            <button type="button" onClick={() => setPalette((v) => !v)} aria-label={t.colorTagLabel} aria-expanded={palette} className={actBtn}><Palette className="w-4 h-4" /></button>
            <button type="button" onClick={onEdit} aria-label={t.updateBtn} className={actBtn}><Pencil className="w-4 h-4" /></button>
          </>
        )}
        {canDelete && (
          <button type="button" onClick={onDelete} aria-label={t.deleteBtn} className={`${actBtn} hover:text-rose-600`}><Trash2 className="w-4 h-4" /></button>
        )}
      </div>
      {palette && (
        <div className="flex flex-wrap gap-2 p-3 pt-0">
          {TRANSACTION_PALETTE.map((c) => (
            <button key={c} type="button" aria-label={c} onClick={() => { onColor(c); setPalette(false); }} className="w-8 h-8 rounded-full cursor-pointer" style={{ backgroundColor: c }} />
          ))}
          <button type="button" onClick={() => { onColor(undefined); setPalette(false); }} className="h-8 px-2 rounded-full text-xs border border-slate-300 cursor-pointer text-slate-600 dark:text-slate-300">✕</button>
        </div>
      )}
    </li>
  );
};

const LedgerTable: React.FC<{
  rows: EnrichedTransaction[];
  lang: LanguageCode;
  print?: boolean;
  onRowClick?: (tx: EnrichedTransaction) => void;
}> = ({ rows, lang, print, onRowClick }) => {
  const t = UI_STRINGS[lang];
  const th = 'px-3 py-2.5 text-start text-xs font-bold text-slate-500 whitespace-nowrap';
  const td = 'px-3 py-2.5 text-sm whitespace-nowrap tabular-nums';
  return (
    <table className={`w-full ${print ? 'border-collapse border border-black' : ''}`}>
      <thead className={print ? '' : 'bg-slate-50 dark:bg-slate-800/60'}>
        <tr>
          <th className={th}>{t.tableColType}</th>
          <th className={th}>{t.tableColAmount}</th>
          <th className={th}>{t.tableColBalance}</th>
          <th className={th}>{t.tableColDate}</th>
          <th className={th}>{t.tableColNote}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {rows.map((r) => {
          const { dateStr, timeStr } = formatTxDateTime(r.txDate, lang);
          return (
            <tr key={r.id} onClick={() => onRowClick?.(r)} className={onRowClick ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40' : ''}>
              <td className={`${td} font-semibold text-slate-800 dark:text-slate-200`}>{getTxTypeLabel(r.type, lang)}</td>
              <td className={`${td} font-bold ${r.signedDelta > 0 ? 'text-blue-700 dark:text-blue-300' : 'text-emerald-700 dark:text-emerald-400'}`}>{formatMoney(r.amount, r.currency, lang)}</td>
              <td className={`${td} text-slate-800 dark:text-slate-200`}>{formatMoney(r.runningBalance, r.currency, lang)}</td>
              <td className={`${td} text-slate-500`}><bdi dir="ltr">{dateStr} {timeStr}</bdi></td>
              <td className="px-3 py-2.5 text-sm text-slate-600 dark:text-slate-300 min-w-32">{r.note}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};

const EditTxSheet: React.FC<{
  lang: LanguageCode;
  tx: EnrichedTransaction;
  onCloudUpdate?: (txId: string, patch: Partial<{ amount: number; note: string; type: TransactionType; txDate: string; colorTag: string | null }>) => Promise<void>;
  onClose: () => void;
}> = ({ lang, tx, onCloudUpdate, onClose }) => {
  const t = UI_STRINGS[lang];
  const [amount, setAmount] = useState(String(tx.amount));
  const [note, setNote] = useState(tx.note);
  const [type, setType] = useState(tx.type);
  const d = new Date(tx.txDate);
  const [date, setDate] = useState(`${toLocalDateString(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  const inputCls = 'w-full min-h-12 rounded-xl bg-slate-100 dark:bg-slate-800 px-3 text-slate-900 dark:text-white outline-none border border-transparent focus:border-blue-500';

  const save = async () => {
    const n = Number(amount.replace(/[^\d.]/g, ''));
    if (!(n > 0)) return;
    const iso = new Date(date).toISOString();
    if (onCloudUpdate) {
      await onCloudUpdate(tx.id, { amount: n, note: note.trim(), type, txDate: iso });
    } else {
      await db.transactions.update(tx.id, { amount: n, note: note.trim(), type, txDate: iso });
      await db.persons.update(tx.personId, { updatedAt: Date.now() });
    }
    onClose();
  };

  return (
    <Sheet title={t.updateBtn} onClose={onClose} closeLabel={t.cancelBtn} footer={<button type="button" onClick={save} className="w-full min-h-13 rounded-2xl bg-blue-600 text-white font-bold cursor-pointer">{t.updateBtn}</button>}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {(['LENT', 'BORROWED', 'RECEIVED_BACK', 'PAID_BACK'] as const).map((ty) => (
            <button key={ty} type="button" aria-pressed={type === ty} onClick={() => setType(ty)} className={`min-h-11 rounded-xl text-sm font-bold cursor-pointer border-2 ${type === ty ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300' : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'}`}>
              {getTxTypeLabel(ty, lang)}
            </button>
          ))}
        </div>
        <label className="block"><span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t.amountLabel}</span>
          <input dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} mt-1 text-end text-xl font-bold tabular-nums`} />
        </label>
        <label className="block"><span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t.txDateLabel}</span>
          <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputCls} mt-1`} />
        </label>
        <label className="block"><span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t.noteLabel}</span>
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={`${inputCls} mt-1 py-3`} />
        </label>
      </div>
    </Sheet>
  );
};

const EditPersonSheet: React.FC<{
  lang: LanguageCode;
  summary: PersonWithSummary;
  allSummaries: PersonWithSummary[];
  canDelete: boolean;
  onCloudUpdate?: (personId: string, patch: Partial<{ displayName: string; nameAliases: string[]; phone1Normalized: string; phone2Normalized: string; creditLimitIQD: number | null; dueDate: string | null }>) => Promise<void>;
  onCloudMerge?: (source: Person, target: Person) => Promise<void>;
  onCloudDelete?: (personId: string) => Promise<void>;
  onClose: () => void;
  onDeleted: () => void;
  onMerged: () => void;
}> = ({ lang, summary, allSummaries, canDelete, onCloudUpdate, onCloudMerge, onCloudDelete, onClose, onDeleted, onMerged }) => {
  const t = UI_STRINGS[lang];
  const p = summary.person;
  const [name, setName] = useState(p.displayName);
  const [phone1, setPhone1] = useState(p.phone1Normalized);
  const [phone2, setPhone2] = useState(p.phone2Normalized);
  const [limitIQD, setLimitIQD] = useState(p.creditLimitIQD ? String(p.creditLimitIQD) : '');
  const [due, setDue] = useState(p.dueDate || '');
  const [mergeTarget, setMergeTarget] = useState('');
  const [error, setError] = useState('');
  const inputCls = 'w-full min-h-12 rounded-xl bg-slate-100 dark:bg-slate-800 px-3 text-slate-900 dark:text-white outline-none border border-transparent focus:border-blue-500';
  const others = allSummaries.filter((s) => s.person.id !== p.id);

  const save = async () => {
    const n1 = phone1 ? normalizePhone(phone1) : '';
    const n2 = phone2 ? normalizePhone(phone2) : '';
    const clash = (n1 && findPersonByPhone(others.map((o) => o.person), n1)) || (n2 && findPersonByPhone(others.map((o) => o.person), n2));
    if (clash) {
      setError(`${t.duplicatePhoneDetected} ${clash.displayName} — ${t.mergeWithAnotherPerson}`);
      setMergeTarget(clash.id);
      return;
    }
    const aliases = new Set(p.nameAliases);
    if (name.trim() && name.trim() !== p.displayName) aliases.add(p.displayName);
    aliases.delete(name.trim());
    const nextLimit = limitIQD ? Number(limitIQD.replace(/\D/g, '')) : undefined;
    if (onCloudUpdate) {
      await onCloudUpdate(p.id, {
        displayName: name.trim() || p.displayName,
        nameAliases: Array.from(aliases),
        phone1Normalized: n1,
        phone2Normalized: n2 !== n1 ? n2 : '',
        creditLimitIQD: nextLimit ?? null,
        dueDate: due || null
      });
    } else {
      await db.persons.update(p.id, {
        displayName: name.trim() || p.displayName,
        nameAliases: Array.from(aliases),
        phone1Normalized: n1,
        phone2Normalized: n2 !== n1 ? n2 : '',
        creditLimitIQD: nextLimit,
        dueDate: due || undefined,
        updatedAt: Date.now()
      });
    }
    onClose();
  };

  const merge = async () => {
    if (!mergeTarget) return;
    const targetObj = allSummaries.find((s) => s.person.id === mergeTarget)?.person;
    if (onCloudMerge && targetObj) await onCloudMerge(p, targetObj);
    else await mergePersonRecords(p.id, mergeTarget);
    onMerged();
  };

  const remove = async () => {
    if (!window.confirm(t.deletePersonConfirm)) return;
    if (onCloudDelete) {
      await onCloudDelete(p.id);
    } else {
      await db.transaction('rw', db.persons, db.transactions, async () => {
        await db.transactions.where('personId').equals(p.id).delete();
        await db.persons.delete(p.id);
      });
    }
    onDeleted();
  };

  return (
    <Sheet title={t.editPersonTitle} onClose={onClose} closeLabel={t.cancelBtn} footer={<button type="button" onClick={save} className="w-full min-h-13 rounded-2xl bg-blue-600 text-white font-bold cursor-pointer">{t.updateBtn}</button>}>
      <div className="space-y-3">
        <label className="block"><span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t.nameLabel}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} mt-1`} />
        </label>
        <label className="block"><span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t.phone1Label}</span>
          <input dir="ltr" inputMode="tel" value={phone1} onChange={(e) => setPhone1(e.target.value)} className={`${inputCls} mt-1 tabular-nums`} />
        </label>
        <label className="block"><span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t.phone2Label}</span>
          <input dir="ltr" inputMode="tel" value={phone2} onChange={(e) => setPhone2(e.target.value)} className={`${inputCls} mt-1 tabular-nums`} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t.creditLimitLabel}</span>
            <input dir="ltr" inputMode="numeric" value={limitIQD} onChange={(e) => setLimitIQD(e.target.value)} className={`${inputCls} mt-1 tabular-nums`} />
          </label>
          <label className="block"><span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t.dueDateLabel}</span>
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
        </div>
        {error && <p role="alert" className="text-sm font-semibold text-amber-700 dark:text-amber-300">{error}</p>}

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 mt-2">
          <p className="font-bold text-slate-900 dark:text-white">{t.mergeWithAnotherPerson}</p>
          <p className="text-xs text-slate-500 mb-2">{t.mergeDescription}</p>
          <select value={mergeTarget} onChange={(e) => setMergeTarget(e.target.value)} aria-label={t.mergeWithAnotherPerson} className={inputCls}>
            <option value="">—</option>
            {others.map((o) => (
              <option key={o.person.id} value={o.person.id}>{o.person.displayName} {o.person.phone1Normalized}</option>
            ))}
          </select>
          <button type="button" disabled={!mergeTarget} onClick={merge} className="mt-2 w-full min-h-11 rounded-xl bg-amber-500 disabled:opacity-40 text-white font-bold cursor-pointer">{t.mergeWithAnotherPerson}</button>
        </div>

        {canDelete && (
          <button type="button" onClick={remove} className="w-full min-h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold flex items-center justify-center gap-2 cursor-pointer">
            <Trash2 className="w-4 h-4" aria-hidden="true" /> {t.deleteBtn}
          </button>
        )}
      </div>
    </Sheet>
  );
};
