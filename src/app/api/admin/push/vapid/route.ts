import { NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/admin/auth';
import { apiSuccess, apiError } from '@/lib/api-response';
import { getPublicVapidKey, isPushConfigured } from '@/lib/push/webPush';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/push/vapid
 *
 * Returns the public VAPID key so AdminPushPrompt can call
 * `pushManager.subscribe({ applicationServerKey })`.
 */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return apiError(gate.status, gate.message);

  if (!isPushConfigured()) {
    return apiError(404, 'Web push is not configured on this server');
  }

  return apiSuccess({ publicKey: getPublicVapidKey() });
}
