import type {
  CurrencyLedgerSummary,
  EnrichedTransaction,
  LanguageCode,
  Person
} from '../types';
import { formatMoney, formatTxDateTime, toLocalDateString } from './ledger';
import { formatPhoneDisplay } from './phone';
import { UI_STRINGS, getTxTypeLabel } from '../i18n/translations';

/**
 * Downscales and compresses an attached receipt photo on-device so IndexedDB stays fast & lean.
 */
export async function compressReceiptImage(file: File, maxDim = 1200): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Generates an on-device PNG visual statement/receipt card ready for iOS Web Share (WhatsApp / Telegram / Photos).
 */
export async function generateVisualReceiptBlob(opts: {
  person: Person;
  summary: CurrencyLedgerSummary;
  singleTx?: EnrichedTransaction;
  dueDate?: string;
  lang: LanguageCode;
}): Promise<Blob> {
  const { person, summary, singleTx, dueDate, lang } = opts;
  const t = UI_STRINGS[lang];
  const isRtl = lang === 'ckb';

  const width = 900;
  const height = singleTx ? 940 : 880;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.direction = isRtl ? 'rtl' : 'ltr';

  // Background
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, width, height);

  // Header gradient banner
  const grad = ctx.createLinearGradient(0, 0, width, 240);
  grad.addColorStop(0, '#1e3a8a');
  grad.addColorStop(1, '#2563eb');
  ctx.fillStyle = grad;
  roundRect(ctx, 36, 36, width - 72, 190, 32);
  ctx.fill();

  const fontStack = '"Vazirmatn", -apple-system, BlinkMacSystemFont, sans-serif';

  // App Brand & Date
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `600 24px ${fontStack}`;
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.fillText(t.appName, isRtl ? width - 84 : 84, 98);

  ctx.textAlign = isRtl ? 'left' : 'right';
  ctx.direction = 'ltr';
  ctx.fillText(toLocalDateString(), isRtl ? 84 : width - 84, 98);

  // Person Name & Phone
  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 40px ${fontStack}`;
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.fillText(person.displayName, isRtl ? width - 84 : 84, 160);

  if (person.phone1Normalized) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = `500 24px ${fontStack}`;
    ctx.direction = 'ltr';
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillText(formatPhoneDisplay(person.phone1Normalized), isRtl ? width - 84 : 84, 198);
  }

  // Main Card
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, 36, 252, width - 72, height - 292, 32);
  ctx.fill();

  // Status Badge & Net Balance
  const net = singleTx ? singleTx.runningBalance : summary.netBalance;
  const statusColor = net > 0 ? '#059669' : net < 0 ? '#e11d48' : '#475569';
  const statusBg = net > 0 ? '#ecfdf5' : net < 0 ? '#fff1f2' : '#f1f5f9';
  const statusText =
    net > 0 ? t.theyOweYouBadge : net < 0 ? t.youOweThemBadge : t.settledBadge;

  ctx.fillStyle = statusBg;
  roundRect(ctx, 84, 290, width - 168, 175, 24);
  ctx.fill();

  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  ctx.fillStyle = statusColor;
  ctx.font = `700 26px ${fontStack}`;
  ctx.fillText(`${t.remainingCol} (${statusText})`, width / 2, 344);

  ctx.font = `800 54px ${fontStack}`;
  ctx.fillText(formatMoney(Math.abs(net), summary.currency, lang), width / 2, 420);

  let y = 528;
  const drawRow = (label: string, value: string, highlight = false) => {
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.font = `600 26px ${fontStack}`;
    ctx.fillStyle = '#64748b';
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillText(label, isRtl ? width - 92 : 92, y);

    ctx.font = `${highlight ? '800' : '700'} 28px ${fontStack}`;
    ctx.fillStyle = highlight ? '#0f172a' : '#1e293b';
    ctx.textAlign = isRtl ? 'left' : 'right';
    ctx.fillText(value, isRtl ? 92 : width - 92, y);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(92, y + 24);
    ctx.lineTo(width - 92, y + 24);
    ctx.stroke();
    y += 72;
  };

  if (singleTx) {
    const { dateStr, timeStr } = formatTxDateTime(singleTx.txDate, lang);
    drawRow(t.tableColType, getTxTypeLabel(singleTx.type, lang), true);
    drawRow(t.amountLabel, formatMoney(singleTx.amount, singleTx.currency, lang), true);
    drawRow(t.tableColDate, `${dateStr} ${timeStr}`.trim());
    if (singleTx.note) {
      drawRow(t.noteLabel, singleTx.note.slice(0, 38));
    }
  } else {
    drawRow(t.totalGivenCol, formatMoney(summary.totalGiven, summary.currency, lang));
    drawRow(t.totalReceivedCol, formatMoney(summary.totalReceived, summary.currency, lang));
    drawRow(t.txCountUnit, String(summary.transactionCount));
    if (dueDate) {
      drawRow(
        net >= 0 ? t.dueDateCollect : t.dueDateRepay,
        dueDate
      );
    }
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to create receipt image'));
    }, 'image/png');
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
