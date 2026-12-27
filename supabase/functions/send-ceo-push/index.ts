// Supabase Edge Function: send-ceo-push
// Triggered by a Supabase Database Webhook on `public.audit_logs` INSERT.
// Sends VAPID Web Push notifications to CEO (and opted-in subscribers) on iPhone/Android/Desktop.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

interface AuditRecord {
  id: string;
  workspace_id: string;
  actor_user_id: string | null;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  person_id: string | null;
  person_name: string;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  summary_text: string;
}

Deno.serve(async (req) => {
  try {
    const payload = await req.json();
    const record: AuditRecord | undefined = payload?.record ?? payload;
    if (!record?.workspace_id || !record?.action) {
      return new Response(JSON.stringify({ skipped: 'invalid payload' }), { status: 200 });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@qarz.app';

    if (!vapidPublic || !vapidPrivate) {
      return new Response(JSON.stringify({ error: 'Missing VAPID keys' }), { status: 500 });
    }

    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
    const admin = createClient(supabaseUrl, serviceRoleKey);

    let prefCol: 'notify_join_request' | 'notify_add' | 'notify_edit' | 'notify_delete' | null = null;
    if (record.action === 'MEMBER_JOIN_REQUESTED') prefCol = 'notify_join_request';
    else if (record.action === 'CREATE_TX') prefCol = 'notify_add';
    else if (record.action === 'UPDATE_TX' || record.action === 'RESTORE_TX') prefCol = 'notify_edit';
    else if (record.action === 'DELETE_TX') prefCol = 'notify_delete';

    if (!prefCol) {
      return new Response(JSON.stringify({ skipped: record.action }), { status: 200 });
    }

    const { data: subs, error } = await admin
      .from('push_subscriptions')
      .select('*')
      .eq('workspace_id', record.workspace_id)
      .eq(prefCol, true);

    if (error || !subs?.length) {
      return new Response(JSON.stringify({ sent: 0 }), { status: 200 });
    }

    const message = formatNotification(record);
    let sent = 0;

    for (const sub of subs) {
      // Never notify the user who performed the action themselves
      if (record.actor_user_id && sub.user_id === record.actor_user_id) continue;

      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth_secret }
          },
          JSON.stringify(message)
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await admin.from('push_subscriptions').delete().eq('id', sub.id);
        }
      }
    }

    return new Response(JSON.stringify({ sent }), {
      headers: { 'Content-Type': 'application/json' },
      status: 200
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 });
  }
});

function formatNotification(r: AuditRecord) {
  const actor = r.actor_name || 'کارمەند';
  const person = r.person_name || '';
  const afterAmt = r.after_data?.amount ? Number(r.after_data.amount).toLocaleString('en-US') : '';
  const beforeAmt = r.before_data?.amount ? Number(r.before_data.amount).toLocaleString('en-US') : '';
  const cur = r.after_data?.currency === 'USD' ? '$' : 'دینار';

  switch (r.action) {
    case 'MEMBER_JOIN_REQUESTED':
      return {
        title: 'داواکاری کارمەندی نوێ',
        body: `${actor} داوای پەیوەندیکردن بە کۆمپانیاوە دەکات — پەسەندی بکە`,
        url: '/LendingManager/?open=team',
        tag: `join-${r.entity_id || r.id}`
      };
    case 'CREATE_TX':
      return {
        title: `مامەڵەی نوێ · ${actor}`,
        body: `${actor} بڕی ${afterAmt} ${cur} بۆ ${person} تۆمارکرد`,
        url: r.person_id ? `/LendingManager/?person=${r.person_id}` : '/LendingManager/',
        tag: `tx-${r.entity_id || r.id}`
      };
    case 'UPDATE_TX':
      return {
        title: `دەستکاری مامەڵە · ${actor}`,
        body:
          beforeAmt && afterAmt && beforeAmt !== afterAmt
            ? `${actor} بڕی ${person}-ی گۆڕی (${beforeAmt} → ${afterAmt} ${cur})`
            : `${actor} مامەڵەیەکی ${person}-ی دەستکاری کرد`,
        url: r.person_id ? `/LendingManager/?person=${r.person_id}` : '/LendingManager/',
        tag: `tx-${r.entity_id || r.id}`
      };
    case 'DELETE_TX':
      return {
        title: `سڕینەوەی مامەڵە · ${actor}`,
        body: `${actor} مامەڵەیەکی ${person}-ی سڕییەوە (${afterAmt} ${cur})`,
        url: r.person_id ? `/LendingManager/?person=${r.person_id}` : '/LendingManager/',
        tag: `tx-${r.entity_id || r.id}`
      };
    default:
      return {
        title: 'چالاکی نوێ لە قەرزەکانم',
        body: r.summary_text || `${actor} گۆڕانکاری ئەنجامدا`,
        url: '/LendingManager/',
        tag: `audit-${r.id}`
      };
  }
}
