import { NextRequest } from 'next/server';
import { apiSuccess, apiError } from '@/lib/api-response';
import { gateAdmin } from '@/lib/admin/auth';
import { syncShipmentTracking } from '@/lib/shipping/syncShipmentTracking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/orders/[id]/sync-tracking
 *
 * Fetches live courier tracking scans from Shiprocket / Delhivery for an order,
 * updates scan history & courier milestone, and executes idempotent Delivered / RTO transitions.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const gate = await gateAdmin(req);
    if (!gate.ok) return apiError(gate.status, gate.message);

    const { id } = await params;
    const result = await syncShipmentTracking(id, 'admin_action');
    if (!result.ok) {
      return apiError(422, result.error || 'Failed to sync tracking');
    }

    return apiSuccess({ sync: result });
  } catch (err) {
    console.error('[ADMIN_SYNC_TRACKING_ERROR]', err);
    return apiError(500, 'Internal server error');
  }
}
