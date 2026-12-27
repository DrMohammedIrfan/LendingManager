import React, { useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Camera,
  Search,
  UserPlus,
  Users,
  AlertCircle,
  ChevronDown,
  Contact,
  X
} from 'lucide-react';
import type {
  CurrencyCode,
  LanguageCode,
  PersonWithSummary,
  TransactionType,
  ColorSemanticMode
} from '../types';
import { TRANSACTION_PALETTE } from '../types';
import { UI_STRINGS } from '../i18n/translations';
import { recordTransactionEntry, type AddEntryInput } from '../db/database';
import {
  findPersonByPhone,
  formatPhoneDisplay,
  normalizePhone,
  toAsciiDigits
} from '../lib/phone';
import { formatMoney, formatNumberOnly, toLocalDateString } from '../lib/ledger';
import { compressReceiptImage } from '../lib/receiptCanvas';
import { Avatar, Sheet } from './Sheet';
import { InlineCalculatorModal } from './InlineCalculatorModal';
import { getBalanceSemantics } from './Icons';

interface Props {
  lang: LanguageCode;
  colorMode: ColorSemanticMode;
  summaries: PersonWithSummary[];
  defaultCurrency: CurrencyCode;
  /** Preselect a person (when opened from the Person Detail screen) */
  presetPersonId?: string;
  presetType?: TransactionType;
  canAddNewPerson?: boolean;
  onRecordEntry?: (input: AddEntryInput) => Promise<{ personId: string; matchedExistingByPhone: boolean }>;
  onClose: () => void;
  onSaved: (personId: string, matchedExisting: boolean) => void;
}

function addDays(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return toLocalDateString(d);
}

