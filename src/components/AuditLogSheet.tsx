import React, { useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, ArrowRight, ArrowLeft, History } from 'lucide-react';
import type {
  AuditLogEntry,
  LanguageCode,
  PushPreferences,
  WorkspaceMember
} from '../types';
import { UI_STRINGS } from '../i18n/translations';
import { computeTransactionDiff } from '../lib/permissions';
import { getCloudConfig } from '../lib/cloudStore';
import {
  getActivePushSubscription,
  isIosSafariNotInstalled,
  isWebPushSupported,
  subscribeDevicePush,
  unsubscribeDevicePush,
  updatePushPreferences
} from '../lib/webPush';
import { Sheet } from './Sheet';

interface Props {
  lang: LanguageCode;
  workspaceId: string;
  userId: string;
  isCeo: boolean;
  logs: AuditLogEntry[];
  members: WorkspaceMember[];
  /** When set, shows only revisions for one specific transaction */
  filterEntityId?: string;
  onClose: () => void;
  onOpenPerson?: (personId: string) => void;
  onToast: (msg: string) => void;
}

export const AuditLogSheet: React.FC<Props> = ({
  lang,
  workspaceId,
  userId,
  isCeo,
  logs,
  members,
  filterEntityId,
  onClose,
  onOpenPerson,
  onToast
}) => {
  const t = UI_STRINGS[lang];
  const [actorFilter, setActorFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('ALL');

  // Push Notification state (for CEO / active members)
  const cfg = getCloudConfig();
  const vapidKey = cfg?.vapidPublicKey || '';
  const [pushSupported] = useState(() => isWebPushSupported());
  const [iosNeedsInstall] = useState(() => isIosSafariNotInstalled());
  const [pushActive, setPushActive] = useState(false);
  const [pushEndpoint, setPushEndpoint] = useState<string | undefined>();
  const [prefs, setPrefs] = useState<PushPreferences>({
    notifyJoinRequest: true,
    notifyAdd: true,
    notifyEdit: true,
    notifyDelete: true
  });
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (!filterEntityId && isCeo) {
      getActivePushSubscription(workspaceId).then((res) => {
        setPushActive(res.browserSubscribed);
        setPushEndpoint(res.endpoint);
        setPrefs(res.prefs);
      });
    }
  }, [workspaceId, filterEntityId, isCeo]);

  const handleEnablePush = async () => {
    if (!vapidKey) {
      onToast(lang === 'ckb' ? 'تکایە سەرەتا VAPID Public Key لە ڕێکخستنی سێرڤەر دابنێ' : 'Add VAPID Public Key in Server settings first');
      return;
    }
    setPushBusy(true);
    try {
      const ep = await subscribeDevicePush(workspaceId, userId, vapidKey, prefs);
      setPushActive(true);
      setPushEndpoint(ep);
      onToast(t.pushEnabledBadge);
    } catch (err) {
      onToast(String((err as Error).message));
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushBusy(true);
    try {
      await unsubscribeDevicePush(workspaceId, pushEndpoint);
      setPushActive(false);
    } finally {
      setPushBusy(false);
    }
  };

  const handleTogglePref = async (k: keyof PushPreferences) => {
    const next = { ...prefs, [k]: !prefs[k] };
    setPrefs(next);
    if (pushActive && pushEndpoint) {
      await updatePushPreferences(workspaceId, pushEndpoint, next);
    }
  };

  const filtered = useMemo(() => {
    return logs.filter((l) => {
      if (filterEntityId && l.entityId !== filterEntityId) return false;
      if (actorFilter !== 'ALL' && l.actorUserId !== actorFilter) return false;
      if (actionFilter !== 'ALL' && !l.action.includes(actionFilter)) return false;
      return true;
    });
  }, [logs, filterEntityId, actorFilter, actionFilter]);

  const DiffArrow = lang === 'ckb' ? ArrowLeft : ArrowRight;

  return (
    <Sheet
      title={filterEntityId ? t.editHistoryTitle : t.auditLogTitle}
      onClose={onClose}
      closeLabel={t.cancelBtn}
    >
      {/* iPhone / Web Push Controls (CEO) */}
      {!filterEntityId && isCeo && (
        <section className="rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 p-3.5 mb-4">
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold text-sm flex items-center gap-2">
              <Bell className="w-4 h-4 text-blue-600" aria-hidden="true" />
              {t.pushSectionTitle}
            </p>
            {pushActive && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                {t.pushEnabledBadge}
              </span>
            )}
          </div>

          {iosNeedsInstall ? (
            <p className="text-xs text-amber-800 dark:text-amber-300 mt-2">{t.pushNeedHomeScreen}</p>
          ) : !pushSupported ? (
            <p className="text-xs text-slate-500 mt-2">Web Push is unavailable in this browser.</p>
          ) : !pushActive ? (
            <button
              type="button"
              disabled={pushBusy}
              onClick={handleEnablePush}
              className="mt-2.5 w-full min-h-11 rounded-xl bg-blue-600 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Bell className="w-4 h-4" aria-hidden="true" />
              {t.pushEnableBtn}
            </button>
          ) : (
            <div className="mt-2.5 space-y-1.5">
              {(
                [
                  ['notifyJoinRequest', t.pushEventJoin],
                  ['notifyAdd', t.pushEventAdd],
                  ['notifyEdit', t.pushEventEdit],
                  ['notifyDelete', t.pushEventDelete]
                ] as [keyof PushPreferences, string][]
              ).map(([k, lbl]) => (
                <label key={k} className="flex items-center justify-between min-h-9 text-xs font-semibold cursor-pointer">
                  <span>{lbl}</span>
                  <input
                    type="checkbox"
                    checked={prefs[k]}
                    onChange={() => handleTogglePref(k)}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>
              ))}
              <button
                type="button"
                disabled={pushBusy}
                onClick={handleDisablePush}
                className="mt-1 w-full min-h-10 rounded-xl bg-white dark:bg-slate-900 text-rose-600 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                {t.pushDisableBtn}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Filters */}
      {!filterEntityId && (
        <div className="grid grid-cols-2 gap-2 mb-3">
          <select
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            aria-label={t.allActorsFilter}
            className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 px-2.5 text-base font-bold"
          >
            <option value="ALL">{t.allActorsFilter}</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.displayName}
              </option>
            ))}
          </select>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            aria-label="Filter action"
            className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 px-2.5 text-base font-bold"
          >
            <option value="ALL">{t.filterAll}</option>
            <option value="CREATE">{t.permAddTx}</option>
            <option value="UPDATE">{t.permEditTx}</option>
            <option value="DELETE">{t.permDeleteTx}</option>
            <option value="MEMBER">{t.teamPermissionsTitle}</option>
          </select>
        </div>
      )}

      {/* Timeline */}
      {filtered.length === 0 ? (
        <div className="text-center py-10 text-slate-400">
          <History className="w-8 h-8 mx-auto mb-2" aria-hidden="true" />
          <p className="text-sm">{t.noSearchMatch}</p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {filtered.map((l) => {
            const diffs = computeTransactionDiff(l.beforeData, l.afterData, lang);
            const badgeCls = l.action.includes('DELETE')
              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
              : l.action.includes('UPDATE')
              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300';

            return (
              <li key={l.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className={`font-bold px-2 py-0.5 rounded-full ${badgeCls}`}>{l.action}</span>
                  <bdi dir="ltr" className="text-slate-400 tabular-nums">
                    {new Date(l.createdAt).toLocaleString()}
                  </bdi>
                </div>
                <p className="text-sm font-bold text-slate-900 dark:text-white mt-1.5">
                  {l.actorName}
                  {l.personName ? ` · ${l.personName}` : ''}
                </p>
                {l.summaryText && (
                  <p className="text-xs text-slate-500 mt-0.5">{l.summaryText}</p>
                )}
                {diffs.length > 0 && (
                  <div className="mt-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 p-2 space-y-1 text-xs">
                    {diffs.map((d) => (
                      <div key={d.field} className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-500">{d.label}:</span>
                        <span className="line-through text-rose-600">{d.beforeText}</span>
                        <DiffArrow className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">{d.afterText}</span>
                      </div>
                    ))}
                  </div>
                )}
                {l.personId && onOpenPerson && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPerson(l.personId!);
                    }}
                    className="mt-2 text-xs font-bold text-blue-600 dark:text-blue-400 cursor-pointer"
                  >
                    {lang === 'ckb' ? 'کردنەوەی پەڕەی کەس ←' : 'Open Person Ledger →'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
};
