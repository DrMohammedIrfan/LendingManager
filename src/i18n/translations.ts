import type {
  CurrencyCode,
  CurrencyLedgerSummary,
  EnrichedTransaction,
  LanguageCode,
  MessageTemplateConfig,
  Person,
  TransactionType
} from '../types';
import { formatMoney, formatTxDateTime, toLocalDateString } from '../lib/ledger';

export const DEFAULT_OVERALL_TEMPLATE_CKB: MessageTemplateConfig = {
  id: 'OVERALL_STATEMENT',
  body:
    'سڵاو بەڕێز {name}\n' +
    '{status}\n' +
    'کۆی پێدراو: {total_given}\n' +
    'کۆی وەرگیراو: {total_received}\n' +
    'بڕی ماوە: {net_amount}\n' +
    'بەروار: {date}',
  theyOweStatus: 'تۆ قەرزاری منیت بەم بڕەی خوارەوە:',
  iOweStatus: 'من قەرزاری تۆم بەم بڕەی خوارەوە:',
  settledStatus: 'هەژمارەکەمان بە تەواوی پاکتاو کراوە (٠).',
  lentLabel: 'قەرز پێدان',
  receivedBackLabel: 'وەرگرتنەوەی قەرز',
  borrowedLabel: 'قەرز وەرگرتن',
  paidBackLabel: 'دانەوەی قەرز'
};

export const DEFAULT_SINGLE_TX_TEMPLATE_CKB: MessageTemplateConfig = {
  id: 'SINGLE_TX_RECEIPT',
  body:
    'سڵاو بەڕێز {name}\n' +
    'مامەڵەی نوێ تۆمارکرا:\n' +
    'جۆری مامەڵە: {tx_type}\n' +
    'بڕی پارە: {tx_amount}\n' +
    'ڕەسیدی ئێستا: {net_amount} ({status})\n' +
    'بەروار: {date}',
  theyOweStatus: 'قەرزاری منیت',
  iOweStatus: 'من قەرزارم',
  settledStatus: 'پاکتاوکراو',
  lentLabel: 'قەرز پێدان',
  receivedBackLabel: 'وەرگرتنەوەی قەرز',
  borrowedLabel: 'قەرز وەرگرتن',
  paidBackLabel: 'دانەوەی قەرز'
};

export function interpolateOverallStatement(
  tpl: MessageTemplateConfig,
  person: Person,
  summary: CurrencyLedgerSummary,
  dueDate: string | undefined,
  lang: LanguageCode
): string {
  const status =
    summary.netBalance > 0
      ? tpl.theyOweStatus
      : summary.netBalance < 0
      ? tpl.iOweStatus
      : tpl.settledStatus;

  const replacements: Record<string, string> = {
    '{name}': person.displayName,
    '{status}': status,
    '{net_amount}': formatMoney(Math.abs(summary.netBalance), summary.currency, lang),
    '{remaining_amount}': formatMoney(Math.abs(summary.netBalance), summary.currency, lang),
    '{total_given}': formatMoney(summary.totalGiven, summary.currency, lang),
    '{total_received}': formatMoney(summary.totalReceived, summary.currency, lang),
    '{due_date}': dueDate || '-',
    '{date}': toLocalDateString()
  };

  let out = tpl.body;
  for (const [k, v] of Object.entries(replacements)) {
    out = out.split(k).join(v);
  }
  return out;
}

export function interpolateSingleTxReceipt(
  tpl: MessageTemplateConfig,
  person: Person,
  tx: EnrichedTransaction,
  lang: LanguageCode
): string {
  const txTypeLabel =
    tx.type === 'LENT'
      ? tpl.lentLabel
      : tx.type === 'RECEIVED_BACK'
      ? tpl.receivedBackLabel
      : tx.type === 'BORROWED'
      ? tpl.borrowedLabel
      : tpl.paidBackLabel;

  const status =
    tx.runningBalance > 0
      ? tpl.theyOweStatus
      : tx.runningBalance < 0
      ? tpl.iOweStatus
      : tpl.settledStatus;

  const { dateStr, timeStr } = formatTxDateTime(tx.txDate, lang);

  const replacements: Record<string, string> = {
    '{name}': person.displayName,
    '{tx_type}': txTypeLabel,
    '{tx_amount}': formatMoney(tx.amount, tx.currency, lang),
    '{net_amount}': formatMoney(Math.abs(tx.runningBalance), tx.currency, lang),
    '{remaining_amount}': formatMoney(Math.abs(tx.runningBalance), tx.currency, lang),
    '{status}': status,
    '{note}': tx.note || '-',
    '{date}': timeStr ? `${dateStr} ${timeStr}` : dateStr
  };

  let out = tpl.body;
  for (const [k, v] of Object.entries(replacements)) {
    out = out.split(k).join(v);
  }
  return out;
}

