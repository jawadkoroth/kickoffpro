import type { SupabaseClient } from '@supabase/supabase-js';

export interface AdminOrderPushPayload {
  title: string;
  body: string;
  orderId?: string;
  orderNumber?: string;
  totalAmountInr?: string;
  paymentType?: string;
  customerName?: string;
  city?: string;
  itemSummary?: string;
}

export interface FcmPushResult {
  sent: number;
  failed: number;
  pruned: number;
}

export type PushCategory = 'orders' | 'returns' | 'rto' | 'inventory';

/**
 * Sends high-priority Android push notifications with order_chaching.mp3 sound
 * to all registered admin devices in `admin_push_tokens` respecting user notification toggles.
 */
export async function sendAdminOrderPush(
  supabase: SupabaseClient,
  payload: AdminOrderPushPayload,
  category: PushCategory = 'orders',
): Promise<FcmPushResult> {
  const fcmKey =
    process.env.FCM_SERVER_KEY ||
    process.env.FIREBASE_SERVER_KEY ||
    process.env.FIREBASE_MESSAGING_KEY;

  const { data: tokenRows, error } = await supabase
    .from('admin_push_tokens')
    .select('id, fcm_token, notify_orders, notify_returns, notify_rto, notify_inventory');

  if (error) {
    console.error('[FCM_FETCH_TOKENS_ERROR]', error.message);
    return { sent: 0, failed: 0, pruned: 0 };
  }

  if (!tokenRows || tokenRows.length === 0) {
    return { sent: 0, failed: 0, pruned: 0 };
  }

  // Filter tokens by notification preference category
  const eligibleRows = tokenRows.filter((row) => {
    switch (category) {
      case 'orders':
        return row.notify_orders ?? true;
      case 'returns':
        return row.notify_returns ?? true;
      case 'rto':
        return row.notify_rto ?? true;
      case 'inventory':
        return row.notify_inventory ?? true;
      default:
        return true;
    }
  });

  if (eligibleRows.length === 0) {
    return { sent: 0, failed: 0, pruned: 0 };
  }

  if (!fcmKey) {
    console.warn(
      '[FCM] FIREBASE_SERVER_KEY or FCM_SERVER_KEY is not configured in env vars. FCM push skipped.',
    );
    return { sent: 0, failed: 0, pruned: 0 };
  }

  const tokens = eligibleRows.map((r) => r.fcm_token as string);
  const deadTokenIds: string[] = [];
  let sentCount = 0;
  let failedCount = 0;

  // Send via FCM legacy HTTP API or FCM v1 endpoint
  const fcmPayload = {
    registration_ids: tokens,
    priority: 'high',
    notification: {
      title: payload.title,
      body: payload.body,
      sound: 'order_chaching.mp3',
      android_channel_id: 'order_alerts_v1',
    },
    data: {
      orderId: payload.orderId || '',
      orderNumber: payload.orderNumber || '',
      totalAmountInr: payload.totalAmountInr || '',
      paymentType: payload.paymentType || 'PREPAID',
      customerName: payload.customerName || 'Customer',
      city: payload.city || '',
      itemSummary: payload.itemSummary || '',
      click_action: 'FLUTTER_NOTIFICATION_CLICK',
    },
  };

  try {
    const res = await fetch('https://fcm.googleapis.com/fcm/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `key=${fcmKey}`,
      },
      body: JSON.stringify(fcmPayload),
    });

    if (res.ok) {
      const responseData = (await res.json().catch(() => ({}))) as {
        success?: number;
        failure?: number;
        results?: Array<{ error?: string }>;
      };

      sentCount = responseData.success || 0;
      failedCount = responseData.failure || 0;

      if (Array.isArray(responseData.results)) {
        responseData.results.forEach((item, index) => {
          if (
            item.error === 'NotRegistered' ||
            item.error === 'InvalidRegistration'
          ) {
            const deadId = eligibleRows[index]?.id;
            if (deadId) deadTokenIds.push(deadId);
          }
        });
      }
    } else {
      console.error('[FCM_HTTP_ERROR]', res.status, await res.text());
      failedCount = tokens.length;
    }
  } catch (err) {
    console.error('[FCM_SEND_EXCEPTION]', err);
    failedCount = tokens.length;
  }

  // Prune dead tokens
  if (deadTokenIds.length > 0) {
    await supabase.from('admin_push_tokens').delete().in('id', deadTokenIds);
  }

  // Touch last_updated for eligible tokens
  await supabase
    .from('admin_push_tokens')
    .update({ updated_at: new Date().toISOString() })
    .in(
      'id',
      eligibleRows.map((r) => r.id),
    );

  return { sent: sentCount, failed: failedCount, pruned: deadTokenIds.length };
}
