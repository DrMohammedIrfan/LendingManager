import React, { useState } from 'react';
import { MessageSquare, Image as ImageIcon, Printer, Copy, Phone, RotateCcw } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import type {
  CurrencyCode,
  EnrichedTransaction,
  LanguageCode,
  MessageTemplateConfig,
  PersonWithSummary,
  TemplateScope
} from '../types';
import {
  DEFAULT_OVERALL_TEMPLATE_CKB,
  DEFAULT_SINGLE_TX_TEMPLATE_CKB,
  UI_STRINGS,
  interpolateOverallStatement,
  interpolateSingleTxReceipt
} from '../i18n/translations';
import { db } from '../db/database';
import { toWhatsAppDigits } from '../lib/phone';
import { generateVisualReceiptBlob } from '../lib/receiptCanvas';
import { Sheet } from './Sheet';
import { WhatsAppIcon } from './Icons';

export function openWhatsApp(phoneNormalized: string, text: string) {
  const digits = phoneNormalized ? toWhatsAppDigits(phoneNormalized) : '';
  const url = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener');
}

export function openSms(phoneNormalized: string, text: string) {
  // iOS uses "&body=", Android "?body=" — "&" works on iOS, "?" on both modern platforms
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  window.location.href = `sms:${phoneNormalized}${isIOS ? '&' : '?'}body=${encodeURIComponent(text)}`;
}

interface ShareProps {
  lang: LanguageCode;
  summary: PersonWithSummary;
  currency: CurrencyCode;
  singleTx?: EnrichedTransaction;
  onClose: () => void;
  onOpenPrint: () => void;
  onToast: (m: string) => void;
}

