import { NextRequest } from 'next/server';
import { apiSuccess, apiError } from '@/lib/api-response';
import { gateAdmin } from '@/lib/admin/auth';
import { dispatchOrderNotification } from '@/lib/notifications/orderNotifications';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/orders/[id]/notify-status
 *
 * Delegates to the shared DB-idempotent order notification dispatcher.
 * Reads authoritative `orders.order_status` + `tracking_id` + `tracking_url`
 * from DB so `"shipped"` never goes out without tracking info and
 * `"shipped"` / `"delivered"` emails are guaranteed single-send.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const gate = await gateAdmin(req);
    if (!gate.ok) return apiError(gate.status, gate.message);

    const { id } = await params;
    const result = await dispatchOrderNotification({
      orderId: id,
      source: 'notify_status_api',
    });

    if (!result.ok && result.skipped === 'order_not_found') {
      return apiError(404, 'Order not found');
    }

    return apiSuccess({
      notified: result.enqueued,
      skipped: result.skipped ?? null,
    });
  } catch (err) {
    console.error('[notify-status]', err);
    return apiError(500, 'Failed to enqueue notification');
  }
}