export const UI_STRINGS = {
  ckb: {
    appName: 'قەرزەکانم',
    appSubtitle: 'تۆماری قەرز پێدان و قەرز وەرگرتن',
    netDebtsTitle: 'پوختەی گشتیی قەرزەکان',
    theyOweMeCard: 'قەرز پێدان (لای خەڵک)',
    iOweThemCard: 'قەرز وەرگرتن (لەسەر من)',
    peopleCount: 'کەس',
    filterAll: 'هەمووی',
    filterTheyOwe: 'قەرزاری منن',
    filterIOwe: 'من قەرزارم',
    filterOverdue: 'بەسەرچوو',
    filterSettled: 'پاکتاوکراو',
    searchPlaceholder: 'گەڕان بە ناو، ژمارەی مۆبایل، یان تێبینی...',
    sortRecent: 'نوێکراوەکان',
    sortAmount: 'بڕی ماوە',
    sortDueDate: 'بەرواری دانەوە',
    sortName: 'ناوی کەسەکە',
    theyOweYouBadge: 'قەرزاری تۆیە',
    youOweThemBadge: 'تۆ قەرزاری',
    settledBadge: 'پاکتاوکراو',
    dueDateCollect: 'بەرواری وەرگرتنەوە',
    dueDateRepay: 'بەرواری دانەوە',
    lastUpdated: 'دوا نوێکردنەوە',
    txCountUnit: 'مامەڵە',
    addTransactionBtn: 'مامەڵەی نوێ',
    emptyStateTitle: 'هیچ قەرزێک تۆمار نەکراوە',
    emptyStateDesc: 'کرتە لە دوگمەی "+" بکە بۆ زیادکردنی یەکەم قەرز پێدان یان قەرز وەرگرتن',
    noSearchMatch: 'هیچ ئەنجامێک نەدۆزرایەوە',
    // 2-Tab Add Modal
    addModalTitle: 'تۆمارکردنی مامەڵە',
    tabExistingPeople: 'کەسانی پێشوو',
    tabNewPerson: 'کەسی نوێ',
    searchExistingPerson: 'گەڕان لە کەسانی پێشوو (ناو یان ژمارە)...',
    recentPeopleLabel: 'دوایین کەسەکان',
    allPeopleLabel: 'هەموو کەسەکان',
    switchToNewPersonWithQuery: 'زیادکردنی وەک کەسی نوێ',
    selectedPersonLabel: 'کەسی هەڵبژێردراو',
    changePersonBtn: 'گۆڕین',
    nameLabel: 'ناوی کەسەکە',
    namePlaceholder: 'بۆ نموونە: محەمەد ئەحمەد',
    pickContactBtn: 'هەڵبژاردن لە ناوەکان',
    phone1Label: 'ژمارەی مۆبایل',
    phonePlaceholder: '750 342 7135',
    addSecondPhoneBtn: '+ ژمارەی مۆبایلی دووەم',
    phone2Label: 'ژمارەی مۆبایل ٢ (ئارەزوومەندانە)',
    noPhoneToggle: 'بێ ژمارەی مۆبایل',
    duplicatePhoneDetected: 'ئەم ژمارەیە پێشتر تۆمارکراوە بە ناوی:',
    useExistingPersonBtn: 'تۆمارکردن لەسەر هەمان هەژمار',
    updateNameTooCheckbox: 'نوێکردنەوەی ناوەکەشی بۆ ئەم ڕێنووسە',
    morePersonOptions: 'سنووری قەرز و زانیاری زیاتر',
    creditLimitLabel: 'سنووری قەرز (ئارەزوومەندانە)',
    creditLimitPlaceholder: 'بۆ نموونە: 500,000',
    selectTxTypeLabel: 'جۆری مامەڵە هەڵبژێرە',
    txTypeLent: 'قەرز پێدان',
    txTypeLentSub: 'من پارەم پێداوە',
    txTypeBorrowed: 'قەرز وەرگرتن',
    txTypeBorrowedSub: 'من پارەم لێ وەرگرتووە',
    txTypeReceivedBack: 'وەرگرتنەوەی قەرز',
    txTypeReceivedBackSub: 'ئەو پارەی بۆ گەڕاندمەوە',
    txTypePaidBack: 'دانەوەی قەرز',
    txTypePaidBackSub: 'من پارەم بۆ گەڕاندەوە',
    settleFullBalanceChip: 'پاکتاوکردنی تەواوی بڕی ماوە',
    amountLabel: 'بڕی پارە',
    amountPlaceholder: '0',
    calculatorTitle: 'ژمێرەر',
    calcUseValue: 'بەکارهێنان',
    txDateLabel: 'بەرواری مامەڵە',
    dueDateLabel: 'بەرواری گەڕاندنەوە (ئارەزوومەندانە)',
    dueNone: 'بێ بەروار',
    dueTomorrow: 'سبەی',
    dueNextWeek: 'هەفتەیەک',
    dueNextMonth: 'مانگێک',
    noteLabel: 'تێبینی',
    notePlaceholder: 'تێبینی بنووسە (ئارەزوومەندانە)...',
    receiptPhotoLabel: 'وێنەی پسووڵە',
    attachPhotoBtn: 'زیادکردنی وێنە',
    colorTagLabel: 'ڕەنگی جیاکەرەوە',
    saveBtn: 'تۆمارکردن',
    cancelBtn: 'پاشگەزبوونەوە',
    updateBtn: 'نوێکردنەوە',
    deleteBtn: 'سڕینەوە',
    // Person Detail Screen
    showAsCards: 'پیشاندانی داتاکان',
    showAsTable: 'پیشاندان وەک خشتە',
    searchInLedger: 'گەڕان لە مامەڵەکانی ئەم کەسە...',
    totalGivenCol: 'کۆی پێدراو',
    totalReceivedCol: 'کۆی وەرگیراو',
    remainingCol: 'بڕی ماوە',
    runningBalanceLabel: 'ڕەسید',
    tableColType: 'جۆر',
    tableColAmount: 'بڕی پارە',
    tableColBalance: 'ڕەسید',
    tableColDate: 'بەروار',
    tableColNote: 'تێبینی',
    creditLimitWarning: 'تێپەڕاندنی سنووری قەرز!',
    settleAllBtn: 'پاکتاوکردنی هەمووی',
    settleConfirmTitle: 'پاکتاوکردنی تەواوی هەژمار',
    settleConfirmDesc: 'ئایا دڵنیایت دەتەوێت مامەڵەیەکی پاکتاوکردن بە بڕی ماوە تۆمار بکەیت و ڕەسید بێتەوە سفر؟',
    confirmYes: 'بەڵێ، پاکتاوی بکە',
    // Share & Communication
    shareSheetTitle: 'ناردنی کشف حیساب / ئاگادارکردنەوە',
    sendWhatsApp: 'ناردن لە وەتساپ (WhatsApp)',
    sendSms: 'ناردن بە کورتەنامە (SMS)',
    sendAsImage: 'ناردنی وەک وێنەی پسووڵە',
    printOrPdf: 'چاپکردن / دەرکردنی PDF',
    copyText: 'کۆپیکردنی دەق',
    copiedToast: 'دەقەکە کۆپی کرا',
    callPerson: 'پەیوەندیکردن',
    templateStudioTitle: 'دەستکاری قاڵبی نامە',
    templateTabOverall: 'دەقی قەرزی گشتی',
    templateTabSingle: 'دەقی ناردنی مامەڵەیەک',
    templateResetBtn: 'گەڕاندنەوە بۆ بنەڕەت',
    templatePreviewLabel: 'نموونەی زیندوو',
    templatePlaceholdersLabel: 'گۆڕاوە ئامادەکان (کرتە بکە بۆ زیادکردن)',
    templatePhrasesLabel: 'دەستکاریکردنی دەقی دۆخەکان',
    // Print Dialog
    printModalTitle: 'چاپکردن و ڕاپۆرتی PDF',
    startDateLabel: 'بەرواری دەستپێکردن',
    endDateLabel: 'بەرواری کۆتایی',
    printFormatDetailed: 'چاپکردنی خشتەی تەواو (A4)',
    printFormatCompact: 'چاپکردنی پسووڵەی کورت',
    // Overdue Screen
    overdueModalTitle: 'قەرزە بەسەرچووەکان',
    noOverdueDesc: 'هیچ قەرزێکی بەسەرچوو نییە',
    // Edit / Merge Person
    editPersonTitle: 'دەستکاری زانیاری کەس',
    mergeWithAnotherPerson: 'تێکەڵکردن لەگەڵ کەسێکی تر',
    mergeDescription: 'هەموو مامەڵەکانی ئەم کەسە دەگوازرێنەوە بۆ کەسی هەڵبژێردراو بە بێ فەوتانی هیچ داتایەک.',
    deletePersonConfirm: 'ئایا دڵنیایت لە سڕینەوەی ئەم کەسە و هەموو مامەڵەکانی؟',
    deleteTxConfirm: 'ئایا دڵنیایت لە سڕینەوەی ئەم مامەڵەیە؟',
    // Settings & Backup
    settingsTitle: 'ڕێکخستن و پاراستنی داتاکان',
    backupSectionTitle: 'پاراستنی داتاکان (ئۆفلاین)',
    backupSectionDesc: 'هەموو داتاکانت تەنها لەناو مۆبایلەکەی خۆتدا پارێزراون. فایلێکی باکئەپ لە Files یان iCloud هەڵبگرە.',
    exportJsonBtn: 'داگرتنی باکئەپ (JSON)',
    importJsonBtn: 'گەڕاندنەوەی باکئەپ',
    exportCsvBtn: 'هەناردەکردن بۆ Excel (CSV)',
    lastBackupLabel: 'دوایین باکئەپ:',
    neverBackedUp: 'هێشتا نەکراوە',
    backupReminderBanner: 'بیرخستنەوە: فایلێکی باکئەپ هەڵبگرە بۆ پاراستنی داتاکانت',
    languageLabel: 'زمان (Language)',
    themeLabel: 'ڕووکار',
    themeLight: 'ڕووناک',
    themeDark: 'تاریک',
    themeSystem: 'سیستەم',
    primaryCurrencyLabel: 'دراوی سەرەکی',
    colorModeLabel: 'شێوازی ڕەنگەکان',
    colorModeAsset: 'سەوز = قەرزاری منن | سوور = من قەرزارم',
    colorModeWise: 'شێوازی Wise Budget (سوور = قەرز پێدان)',
    pinLockLabel: 'قوفڵی ژمارەیی بەرنامە (٤ ژمارە)',
    pinSetBtn: 'دانانی کۆد',
    pinRemoveBtn: 'لابردنی کۆد',
    pinPromptTitle: 'کۆدی تێپەڕبوون داخڵ بکە',
    iosInstallBannerTitle: 'بۆ ئەزموونی تەواو لەسەر ئایفۆن:',
    iosInstallBannerDesc: 'لە سەفاری کرتە لە Share بکە و "Add to Home Screen" هەڵبژێرە بۆ کارکردنی تەواو بەبێ ئینتەرنێت.',
    loadDemoDataBtn: 'تاقیکردنەوە بە داتای نموونەیی',
    importSuccessToast: 'باکئەپ بە سەرکەوتوویی گەڕێندرایەوە'
  },
  en: {
    appName: 'My Debts',
    appSubtitle: 'Offline Lending & Owing Ledger',
    netDebtsTitle: 'Overall Net Position',
    theyOweMeCard: 'Lent (Owed to Me)',
    iOweThemCard: 'Borrowed (I Owe)',
    peopleCount: 'people',
    filterAll: 'All',
    filterTheyOwe: 'They Owe Me',
    filterIOwe: 'I Owe Them',
    filterOverdue: 'Overdue',
    filterSettled: 'Settled',
    searchPlaceholder: 'Search name, phone number, or notes...',
    sortRecent: 'Recently Updated',
    sortAmount: 'Remaining Balance',
    sortDueDate: 'Due Date',
    sortName: 'Person Name',
    theyOweYouBadge: 'Owes You',
    youOweThemBadge: 'You Owe',
    settledBadge: 'Settled',
    dueDateCollect: 'Collection Date',
    dueDateRepay: 'Repayment Date',
    lastUpdated: 'Last Updated',
    txCountUnit: 'txs',
    addTransactionBtn: 'New Entry',
    emptyStateTitle: 'No Debts Recorded Yet',
    emptyStateDesc: 'Tap "+" to record your first lending or borrowing transaction',
    noSearchMatch: 'No matching results found',
    addModalTitle: 'Add Transaction',
    tabExistingPeople: 'Existing People',
    tabNewPerson: 'New Person',
    searchExistingPerson: 'Search existing people (name or phone)...',
    recentPeopleLabel: 'Recent People',
    allPeopleLabel: 'All People',
    switchToNewPersonWithQuery: 'Add as New Person',
    selectedPersonLabel: 'Selected Person',
    changePersonBtn: 'Change',
    nameLabel: 'Person Name',
    namePlaceholder: 'e.g. Mohammed Ahmed',
    pickContactBtn: 'Pick Contact',
    phone1Label: 'Phone Number',
    phonePlaceholder: '750 342 7135',
    addSecondPhoneBtn: '+ Add Second Phone Number',
    phone2Label: 'Phone Number 2 (Optional)',
    noPhoneToggle: 'No phone number',
    duplicatePhoneDetected: 'This phone number already belongs to:',
    useExistingPersonBtn: 'Add to Existing Person',
    updateNameTooCheckbox: 'Also update their display name to this spelling',
    morePersonOptions: 'Credit Limit & Extra Info',
    creditLimitLabel: 'Credit Limit (Optional)',
    creditLimitPlaceholder: 'e.g. 500,000',
    selectTxTypeLabel: 'Transaction Type',
    txTypeLent: 'I Lent',
    txTypeLentSub: 'I gave them money',
    txTypeBorrowed: 'I Borrowed',
    txTypeBorrowedSub: 'I received money from them',
    txTypeReceivedBack: 'They Paid Back',
    txTypeReceivedBackSub: 'Received repayment from them',
    txTypePaidBack: 'I Paid Back',
    txTypePaidBackSub: 'Paid back what I owed',
    settleFullBalanceChip: 'Settle Full Remaining Balance',
    amountLabel: 'Amount',
    amountPlaceholder: '0',
    calculatorTitle: 'Calculator',
    calcUseValue: 'Use Amount',
    txDateLabel: 'Transaction Date',
    dueDateLabel: 'Due Date (Optional)',
    dueNone: 'No Due Date',
    dueTomorrow: 'Tomorrow',
    dueNextWeek: '+1 Week',
    dueNextMonth: '+1 Month',
    noteLabel: 'Note',
    notePlaceholder: 'Add a note (optional)...',
    receiptPhotoLabel: 'Receipt Photo',
    attachPhotoBtn: 'Attach Photo',
    colorTagLabel: 'Highlight Color',
    saveBtn: 'Save Entry',
    cancelBtn: 'Cancel',
    updateBtn: 'Update',
    deleteBtn: 'Delete',
    showAsCards: 'Card View',
    showAsTable: 'Table View',
    searchInLedger: 'Search transactions with this person...',
    totalGivenCol: 'Total Given',
    totalReceivedCol: 'Total Received',
    remainingCol: 'Net Remaining',
    runningBalanceLabel: 'Balance',
    tableColType: 'Type',
    tableColAmount: 'Amount',
    tableColBalance: 'Balance',
    tableColDate: 'Date',
    tableColNote: 'Note',
    creditLimitWarning: 'Credit Limit Exceeded!',
    settleAllBtn: 'Settle All',
    settleConfirmTitle: 'Settle Entire Balance',
    settleConfirmDesc: 'Record an offsetting repayment for the exact remaining balance to bring this ledger to zero?',
    confirmYes: 'Yes, Settle Now',
    shareSheetTitle: 'Send Statement / Reminder',
    sendWhatsApp: 'Send via WhatsApp',
    sendSms: 'Send via SMS',
    sendAsImage: 'Share Visual Receipt Image',
    printOrPdf: 'Print / Save PDF',
    copyText: 'Copy Text',
    copiedToast: 'Copied to clipboard',
    callPerson: 'Call Person',
    templateStudioTitle: 'Message Template Studio',
    templateTabOverall: 'Overall Statement',
    templateTabSingle: 'Single Transaction',
    templateResetBtn: 'Reset Default',
    templatePreviewLabel: 'Live Preview',
    templatePlaceholdersLabel: 'Variables (Tap to Insert)',
    templatePhrasesLabel: 'Customize Status Phrases',
    printModalTitle: 'Print & PDF Statement',
    startDateLabel: 'Start Date',
    endDateLabel: 'End Date',
    printFormatDetailed: 'Full Accounting Table (A4)',
    printFormatCompact: 'Compact Thermal Receipt',
    overdueModalTitle: 'Overdue & Due Today',
    noOverdueDesc: 'No overdue debts right now',
    editPersonTitle: 'Edit Person Details',
    mergeWithAnotherPerson: 'Merge into Another Person',
    mergeDescription: 'All transactions will be safely moved into the target person ledger without losing history.',
    deletePersonConfirm: 'Delete this person and all of their transactions permanently?',
    deleteTxConfirm: 'Delete this transaction?',
    settingsTitle: 'Settings & Local Data',
    backupSectionTitle: 'Offline Data Backup',
    backupSectionDesc: 'All data lives strictly on your device. Save a backup file to iPhone Files / iCloud Drive regularly.',
    exportJsonBtn: 'Export Backup (JSON)',
    importJsonBtn: 'Restore Backup',
    exportCsvBtn: 'Export Excel (CSV)',
    lastBackupLabel: 'Last backup:',
    neverBackedUp: 'Not backed up yet',
    backupReminderBanner: 'Tip: Save a quick backup to Files so your local ledger is always safe',
    languageLabel: 'Language (زمان)',
    themeLabel: 'Appearance',
    themeLight: 'Light',
    themeDark: 'Dark',
    themeSystem: 'System',
    primaryCurrencyLabel: 'Primary Currency',
    colorModeLabel: 'Color Semantics',
    colorModeAsset: 'Green = Owed to Me | Red = I Owe',
    colorModeWise: 'Wise Budget Style (Red = Lent)',
    pinLockLabel: '4-Digit App Passcode',
    pinSetBtn: 'Set Passcode',
    pinRemoveBtn: 'Remove Passcode',
    pinPromptTitle: 'Enter Passcode',
    iosInstallBannerTitle: 'Install on iPhone Home Screen:',
    iosInstallBannerDesc: 'Tap Share in Safari and choose "Add to Home Screen" for full-screen offline use.',
    loadDemoDataBtn: 'Load Sample Demo Data',
    importSuccessToast: 'Backup restored successfully'
  }
} as const;

export type TranslationStrings = (typeof UI_STRINGS)[LanguageCode];

export function getTxTypeLabel(type: TransactionType, lang: LanguageCode): string {
  const t = UI_STRINGS[lang];
  switch (type) {
    case 'LENT':
      return t.txTypeLent;
    case 'RECEIVED_BACK':
      return t.txTypeReceivedBack;
    case 'BORROWED':
      return t.txTypeBorrowed;
    case 'PAID_BACK':
      return t.txTypePaidBack;
  }
}

export function getCurrencyName(currency: CurrencyCode, lang: LanguageCode): string {
  if (currency === 'USD') return '$ USD';
  return lang === 'ckb' ? 'دینار (IQD)' : 'IQD';
}
