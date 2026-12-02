import { NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/admin/auth';
import { apiSuccess, apiError } from '@/lib/api-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface IncomingSub {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown };
}

export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return apiError(gate.status, gate.message);

  const body = (await req.json().catch(() => ({}))) as IncomingSub;
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
  const p256dh = typeof body.keys?.p256dh === 'string' ? body.keys.p256dh : '';
  const auth = typeof body.keys?.auth === 'string' ? body.keys.auth : '';

  if (!endpoint || !p256dh || !auth) {
    return apiError(400, 'endpoint, keys.p256dh and keys.auth are required');
  }
  if (!/^https:\/\//i.test(endpoint)) {
    return apiError(400, 'endpoint must be an https URL');
  }

  const userAgent = req.headers.get('user-agent')?.slice(0, 200) ?? null;
  const now = new Date().toISOString();

  const { error } = await gate.supabase
    .from('push_subscriptions')
    .upsert(
      {
        user_id: gate.userId,
        endpoint,
        p256dh,
        auth,
        user_agent: userAgent,
        last_used_at: now,
      },
      { onConflict: 'endpoint' },
    );

  if (error) {
    console.error('[PUSH_SUBSCRIBE_ERROR]', error);
    return apiError(500, 'Failed to save subscription');
  }

  return apiSuccess({ subscribed: true });
}

export async function DELETE(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return apiError(gate.status, gate.message);

  const body = (await req.json().catch(() => ({}))) as { endpoint?: string };
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
  if (!endpoint) return apiError(400, 'endpoint required');

  const { error } = await gate.supabase
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', endpoint)
    .eq('user_id', gate.userId);

  if (error) {
    console.error('[PUSH_UNSUBSCRIBE_ERROR]', error);
    return apiError(500, 'Failed to unsubscribe');
  }

  return apiSuccess({ unsubscribed: true });
}
