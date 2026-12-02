import { NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/admin/auth';
import { apiSuccess, apiError } from '@/lib/api-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RegisterTokenBody {
  fcm_token?: unknown;
  fcmToken?: unknown;
  device_model?: unknown;
  deviceModel?: unknown;
  platform?: unknown;
}

/**
 * POST /api/admin/push/register-token
 *
 * Registers an FCM push token from the KickoffPro Admin Android app
 * into the `admin_push_tokens` table. Dual-auth protected (Bearer or Cookie).
 */
export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return apiError(gate.status, gate.message);

  const body = (await req.json().catch(() => ({}))) as RegisterTokenBody;

  const rawToken = body.fcm_token || body.fcmToken;
  const fcmToken = typeof rawToken === 'string' ? rawToken.trim() : '';

  const rawModel = body.device_model || body.deviceModel;
  const deviceModel = typeof rawModel === 'string' ? rawModel.trim() : 'Android Device';

  const rawPlatform = body.platform;
  const platform = typeof rawPlatform === 'string' ? rawPlatform.trim() : 'ANDROID';

  if (!fcmToken) {
    return apiError(400, 'fcm_token is required');
  }

  const now = new Date().toISOString();

  const { error } = await gate.supabase
    .from('admin_push_tokens')
    .upsert(
      {
        user_id: gate.userId,
        fcm_token: fcmToken,
        device_model: deviceModel,
        platform: platform,
        updated_at: now,
      },
      { onConflict: 'fcm_token' },
    );

  if (error) {
    console.error('[REGISTER_FCM_TOKEN_ERROR]', error.message);
    return apiError(500, `Failed registering FCM token: ${error.message}`);
  }

  return apiSuccess({ registered: true });
}
