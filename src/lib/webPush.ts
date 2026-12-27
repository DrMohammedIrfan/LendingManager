import type { PushPreferences } from '../types';
import { getSupabaseClient } from './cloudStore';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIosSafariNotInstalled(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return isIOS && !isStandalone;
}

export async function getActivePushSubscription(workspaceId: string): Promise<{
  browserSubscribed: boolean;
  endpoint?: string;
  prefs: PushPreferences;
}> {
  const defaultPrefs: PushPreferences = {
    notifyJoinRequest: true,
    notifyAdd: true,
    notifyEdit: true,
    notifyDelete: true
  };
  if (!isWebPushSupported()) {
    return { browserSubscribed: false, prefs: defaultPrefs };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return { browserSubscribed: false, prefs: defaultPrefs };

    const client = getSupabaseClient();
    if (!client) return { browserSubscribed: true, endpoint: sub.endpoint, prefs: defaultPrefs };

    const { data } = await client
      .from('push_subscriptions')
      .select('notify_join_request, notify_add, notify_edit, notify_delete')
      .eq('workspace_id', workspaceId)
      .eq('endpoint', sub.endpoint)
      .maybeSingle();

    if (!data) return { browserSubscribed: false, endpoint: sub.endpoint, prefs: defaultPrefs };

    return {
      browserSubscribed: true,
      endpoint: sub.endpoint,
      prefs: {
        notifyJoinRequest: Boolean(data.notify_join_request),
        notifyAdd: Boolean(data.notify_add),
        notifyEdit: Boolean(data.notify_edit),
        notifyDelete: Boolean(data.notify_delete)
      }
    };
  } catch {
    return { browserSubscribed: false, prefs: defaultPrefs };
  }
}

export async function subscribeDevicePush(
  workspaceId: string,
  userId: string,
  vapidPublicKey: string,
  prefs: PushPreferences
): Promise<string> {
  if (!isWebPushSupported()) {
    throw new Error('Push notifications are not supported on this browser');
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Notification permission denied');
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const appServerKey = urlBase64ToUint8Array(vapidPublicKey);
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey.buffer as ArrayBuffer
    });
  }

  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh || '';
  const authSecret = json.keys?.auth || '';

  const client = getSupabaseClient();
  if (!client) throw new Error('Cloud server not connected');

  const { error } = await client.from('push_subscriptions').upsert(
    {
      workspace_id: workspaceId,
      user_id: userId,
      endpoint: sub.endpoint,
      p256dh,
      auth_secret: authSecret,
      notify_join_request: prefs.notifyJoinRequest,
      notify_add: prefs.notifyAdd,
      notify_edit: prefs.notifyEdit,
      notify_delete: prefs.notifyDelete
    },
    { onConflict: 'user_id,workspace_id,endpoint' }
  );

  if (error) throw new Error(error.message);
  return sub.endpoint;
}

export async function updatePushPreferences(
  workspaceId: string,
  endpoint: string,
  prefs: PushPreferences
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client
    .from('push_subscriptions')
    .update({
      notify_join_request: prefs.notifyJoinRequest,
      notify_add: prefs.notifyAdd,
      notify_edit: prefs.notifyEdit,
      notify_delete: prefs.notifyDelete
    })
    .eq('workspace_id', workspaceId)
    .eq('endpoint', endpoint);
  if (error) throw new Error(error.message);
}

export async function unsubscribeDevicePush(workspaceId: string, endpoint?: string): Promise<void> {
  const client = getSupabaseClient();
  if (client && endpoint) {
    await client
      .from('push_subscriptions')
      .delete()
      .eq('workspace_id', workspaceId)
      .eq('endpoint', endpoint);
  }
}