function nowLocalInput() {
  const d = new Date();
  return `${toLocalDateString(d)}T${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

export const AddTransactionSheet: React.FC<Props> = ({
  lang,
  colorMode,
  summaries,
  defaultCurrency,
  presetPersonId,
  presetType,
  canAddNewPerson = true,
  onRecordEntry,
  onClose,
  onSaved
}) => {
  const t = UI_STRINGS[lang];
  const hasPeople = summaries.length > 0;

  const [tab, setTab] = useState<'existing' | 'new'>(hasPeople ? 'existing' : 'new');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | undefined>(presetPersonId);

  // New person fields
  const [name, setName] = useState('');
  const [phone1, setPhone1] = useState('');
  const [phone2, setPhone2] = useState('');
  const [showPhone2, setShowPhone2] = useState(false);
  const [noPhone, setNoPhone] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [creditLimit, setCreditLimit] = useState('');
  const [updateName, setUpdateName] = useState(false);

  // Transaction fields
  const [type, setType] = useState<TransactionType>(presetType || 'LENT');
  const [currency, setCurrency] = useState<CurrencyCode>(defaultCurrency);
  const [amountText, setAmountText] = useState('');
  const [txDate, setTxDate] = useState(nowLocalInput());
  const [dueDate, setDueDate] = useState<string>('');
  const [note, setNote] = useState('');
  const [colorTag, setColorTag] = useState<string | undefined>();
  const [receipt, setReceipt] = useState<string | undefined>();
  const [showCalc, setShowCalc] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const selected = summaries.find((s) => s.person.id === selectedId);
  const persons = useMemo(() => summaries.map((s) => s.person), [summaries]);

  const duplicate = useMemo(() => {
    if (tab !== 'new' || noPhone) return undefined;
    return findPersonByPhone(persons, phone1) || (phone2 ? findPersonByPhone(persons, phone2) : undefined);
  }, [tab, noPhone, phone1, phone2, persons]);

  const filtered = useMemo(() => {
    const q = toAsciiDigits(query.trim().toLowerCase());
    const sorted = [...summaries].sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    if (!q) return sorted;
    const qDigits = q.replace(/\D/g, '').replace(/^0+/, '');
    return sorted.filter((s) => {
      const p = s.person;
      const names = [p.displayName, ...(p.nameAliases || [])].join(' ').toLowerCase();
      if (names.includes(q)) return true;
      if (qDigits.length >= 3) {
        return (
          p.phone1Normalized.includes(qDigits) || p.phone2Normalized.includes(qDigits)
        );
      }
      return false;
    });
  }, [query, summaries]);

  const recent = useMemo(
    () => [...summaries].sort((a, b) => b.lastActivityAt - a.lastActivityAt).slice(0, 8),
    [summaries]
  );

  const amount = Number(toAsciiDigits(amountText).replace(/[^\d.]/g, '')) || 0;

  const activeBalance = selected
    ? currency === 'IQD'
      ? selected.iqd.netBalance
      : selected.usd.netBalance
    : 0;

  const setAmountFormatted = (raw: string) => {
    const ascii = toAsciiDigits(raw).replace(/[^\d.]/g, '');
    if (!ascii) return setAmountText('');
    const [int, dec] = ascii.split('.');
    const intFmt = Number(int || 0).toLocaleString('en-US');
    setAmountText(dec !== undefined && currency === 'USD' ? `${intFmt}.${dec.slice(0, 2)}` : intFmt);
  };

  const useDuplicatePerson = () => {
    if (!duplicate) return;
    setSelectedId(duplicate.id);
    setTab('existing');
  };

  const pickContact = async () => {
    const nav = navigator as Navigator & {
      contacts?: { select: (p: string[], o: { multiple: boolean }) => Promise<Array<{ name?: string[]; tel?: string[] }>> };
    };
    if (!nav.contacts?.select) return;
    try {
      const [c] = await nav.contacts.select(['name', 'tel'], { multiple: false });
      if (c?.name?.[0]) setName(c.name[0]);
      if (c?.tel?.[0]) setPhone1(c.tel[0]);
      if (c?.tel?.[1]) {
        setPhone2(c.tel[1]);
        setShowPhone2(true);
      }
    } catch {
      /* user cancelled */
    }
  };
  const contactsSupported =
    typeof navigator !== 'undefined' && 'contacts' in navigator;

  const onPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      setReceipt(await compressReceiptImage(f));
    } catch {
      /* ignore */
    }
  };

  const save = async () => {
    setError('');
    if (amount <= 0) return setError(lang === 'ckb' ? 'تکایە بڕی پارە بنووسە' : 'Please enter an amount');

    let existingPersonId: string | undefined;
    if (tab === 'existing') {
      if (!selectedId) return setError(lang === 'ckb' ? 'تکایە کەسێک هەڵبژێرە' : 'Please pick a person');
      existingPersonId = selectedId;
    } else {
      if (!name.trim()) return setError(lang === 'ckb' ? 'تکایە ناو بنووسە' : 'Please enter a name');
      if (!noPhone && normalizePhone(phone1).replace(/\D/g, '').length < 12) {
        return setError(lang === 'ckb' ? 'ژمارەی مۆبایل دروست نییە' : 'Phone number looks invalid');
      }
    }

    setSaving(true);
    try {
      const payload: AddEntryInput = {
        existingPersonId,
        newPerson: existingPersonId
          ? undefined
          : {
              displayName: name,
              rawPhone1: noPhone ? '' : phone1,
              rawPhone2: showPhone2 ? phone2 : '',
              allowNoPhone: noPhone,
              creditLimitIQD:
                currency === 'IQD' && creditLimit ? Number(toAsciiDigits(creditLimit).replace(/\D/g, '')) : undefined,
              creditLimitUSD:
                currency === 'USD' && creditLimit ? Number(toAsciiDigits(creditLimit).replace(/\D/g, '')) : undefined,
              updateExistingDisplayName: updateName
            },
        type,
        currency,
        amount,
        txDateIso: new Date(txDate).toISOString(),
        dueDate: dueDate || undefined,
        note,
        colorTag,
        receiptImage: receipt
      };
      if (onRecordEntry) {
        const res = await onRecordEntry(payload);
        onSaved(res.personId, res.matchedExistingByPhone);
      } else {
        const res = await recordTransactionEntry(payload);
        onSaved(res.person.id, res.matchedExistingByPhone);
      }
    } catch (e) {
      setError(String((e as Error).message || e));
      setSaving(false);
    }
  };

  // Which transaction types to show: settle-type options only make sense for an existing person
  const typeOptions: { value: TransactionType; label: string; sub: string; tone: 'give' | 'take' }[] = [
    { value: 'LENT', label: t.txTypeLent, sub: t.txTypeLentSub, tone: 'give' },
    { value: 'BORROWED', label: t.txTypeBorrowed, sub: t.txTypeBorrowedSub, tone: 'take' },
    { value: 'RECEIVED_BACK', label: t.txTypeReceivedBack, sub: t.txTypeReceivedBackSub, tone: 'take' },
    { value: 'PAID_BACK', label: t.txTypePaidBack, sub: t.txTypePaidBackSub, tone: 'give' }
  ];
  const visibleTypes =
    tab === 'existing' && selected ? typeOptions : typeOptions.slice(0, 2);

  const inputCls =
    'w-full min-h-12 rounded-xl bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 outline-none px-3.5 text-base text-slate-900 dark:text-white placeholder:text-slate-400 transition-colors';
  const labelCls = 'block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5';

  const dueChips = [
    { label: t.dueNone, value: '' },
    { label: t.dueTomorrow, value: addDays(1) },
    { label: t.dueNextWeek, value: addDays(7) },
    { label: t.dueNextMonth, value: addDays(30) }
  ];

  return (
    <>
      <Sheet
        title={t.addModalTitle}
        onClose={onClose}
        closeLabel={t.cancelBtn}
        fullScreen
        footer={
          <div>
            {error && (
              <p role="alert" className="mb-2 text-sm font-semibold text-rose-600 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" aria-hidden="true" /> {error}
              </p>
            )}
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="w-full min-h-13 rounded-2xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-60 text-white font-bold text-base shadow-md cursor-pointer transition-colors"
            >
              {t.saveBtn}
              {amount > 0 ? ` · ${formatMoney(amount, currency, lang)}` : ''}
            </button>
          </div>
        }
      >
        {/* ---------- Tabs ---------- */}
        {!presetPersonId && canAddNewPerson && (
          <div role="tablist" className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 mb-4">
            {(
              [
                { id: 'existing', label: t.tabExistingPeople, Icon: Users },
                { id: 'new', label: t.tabNewPerson, Icon: UserPlus }
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                type="button"
                onClick={() => setTab(id)}
                className={`min-h-11 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                  tab === id
                    ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-300 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                {label}
                {id === 'existing' && hasPeople && (
                  <span className="text-xs rounded-full bg-slate-200 dark:bg-slate-700 px-1.5 tabular-nums">
                    {summaries.length}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* ---------- Tab 1: Existing people ---------- */}
        {tab === 'existing' && (
          <section className="mb-5">
            {selected ? (
              <div className="flex items-center gap-3 rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/40 p-3">
                <Avatar name={selected.person.displayName} color={selected.person.avatarColor} />
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white truncate">
                    {selected.person.displayName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {selected.person.phone1Normalized && (
                      <bdi dir="ltr">{formatPhoneDisplay(selected.person.phone1Normalized)}</bdi>
                    )}
                  </div>
                  <BalanceInline s={selected} lang={lang} colorMode={colorMode} />
                </div>
                {!presetPersonId && (
                  <button
                    type="button"
                    onClick={() => setSelectedId(undefined)}
                    className="min-h-11 px-3 rounded-xl text-sm font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer"
                  >
                    {t.changePersonBtn}
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="relative mb-3">
                  <Search className="absolute top-1/2 -translate-y-1/2 start-3 w-5 h-5 text-slate-400" aria-hidden="true" />
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t.searchExistingPerson}
                    aria-label={t.searchExistingPerson}
                    className={`${inputCls} ps-10`}
                  />
                </div>

                {!query && recent.length > 0 && (
                  <>
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">{t.recentPeopleLabel}</p>
                    <div className="flex gap-3 overflow-x-auto no-scrollbar pb-3 -mx-1 px-1">
                      {recent.map((s) => (
                        <button
                          key={s.person.id}
                          type="button"
                          onClick={() => setSelectedId(s.person.id)}
                          className="flex flex-col items-center gap-1 w-16 shrink-0 cursor-pointer active:opacity-70"
                        >
                          <Avatar name={s.person.displayName} color={s.person.avatarColor} size="lg" />
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate w-full text-center">
                            {s.person.displayName}
                          </span>
                        </button>
                      ))}
                    </div>
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">{t.allPeopleLabel}</p>
                  </>
                )}

                <ul className="max-h-72 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((s) => (
                    <li key={s.person.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(s.person.id)}
                        className="w-full flex items-center gap-3 p-3 text-start hover:bg-slate-50 dark:hover:bg-slate-800/60 active:bg-slate-100 cursor-pointer"
                      >
                        <Avatar name={s.person.displayName} color={s.person.avatarColor} size="sm" />
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {s.person.displayName}
                          </div>
                          {s.person.phone1Normalized && (
                            <bdi dir="ltr" className="text-xs text-slate-500">
                              {formatPhoneDisplay(s.person.phone1Normalized)}
                            </bdi>
                          )}
                        </div>
                        <BalanceInline s={s} lang={lang} colorMode={colorMode} compact />
                      </button>
                    </li>
                  ))}
                  {filtered.length === 0 && (
                    <li className="p-4 text-center text-sm text-slate-500">{t.noSearchMatch}</li>
                  )}
                </ul>

                <button
                  type="button"
                  onClick={() => {
                    const q = query.trim();
                    if (/^[\d\s+٠-٩۰-۹()-]+$/.test(q)) setPhone1(q);
                    else if (q) setName(q);
                    setTab('new');
                  }}
                  className="mt-3 w-full min-h-12 rounded-xl border-2 border-dashed border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-950/40"
                >
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  {query.trim() ? `${t.switchToNewPersonWithQuery}: «${query.trim()}»` : t.tabNewPerson}
                </button>
              </>
            )}
          </section>
        )}

        {/* ---------- Tab 2: New person ---------- */}
        {tab === 'new' && (
          <section className="mb-5 space-y-3.5">
            <div>
              <label htmlFor="np-name" className={labelCls}>{t.nameLabel}</label>
              <div className="flex gap-2">
                <input
                  id="np-name"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.namePlaceholder}
                  className={inputCls}
                />
                {contactsSupported && (
                  <button
                    type="button"
                    onClick={pickContact}
                    aria-label={t.pickContactBtn}
                    className="min-w-12 min-h-12 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 flex items-center justify-center cursor-pointer"
                  >
                    <Contact className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>

            {!noPhone && (
              <div>
                <label htmlFor="np-phone" className={labelCls}>{t.phone1Label}</label>
                <div dir="ltr" className="flex gap-2">
                  <span className="min-h-12 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center font-bold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                    +964
                  </span>
                  <input
                    id="np-phone"
                    dir="ltr"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phone1}
                    onChange={(e) => setPhone1(e.target.value)}
                    placeholder={t.phonePlaceholder}
                    className={`${inputCls} tabular-nums`}
                  />
                </div>
              </div>
            )}

            {duplicate && (
              <div role="status" className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3">
                <p className="text-sm font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4" aria-hidden="true" />
                  {t.duplicatePhoneDetected}
                </p>
                <div className="flex items-center gap-2 mt-2">
                  <Avatar name={duplicate.displayName} color={duplicate.avatarColor} size="sm" />
                  <span className="font-bold text-slate-900 dark:text-white flex-1 truncate">{duplicate.displayName}</span>
                  <button
                    type="button"
                    onClick={useDuplicatePerson}
                    className="min-h-11 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold cursor-pointer"
                  >
                    {t.useExistingPersonBtn}
                  </button>
                </div>
                {name.trim() && name.trim().toLowerCase() !== duplicate.displayName.toLowerCase() && (
                  <label className="flex items-center gap-2 mt-2 text-sm text-slate-700 dark:text-slate-300 min-h-11 cursor-pointer">
                    <input type="checkbox" checked={updateName} onChange={(e) => setUpdateName(e.target.checked)} className="w-5 h-5 accent-blue-600" />
                    {t.updateNameTooCheckbox} («{name.trim()}»)
                  </label>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {!noPhone && !showPhone2 && (
                <button type="button" onClick={() => setShowPhone2(true)} className="min-h-11 px-3 rounded-xl text-sm font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer">
                  {t.addSecondPhoneBtn}
                </button>
              )}
              <label className="min-h-11 px-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 cursor-pointer">
                <input type="checkbox" checked={noPhone} onChange={(e) => setNoPhone(e.target.checked)} className="w-5 h-5 accent-blue-600" />
                {t.noPhoneToggle}
              </label>
            </div>

            {showPhone2 && !noPhone && (
              <div>
                <label htmlFor="np-phone2" className={labelCls}>{t.phone2Label}</label>
                <div dir="ltr" className="flex gap-2">
                  <span className="min-h-12 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center font-semibold text-slate-700 dark:text-slate-200">+964</span>
                  <input id="np-phone2" dir="ltr" inputMode="tel" value={phone2} onChange={(e) => setPhone2(e.target.value)} placeholder={t.phonePlaceholder} className={`${inputCls} tabular-nums`} />
                </div>
              </div>
            )}

            <button type="button" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore} className="min-h-11 flex items-center gap-1 text-sm font-semibold text-slate-600 dark:text-slate-400 cursor-pointer">
              <ChevronDown className={`w-4 h-4 transition-transform ${showMore ? 'rotate-180' : ''}`} aria-hidden="true" />
              {t.morePersonOptions}
            </button>
            {showMore && (
              <div>
                <label htmlFor="np-limit" className={labelCls}>{t.creditLimitLabel}</label>
                <input id="np-limit" dir="ltr" inputMode="numeric" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} placeholder={t.creditLimitPlaceholder} className={`${inputCls} tabular-nums text-end`} />
              </div>
            )}
          </section>
        )}

        {/* ---------- Transaction ---------- */}
        <section className="space-y-4">
          <div>
            <p className={labelCls}>{t.selectTxTypeLabel}</p>
            <div className="grid grid-cols-2 gap-2">
              {visibleTypes.map((o) => {
                const active = type === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setType(o.value)}
                    className={`min-h-16 rounded-2xl border-2 p-2.5 text-start cursor-pointer transition-colors ${
                      active
                        ? o.tone === 'give'
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50'
                          : 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="font-bold text-sm text-slate-900 dark:text-white">{o.label}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{o.sub}</div>
                  </button>
                );
              })}
            </div>
            {tab === 'existing' && selected && activeBalance !== 0 && (
              <button
                type="button"
                onClick={() => {
                  setType(activeBalance > 0 ? 'RECEIVED_BACK' : 'PAID_BACK');
                  setAmountText(formatNumberOnly(Math.abs(activeBalance), currency));
                }}
                className="mt-2 min-h-11 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-sm font-bold cursor-pointer"
              >
                {t.settleFullBalanceChip} ({formatMoney(Math.abs(activeBalance), currency, lang)})
              </button>
            )}
          </div>

          <div>
            <label htmlFor="tx-amount" className={labelCls}>{t.amountLabel}</label>
            <div className="flex gap-2">
              <input
                id="tx-amount"
                dir="ltr"
                inputMode="decimal"
                value={amountText}
                onChange={(e) => setAmountFormatted(e.target.value)}
                placeholder={t.amountPlaceholder}
                className={`${inputCls} text-2xl font-extrabold text-end tabular-nums min-h-14`}
              />
              {currency === 'IQD' && (
                <button
                  type="button"
                  onClick={() => {
                    const digits = toAsciiDigits(amountText).replace(/\D/g, '');
                    if (digits && Number(digits) > 0) setAmountFormatted(`${digits}000`);
                  }}
                  aria-label="Multiply by 1000"
                  className="min-w-13 min-h-14 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-extrabold text-sm tabular-nums flex items-center justify-center cursor-pointer active:opacity-80 shrink-0"
                >
                  000
                </button>
              )}
              <button type="button" onClick={() => setShowCalc(true)} aria-label={t.calculatorTitle} className="min-w-14 min-h-14 rounded-xl bg-blue-600 text-white flex items-center justify-center cursor-pointer active:bg-blue-800 shrink-0">
                <Calculator className="w-6 h-6" />
              </button>
            </div>
            <div role="radiogroup" aria-label="Currency" className="mt-2 inline-grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {(['IQD', 'USD'] as CurrencyCode[]).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={currency === c} onClick={() => setCurrency(c)} className={`min-h-10 px-4 rounded-lg text-sm font-bold cursor-pointer ${currency === c ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-500'}`}>
                  {c === 'IQD' ? (lang === 'ckb' ? 'دینار' : 'IQD') : '$ USD'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className={labelCls}>{t.dueDateLabel}</p>
            <div className="flex flex-wrap gap-2">
              {dueChips.map((c) => (
                <button key={c.label} type="button" aria-pressed={dueDate === c.value} onClick={() => setDueDate(c.value)} className={`min-h-10 px-3 rounded-full text-sm font-semibold cursor-pointer border ${dueDate === c.value ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'}`}>
                  {c.label}
                </button>
              ))}
              <input type="date" aria-label={t.dueDateLabel} value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="min-h-10 px-3 rounded-full border border-slate-200 dark:border-slate-700 bg-transparent text-sm text-slate-700 dark:text-slate-300" />
            </div>
          </div>

          <div>
            <label htmlFor="tx-date" className={labelCls}>{t.txDateLabel}</label>
            <input id="tx-date" type="datetime-local" value={txDate} onChange={(e) => setTxDate(e.target.value)} className={inputCls} />
          </div>

          <div>
            <label htmlFor="tx-note" className={labelCls}>{t.noteLabel}</label>
            <textarea id="tx-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.notePlaceholder} className={`${inputCls} py-3`} />
          </div>

          <div className="flex items-start gap-3">
            <div className="flex-1">
              <p className={labelCls}>{t.colorTagLabel}</p>
              <div className="flex flex-wrap gap-1.5">
                {TRANSACTION_PALETTE.slice(0, 9).map((c) => (
                  <button key={c} type="button" aria-label={c} aria-pressed={colorTag === c} onClick={() => setColorTag(colorTag === c ? undefined : c)} className={`w-8 h-8 rounded-full cursor-pointer ring-offset-2 dark:ring-offset-slate-900 ${colorTag === c ? 'ring-2 ring-slate-900 dark:ring-white' : ''}`} style={{ backgroundColor: c }} />
                ))}
              </div>
            </div>
            <div>
              <p className={labelCls}>{t.receiptPhotoLabel}</p>
              {receipt ? (
                <div className="relative">
                  <img src={receipt} alt={t.receiptPhotoLabel} className="w-16 h-16 rounded-xl object-cover" />
                  <button type="button" onClick={() => setReceipt(undefined)} aria-label={t.deleteBtn} className="absolute -top-2 -end-2 w-7 h-7 rounded-full bg-slate-900 text-white flex items-center justify-center cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => fileRef.current?.click()} aria-label={t.attachPhotoBtn} className="w-16 h-16 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 text-slate-500 flex items-center justify-center cursor-pointer">
                  <Camera className="w-6 h-6" />
                </button>
              )}
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPhoto} />
            </div>
          </div>
        </section>
      </Sheet>

      {showCalc && (
        <InlineCalculatorModal
          initialValue={amountText}
          lang={lang}
          onClose={() => setShowCalc(false)}
          onApply={(v) => {
            setAmountText(formatNumberOnly(v, currency));
            setShowCalc(false);
          }}
        />
      )}
    </>
  );
};

const BalanceInline: React.FC<{
  s: PersonWithSummary;
  lang: LanguageCode;
  colorMode: ColorSemanticMode;
  compact?: boolean;
}> = ({ s, lang, colorMode, compact }) => {
  const t = UI_STRINGS[lang];
  const items = [s.iqd, s.usd].filter((c) => c.netBalance !== 0);
  if (items.length === 0) {
    return <span className="text-xs font-semibold text-slate-500">{t.settledBadge}</span>;
  }
  return (
    <span className={`flex ${compact ? 'flex-col items-end' : 'flex-wrap'} gap-1`}>
      {items.map((c) => {
        const sem = getBalanceSemantics(c.netBalance, colorMode);
        return (
          <span key={c.currency} className={`text-xs font-bold tabular-nums ${sem.textClass}`}>
            {formatMoney(Math.abs(c.netBalance), c.currency, lang)}
            {!compact && ` · ${c.netBalance > 0 ? t.theyOweYouBadge : t.youOweThemBadge}`}
          </span>
        );
      })}
    </span>
  );
};
