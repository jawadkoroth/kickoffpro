import { NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/admin/auth';
import { apiSuccess, apiError } from '@/lib/api-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface PatchPreferencesBody {
  fcm_token?: string;
  fcmToken?: string;
  notify_orders?: boolean;
  notify_returns?: boolean;
  notify_rto?: boolean;
  notify_inventory?: boolean;
}

const DEFAULT_PREFERENCES = {
  notify_orders: true,
  notify_returns: true,
  notify_rto: true,
  notify_inventory: true,
};

/**
 * GET /api/admin/push/preferences
 *
 * Reads notification preferences for the authenticated admin's FCM token / device.
 * Guardrail 1: If fcm_token row is not found yet, returns default true values with 200 OK.
 */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return apiError(gate.status, gate.message);

  const { searchParams } = req.nextUrl;
  const rawToken = searchParams.get('fcm_token') || searchParams.get('fcmToken') || '';
  const fcmToken = rawToken.trim();

  let query = gate.supabase
    .from('admin_push_tokens')
    .select('notify_orders, notify_returns, notify_rto, notify_inventory')
    .order('updated_at', { ascending: false });

  if (fcmToken) {
    query = query.eq('fcm_token', fcmToken);
  } else {
    query = query.eq('user_id', gate.userId);
  }

  const { data: rows, error } = await query.limit(1);

  if (error) {
    console.error('[GET_PUSH_PREFERENCES_ERROR]', error.message);
    return apiSuccess({ preferences: DEFAULT_PREFERENCES });
  }

  const row = rows && rows.length > 0 ? rows[0] : null;
  if (!row) {
    // Guardrail 1: Return default true values with HTTP 200 when row not found
    return apiSuccess({ preferences: DEFAULT_PREFERENCES });
  }

  return apiSuccess({
    preferences: {
      notify_orders: row.notify_orders ?? true,
      notify_returns: row.notify_returns ?? true,
      notify_rto: row.notify_rto ?? true,
      notify_inventory: row.notify_inventory ?? true,
    },
  });
}

/**
 * PATCH /api/admin/push/preferences
 *
 * Updates notification preference toggles for an FCM token or admin user.
 */
export async function PATCH(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return apiError(gate.status, gate.message);

  const body = (await req.json().catch(() => ({}))) as PatchPreferencesBody;
  const rawToken = body.fcm_token || body.fcmToken || '';
  const fcmToken = typeof rawToken === 'string' ? rawToken.trim() : '';

  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (typeof body.notify_orders === 'boolean') updates.notify_orders = body.notify_orders;
  if (typeof body.notify_returns === 'boolean') updates.notify_returns = body.notify_returns;
  if (typeof body.notify_rto === 'boolean') updates.notify_rto = body.notify_rto;
  if (typeof body.notify_inventory === 'boolean') updates.notify_inventory = body.notify_inventory;

  let updateQuery = gate.supabase.from('admin_push_tokens').update(updates);

  if (fcmToken) {
    updateQuery = updateQuery.eq('fcm_token', fcmToken);
  } else {
    updateQuery = updateQuery.eq('user_id', gate.userId);
  }

  const { error } = await updateQuery;

  if (error) {
    console.error('[PATCH_PUSH_PREFERENCES_ERROR]', error.message);
    return apiError(500, `Failed updating push preferences: ${error.message}`);
  }

  // Fetch updated row
  let fetchQuery = gate.supabase
    .from('admin_push_tokens')
    .select('notify_orders, notify_returns, notify_rto, notify_inventory')
    .order('updated_at', { ascending: false });

  if (fcmToken) {
    fetchQuery = fetchQuery.eq('fcm_token', fcmToken);
  } else {
    fetchQuery = fetchQuery.eq('user_id', gate.userId);
  }

  const { data: updatedRows } = await fetchQuery.limit(1);
  const updatedRow = updatedRows && updatedRows.length > 0 ? updatedRows[0] : null;

  return apiSuccess({
    preferences: {
      notify_orders: updatedRow?.notify_orders ?? body.notify_orders ?? true,
      notify_returns: updatedRow?.notify_returns ?? body.notify_returns ?? true,
      notify_rto: updatedRow?.notify_rto ?? body.notify_rto ?? true,
      notify_inventory: updatedRow?.notify_inventory ?? body.notify_inventory ?? true,
    },
  });
}
