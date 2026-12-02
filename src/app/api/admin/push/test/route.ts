import { NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/admin/auth';
import { apiSuccess, apiError } from '@/lib/api-response';
import { notifyAdmins } from '@/lib/push/webPush';
import { sendAdminOrderPush } from '@/lib/push/fcmAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/push/test
 *
 * Fires a one-shot push to every Web Push subscription AND Android FCM token
 * so an operator or mobile app can verify the push pipeline end-to-end.
 * Dual-auth protected (Bearer token or Cookie session).
 */
export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return apiError(gate.status, gate.message);

  const testPayload = {
    title: '🔊 KickoffPro Test Alert',
    body: '₹1,499.00 • PREPAID • Test Order #KOP-8492',
    orderId: 'ord_test_999',
    orderNumber: 'KOP-8492',
    totalAmountInr: '1,499.00',
    paymentType: 'PREPAID',
    customerName: 'Rahul Sharma',
    city: 'Mumbai',
    itemSummary: '2x Oversized Gold Tee (L)',
    url: '/admin/dashboard',
    tag: `push-test-${Date.now()}`,
  };

  // 1. Web push fan-out
  const webPushResult = await notifyAdmins(gate.supabase, testPayload);

  // 2. Android FCM push fan-out
  const fcmResult = await sendAdminOrderPush(gate.supabase, testPayload);

  return apiSuccess({
    webPush: webPushResult,
    fcmPush: fcmResult,
    message: 'Test notification triggered for Web Push and Android FCM.',
  });
}