export const ShareSheet: React.FC<ShareProps> = ({
  lang,
  summary,
  currency,
  singleTx,
  onClose,
  onOpenPrint,
  onToast
}) => {
  const t = UI_STRINGS[lang];
  const overallTpl = useLiveQuery(() => db.templates.get('OVERALL_STATEMENT'), []) || DEFAULT_OVERALL_TEMPLATE_CKB;
  const singleTpl = useLiveQuery(() => db.templates.get('SINGLE_TX_RECEIPT'), []) || DEFAULT_SINGLE_TX_TEMPLATE_CKB;
  const { person } = summary;
  const cur = currency === 'IQD' ? summary.iqd : summary.usd;

  const text = singleTx
    ? interpolateSingleTxReceipt(singleTpl, person, singleTx, lang)
    : interpolateOverallStatement(overallTpl, person, cur, summary.effectiveDueDate, lang);

  const shareImage = async () => {
    try {
      const blob = await generateVisualReceiptBlob({
        person,
        summary: cur,
        singleTx,
        dueDate: summary.effectiveDueDate,
        lang
      });
      const file = new File([blob], `receipt-${person.displayName}.png`, { type: 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
    } catch {
      /* cancelled */
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(t.copiedToast);
    } catch {
      /* ignore */
    }
  };

  const actions = [
    {
      label: t.sendWhatsApp,
      Icon: WhatsAppIcon,
      cls: 'bg-[#25D366] text-white',
      onClick: () => openWhatsApp(person.phone1Normalized, text)
    },
    person.phone1Normalized && {
      label: t.sendSms,
      Icon: MessageSquare,
      cls: 'bg-blue-600 text-white',
      onClick: () => openSms(person.phone1Normalized, text)
    },
    { label: t.sendAsImage, Icon: ImageIcon, cls: 'bg-violet-600 text-white', onClick: shareImage },
    { label: t.printOrPdf, Icon: Printer, cls: 'bg-slate-700 text-white', onClick: onOpenPrint },
    { label: t.copyText, Icon: Copy, cls: 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-white', onClick: copy },
    person.phone1Normalized && {
      label: t.callPerson,
      Icon: Phone,
      cls: 'bg-emerald-600 text-white',
      onClick: () => (window.location.href = `tel:${person.phone1Normalized}`)
    }
  ].filter(Boolean) as { label: string; Icon: React.FC<{ className?: string }>; cls: string; onClick: () => void }[];

  return (
    <Sheet title={t.shareSheetTitle} onClose={onClose} closeLabel={t.cancelBtn} z="z-[60]">
      <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed rounded-2xl bg-slate-100 dark:bg-slate-800 p-3.5 mb-4 text-slate-800 dark:text-slate-200">
        {text}
      </pre>
      <div className="grid grid-cols-2 gap-2">
        {actions.map(({ label, Icon, cls, onClick }) => (
          <button
            key={label}
            type="button"
            onClick={onClick}
            className={`min-h-14 rounded-2xl px-3 font-bold text-sm flex items-center gap-2 cursor-pointer active:opacity-80 ${cls}`}
          >
            <Icon className="w-5 h-5 shrink-0" />
            <span className="text-start">{label}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
};

/* ------------------------------------------------------------------ */

export const TemplateStudioSheet: React.FC<{ lang: LanguageCode; onClose: () => void; onToast: (m: string) => void }> = ({
  lang,
  onClose,
  onToast
}) => {
  const t = UI_STRINGS[lang];
  const [scope, setScope] = useState<TemplateScope>('OVERALL_STATEMENT');
  const stored = useLiveQuery(() => db.templates.get(scope), [scope]);
  const fallback = scope === 'OVERALL_STATEMENT' ? DEFAULT_OVERALL_TEMPLATE_CKB : DEFAULT_SINGLE_TX_TEMPLATE_CKB;
  const [draft, setDraft] = useState<MessageTemplateConfig | null>(null);
  const tpl = draft && draft.id === scope ? draft : stored || fallback;

  const update = (patch: Partial<MessageTemplateConfig>) => setDraft({ ...tpl, ...patch });

  const vars =
    scope === 'OVERALL_STATEMENT'
      ? ['{name}', '{status}', '{net_amount}', '{total_given}', '{total_received}', '{due_date}', '{date}']
      : ['{name}', '{tx_type}', '{tx_amount}', '{net_amount}', '{status}', '{note}', '{date}'];

  const save = async () => {
    await db.templates.put(tpl);
    setDraft(null);
    onToast(lang === 'ckb' ? 'پاشەکەوت کرا' : 'Saved');
  };

  const fieldCls =
    'w-full rounded-xl bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-blue-500 outline-none p-3 text-sm text-slate-900 dark:text-white';

  const phrases: { key: keyof MessageTemplateConfig; label: string }[] = [
    { key: 'theyOweStatus', label: lang === 'ckb' ? 'دەقی (تۆ قەرزاری منیت)' : 'They owe me' },
    { key: 'iOweStatus', label: lang === 'ckb' ? 'دەقی (من قەرزاری تۆم)' : 'I owe them' },
    { key: 'settledStatus', label: lang === 'ckb' ? 'دەقی (پاکتاوکراو)' : 'Settled' },
    { key: 'lentLabel', label: t.txTypeLent },
    { key: 'receivedBackLabel', label: t.txTypeReceivedBack },
    { key: 'borrowedLabel', label: t.txTypeBorrowed },
    { key: 'paidBackLabel', label: t.txTypePaidBack }
  ];

  return (
    <Sheet
      title={t.templateStudioTitle}
      onClose={onClose}
      closeLabel={t.cancelBtn}
      z="z-[60]"
      footer={
        <div className="flex gap-2">
          <button type="button" onClick={() => setDraft({ ...fallback })} className="min-h-12 px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm flex items-center gap-2 cursor-pointer">
            <RotateCcw className="w-4 h-4" aria-hidden="true" /> {t.templateResetBtn}
          </button>
          <button type="button" onClick={save} className="flex-1 min-h-12 rounded-2xl bg-blue-600 text-white font-bold cursor-pointer">
            {t.saveBtn}
          </button>
        </div>
      }
    >
      <div role="tablist" className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 mb-4">
        {(['OVERALL_STATEMENT', 'SINGLE_TX_RECEIPT'] as TemplateScope[]).map((s) => (
          <button key={s} role="tab" aria-selected={scope === s} type="button" onClick={() => setScope(s)} className={`min-h-11 rounded-xl text-sm font-bold cursor-pointer ${scope === s ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-500'}`}>
            {s === 'OVERALL_STATEMENT' ? t.templateTabOverall : t.templateTabSingle}
          </button>
        ))}
      </div>

      <textarea aria-label={t.templateStudioTitle} rows={7} value={tpl.body} onChange={(e) => update({ body: e.target.value })} className={`${fieldCls} leading-relaxed`} />

      <p className="text-xs font-bold text-slate-500 mt-3 mb-2">{t.templatePlaceholdersLabel}</p>
      <div dir="ltr" className="flex flex-wrap gap-1.5 mb-4">
        {vars.map((v) => (
          <button key={v} type="button" onClick={() => update({ body: `${tpl.body}${v}` })} className="min-h-9 px-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-mono font-semibold cursor-pointer">
            {v}
          </button>
        ))}
      </div>

      <p className="text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">{t.templatePhrasesLabel}</p>
      <div className="space-y-2.5">
        {phrases.map((p) => (
          <label key={p.key} className="block">
            <span className="text-xs font-semibold text-slate-500">{p.label}</span>
            <input value={String(tpl[p.key] ?? '')} onChange={(e) => update({ [p.key]: e.target.value } as Partial<MessageTemplateConfig>)} className={`${fieldCls} min-h-11 mt-1`} />
          </label>
        ))}
      </div>
    </Sheet>
  );
};

/* ------------------------------------------------------------------ */

export const PrintSheet: React.FC<{
  lang: LanguageCode;
  onClose: () => void;
  onPrint: (opts: { from: string; to: string; format: 'detailed' | 'compact' }) => void;
  defaultFrom: string;
  defaultTo: string;
}> = ({ lang, onClose, onPrint, defaultFrom, defaultTo }) => {
  const t = UI_STRINGS[lang];
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const inputCls = 'w-full min-h-12 rounded-xl bg-slate-100 dark:bg-slate-800 px-3 text-slate-900 dark:text-white';
  return (
    <Sheet title={t.printModalTitle} onClose={onClose} closeLabel={t.cancelBtn} z="z-[60]">
      <div className="grid grid-cols-2 gap-3 mb-4">
        <label className="block">
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t.startDateLabel}</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${inputCls} mt-1`} />
        </label>
        <label className="block">
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t.endDateLabel}</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${inputCls} mt-1`} />
        </label>
      </div>
      <div className="space-y-2">
        <button type="button" onClick={() => onPrint({ from, to, format: 'detailed' })} className="w-full min-h-13 rounded-2xl bg-blue-600 text-white font-bold cursor-pointer">
          {t.printFormatDetailed}
        </button>
        <button type="button" onClick={() => onPrint({ from, to, format: 'compact' })} className="w-full min-h-13 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-white font-bold cursor-pointer">
          {t.printFormatCompact}
        </button>
      </div>
    </Sheet>
  );
};
