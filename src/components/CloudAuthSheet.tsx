import React, { useEffect, useState } from 'react';
import {
  Building2,
  Cloud,
  KeyRound,
  LogOut,
  Server,
  UploadCloud,
  UserCheck,
  Clock,
  ShieldAlert,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff
} from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import type { CurrencyCode, LanguageCode, WorkspaceMember } from '../types';
import { UI_STRINGS } from '../i18n/translations';
import {
  clearCloudConfig,
  createCompanyWorkspace,
  getCloudConfig,
  getEnvCloudConfig,
  migrateLocalDexieToCloud,
  requestJoinByInvite,
  saveCloudConfig,
  setActiveWorkspaceId,
  signInWithPhone,
  signOutCloud,
  signUpWithPhone
} from '../lib/cloudStore';
import { db } from '../db/database';
import { formatPhoneDisplay } from '../lib/phone';
import { Sheet } from './Sheet';

interface Props {
  lang: LanguageCode;
  user: User | null;
  memberships: WorkspaceMember[];
  activeWorkspaceId?: string;
  initialInviteCode?: string;
  onClose: () => void;
  onAuthChanged: () => Promise<void>;
  onSwitchToLocal: () => void;
  onToast: (msg: string) => void;
}

export const CloudAuthSheet: React.FC<Props> = ({
  lang,
  user,
  memberships,
  activeWorkspaceId,
  initialInviteCode,
  onClose,
  onAuthChanged,
  onSwitchToLocal,
  onToast
}) => {
  const t = UI_STRINGS[lang];
  const cfg = getCloudConfig();
  const envCfg = getEnvCloudConfig();
  const hasEnvServer = Boolean(envCfg.supabaseUrl && envCfg.supabaseAnonKey);

  const [showServerForm, setShowServerForm] = useState(!cfg);
  const [urlInput, setUrlInput] = useState(cfg?.supabaseUrl || '');
  const [keyInput, setKeyInput] = useState(cfg?.supabaseAnonKey || '');
  const [vapidInput, setVapidInput] = useState(cfg?.vapidPublicKey || '');

  const [authTab, setAuthTab] = useState<'signin' | 'signup'>(initialInviteCode ? 'signup' : 'signin');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [wsAction, setWsAction] = useState<'create' | 'join'>(initialInviteCode ? 'join' : 'create');
  const [companyName, setCompanyName] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('IQD');
  const [inviteCode, setInviteCode] = useState(initialInviteCode || '');
  const [localTxCount, setLocalTxCount] = useState(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    db.transactions.count().then(setLocalTxCount).catch(() => {});
  }, []);

  const handleSaveServer = async () => {
    setError('');
    if (!urlInput.trim().startsWith('https://') || !keyInput.trim()) {
      return setError(lang === 'ckb' ? 'تکایە بەستەری دروستی https و کلیلەکە بنووسە' : 'Enter valid https:// URL and anon key');
    }
    saveCloudConfig({
      supabaseUrl: urlInput.trim().replace(/\/$/, ''),
      supabaseAnonKey: keyInput.trim(),
      vapidPublicKey: vapidInput.trim() || undefined,
      activeWorkspaceId: cfg?.activeWorkspaceId
    });
    setShowServerForm(false);
    await onAuthChanged();
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!phone.trim() || password.length < 6) {
      return setError(lang === 'ckb' ? 'ژمارەی مۆبایل و وشەی نهێنی (٦+ پیت) بنووسە' : 'Enter phone and password (6+ chars)');
    }
    if (authTab === 'signup' && !name.trim()) {
      return setError(lang === 'ckb' ? 'تکایە ناوی تەواو بنووسە' : 'Enter your full name');
    }
    setLoading(true);
    try {
      if (authTab === 'signup') {
        await signUpWithPhone({ displayName: name, rawPhone: phone, password });
        if (initialInviteCode) {
          await requestJoinByInvite({
            inviteCode: initialInviteCode,
            employeeName: name,
            employeePhone: phone
          });
          onToast(t.pendingApprovalTitle);
        }
      } else {
        await signInWithPhone(phone, password);
      }
      await onAuthChanged();
    } catch (err) {
      setError(String((err as Error).message || err));
    } finally {
      setLoading(false);
    }
  };

  const handleCreateCompany = async () => {
    setError('');
    if (!companyName.trim()) {
      return setError(lang === 'ckb' ? 'ناوی کۆمپانیا بنووسە' : 'Enter company name');
    }
    setLoading(true);
    try {
      const meta = (user?.user_metadata || {}) as { display_name?: string; phone_normalized?: string };
      await createCompanyWorkspace({
        companyName,
        ceoName: meta.display_name || name || 'CEO',
        ceoPhone: meta.phone_normalized || phone || '',
        currency
      });
      await onAuthChanged();
      onToast(lang === 'ckb' ? 'کۆمپانیا دروستکرا ✓' : 'Company created ✓');
      onClose();
    } catch (err) {
      setError(String((err as Error).message || err));
    } finally {
      setLoading(false);
    }
  };

  const handleJoinCompany = async () => {
    setError('');
    if (inviteCode.trim().length < 6) {
      return setError(lang === 'ckb' ? 'کۆدی بانگهێشت بنووسە' : 'Enter invite code');
    }
    setLoading(true);
    try {
      const meta = (user?.user_metadata || {}) as { display_name?: string; phone_normalized?: string };
      await requestJoinByInvite({
        inviteCode,
        employeeName: meta.display_name || name || 'Employee',
        employeePhone: meta.phone_normalized || phone || ''
      });
      await onAuthChanged();
      onToast(t.pendingApprovalTitle);
    } catch (err) {
      setError(String((err as Error).message || err));
    } finally {
      setLoading(false);
    }
  };

  const handleMigrate = async () => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    setError('');
    try {
      const res = await migrateLocalDexieToCloud(activeWorkspaceId);
      await onAuthChanged();
      onToast(
        lang === 'ckb'
          ? `${res.personsImported} کەس و ${res.transactionsImported} مامەڵە گواسترانەوە ✓`
          : `Migrated ${res.personsImported} people & ${res.transactionsImported} txs ✓`
      );
    } catch (err) {
      setError(String((err as Error).message || err));
    } finally {
      setLoading(false);
    }
  };

  const inputCls =
    'w-full min-h-12 rounded-xl bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-blue-500 outline-none px-3.5 text-base text-slate-900 dark:text-white';

  return (
    <Sheet title={t.cloudServerTitle} onClose={onClose} closeLabel={t.cancelBtn} fullScreen>
      {error && (
        <div role="alert" className="mb-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-sm font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* 1. Private Server Connection Form */}
      {showServerForm || !cfg ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t.cloudSetupDesc}</p>
          <label className="block">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">{t.supabaseUrlLabel}</span>
            <input
              dir="ltr"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://xxxx.supabase.co"
              className={`${inputCls} mt-1 font-mono`}
            />
          </label>
          <label className="block">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">{t.supabaseKeyLabel}</span>
            <input
              dir="ltr"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="eyJhbGciOi..."
              className={`${inputCls} mt-1 font-mono`}
            />
          </label>
          <label className="block">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">{t.vapidKeyLabel}</span>
            <input
              dir="ltr"
              value={vapidInput}
              onChange={(e) => setVapidInput(e.target.value)}
              placeholder="BEl62i..."
              className={`${inputCls} mt-1 font-mono`}
            />
          </label>
          <button
            type="button"
            onClick={handleSaveServer}
            className="w-full min-h-12 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Server className="w-4 h-4" aria-hidden="true" />
            {t.saveServerConfigBtn}
          </button>
          {cfg && (
            <button
              type="button"
              onClick={() => setShowServerForm(false)}
              className="w-full min-h-11 text-sm font-semibold text-slate-500 cursor-pointer"
            >
              {t.cancelBtn}
            </button>
          )}
        </div>
      ) : !user ? (
        /* 2. Phone + Password Auth */
        <form onSubmit={handleAuth} className="space-y-3">
          <div role="tablist" className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
            {(['signin', 'signup'] as const).map((tabId) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={authTab === tabId}
                onClick={() => setAuthTab(tabId)}
                className={`min-h-11 rounded-xl text-sm font-bold cursor-pointer ${
                  authTab === tabId
                    ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-300 shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                {tabId === 'signin' ? t.signInTab : t.signUpTab}
              </button>
            ))}
          </div>

          {authTab === 'signup' && (
            <label className="block">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">{t.nameLabel}</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t.namePlaceholder}
                autoComplete="name"
                autoCorrect="off"
                enterKeyHint="next"
                className={`${inputCls} mt-1`}
              />
            </label>
          )}

          <label className="block">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">{t.phone1Label}</span>
            <div dir="ltr" className="flex gap-2 mt-1">
              <span className="min-h-12 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center font-bold text-base text-slate-700 dark:text-slate-200 shrink-0 tabular-nums">
                +964
              </span>
              <input
                dir="ltr"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                autoCapitalize="none"
                autoCorrect="off"
                enterKeyHint="next"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t.phonePlaceholder}
                className={`${inputCls} tabular-nums`}
              />
            </div>
          </label>

          <label className="block">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">{t.passwordLabel}</span>
            <div dir="ltr" className="relative mt-1">
              <input
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
                autoCapitalize="none"
                autoCorrect="off"
                enterKeyHint="done"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className={`${inputCls} pe-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 end-0 min-w-12 flex items-center justify-center text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </label>

          <div className="pt-2 pb-4">
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-13 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-base cursor-pointer shadow-md"
            >
              {authTab === 'signin' ? t.signInBtn : t.signUpBtn}
            </button>
          </div>

          {!hasEnvServer && (
            <button
              type="button"
              onClick={() => setShowServerForm(true)}
              className="w-full min-h-10 text-xs font-semibold text-slate-500 cursor-pointer"
            >
              {t.cloudServerConfigBtn}
            </button>
          )}
        </form>
      ) : (
        /* 3. Signed-in Workspace Selector / Create / Join / Migration */
        <div className="space-y-4">
          <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 p-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold text-sm truncate">
                {((user.user_metadata as { display_name?: string })?.display_name) || user.email}
              </p>
              {(user.user_metadata as { phone_normalized?: string })?.phone_normalized && (
                <bdi dir="ltr" className="text-xs text-slate-500 tabular-nums">
                  {formatPhoneDisplay((user.user_metadata as { phone_normalized?: string }).phone_normalized!)}
                </bdi>
              )}
            </div>
            <button
              type="button"
              onClick={async () => {
                await signOutCloud();
                await onAuthChanged();
              }}
              className="min-h-10 px-3 rounded-xl bg-white dark:bg-slate-900 text-rose-600 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              {t.signOutBtn}
            </button>
          </div>

          {memberships.length > 0 && (
            <div className="space-y-2">
              {memberships.map((m) => {
                const isSelected = m.workspaceId === activeWorkspaceId;
                return (
                  <div
                    key={m.id}
                    className={`rounded-2xl border p-3 ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate">{m.workspace?.name || m.workspaceId}</p>
                        <p className="text-xs text-slate-500">
                          {m.role === 'CEO' ? t.roleCeo : m.role === 'ACCOUNTANT' ? t.roleAccountant : m.role === 'VIEWER' ? t.roleViewer : t.roleStaff}
                        </p>
                      </div>
                      {m.status === 'ACTIVE' ? (
                        <button
                          type="button"
                          onClick={async () => {
                            setActiveWorkspaceId(m.workspaceId);
                            await onAuthChanged();
                            onClose();
                          }}
                          className={`min-h-10 px-3 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer ${
                            isSelected ? 'bg-blue-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-white'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                          {isSelected ? (lang === 'ckb' ? 'چالاکە' : 'Active') : (lang === 'ckb' ? 'هەڵبژاردن' : 'Open')}
                        </button>
                      ) : m.status === 'PENDING' ? (
                        <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          {t.pendingApprovalTitle}
                        </span>
                      ) : (
                        <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 flex items-center gap-1">
                          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                          {t.suspendedTitle}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Local -> Cloud 1-tap migration */}
          {activeWorkspaceId && localTxCount > 0 && (
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
              <p className="font-bold text-sm text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                <UploadCloud className="w-4 h-4" aria-hidden="true" />
                {t.migrateLocalTitle} ({localTxCount})
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={handleMigrate}
                className="mt-2 w-full min-h-11 rounded-xl bg-emerald-600 text-white text-sm font-bold cursor-pointer"
              >
                {t.migrateLocalBtn}
              </button>
            </div>
          )}

          {/* Create or Join Company */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 space-y-3">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setWsAction('create')}
                className={`min-h-10 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                  wsAction === 'create' ? 'bg-white dark:bg-slate-950 text-blue-700 shadow-sm' : 'text-slate-500'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                {t.createCompanyTitle.split('(')[0]}
              </button>
              <button
                type="button"
                onClick={() => setWsAction('join')}
                className={`min-h-10 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                  wsAction === 'join' ? 'bg-white dark:bg-slate-950 text-blue-700 shadow-sm' : 'text-slate-500'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                {t.joinCompanyTitle}
              </button>
            </div>

            {wsAction === 'create' ? (
              <>
                <input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder={t.companyNamePlaceholder}
                  aria-label={t.companyNameLabel}
                  className={inputCls}
                />
                <div className="grid grid-cols-2 gap-2">
                  {(['IQD', 'USD'] as CurrencyCode[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCurrency(c)}
                      className={`min-h-10 rounded-xl text-xs font-bold border cursor-pointer ${
                        currency === c ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700' : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {c === 'IQD' ? 'دینار (IQD)' : '$ USD'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleCreateCompany}
                  className="w-full min-h-11 rounded-xl bg-blue-600 text-white font-bold text-sm cursor-pointer"
                >
                  {t.createCompanyBtn}
                </button>
              </>
            ) : (
              <>
                <input
                  dir="ltr"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="ABCD1234"
                  aria-label={t.inviteCodeLabel}
                  className={`${inputCls} text-center font-mono tracking-widest uppercase`}
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleJoinCompany}
                  className="w-full min-h-11 rounded-xl bg-blue-600 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <UserCheck className="w-4 h-4" aria-hidden="true" />
                  {t.joinRequestBtn}
                </button>
              </>
            )}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveWorkspaceId(undefined);
                onSwitchToLocal();
                onClose();
              }}
              className="flex-1 min-h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Cloud className="w-4 h-4" aria-hidden="true" />
              {t.switchLocalModeBtn}
            </button>
            {!hasEnvServer && (
              <button
                type="button"
                onClick={() => {
                  clearCloudConfig();
                  onAuthChanged();
                }}
                className="min-h-11 px-3 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer"
              >
                {t.cloudServerConfigBtn}
              </button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
};
