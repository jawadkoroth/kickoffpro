import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import {
  classifyReferrerSource,
  detectBotRequest,
  extractProductSlug,
  normalizeDeviceType,
  normalizeGeoCountry,
} from '@/lib/analytics/botFilter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, error: 'Invalid payload' }, { status: 400 });
    }

    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : null;
    if (!sessionId || sessionId.length < 5) {
      return NextResponse.json({ success: false, error: 'Valid sessionId required' }, { status: 400 });
    }

    const currentPath = typeof body.path === 'string' ? body.path.slice(0, 255) : '/';
    if (currentPath.startsWith('/admin') || currentPath.startsWith('/api')) {
      return NextResponse.json({ success: true, ignored: true });
    }

    const botCheck = detectBotRequest(req.headers);

    const referrer = typeof body.referrer === 'string' ? body.referrer.slice(0, 500) : null;
    const utmSource = typeof body.utmSource === 'string' ? body.utmSource.slice(0, 100) : null;
    const utmMedium = typeof body.utmMedium === 'string' ? body.utmMedium.slice(0, 100) : null;
    const utmCampaign = typeof body.utmCampaign === 'string' ? body.utmCampaign.slice(0, 120) : null;
    const hasFbclid = Boolean(body.hasFbclid);
    const pageTitle = typeof body.pageTitle === 'string' ? body.pageTitle.slice(0, 140) : null;
    const eventType =
      body.eventType === 'add_to_cart' ||
      body.eventType === 'checkout' ||
      body.eventType === 'ordered'
        ? body.eventType
        : 'page_view';

    const productCount =
      typeof body.productCount === 'number' && Number.isFinite(body.productCount)
        ? Math.max(0, Math.round(body.productCount))
        : 0;
    const cartTotalPaise =
      typeof body.cartTotalPaise === 'number' && Number.isFinite(body.cartTotalPaise)
        ? Math.max(0, Math.round(body.cartTotalPaise))
        : 0;

    const forwardedFor = req.headers.get('x-forwarded-for');
    const clientIp = forwardedFor
      ? forwardedFor.split(',')[0].trim()
      : req.headers.get('x-real-ip') || '127.0.0.1';

    const rawCountryHeader =
      req.headers.get('x-vercel-ip-country') || req.headers.get('cf-ipcountry');
    const country = normalizeGeoCountry(rawCountryHeader);
    const state = req.headers.get('x-vercel-ip-country-region') || 'Unknown';
    let city = req.headers.get('x-vercel-ip-city') || 'Unknown';
    try {
      if (city !== 'Unknown') city = decodeURIComponent(city);
    } catch {}

    const userAgent = req.headers.get('user-agent')?.slice(0, 300) || null;
    const deviceType = normalizeDeviceType(body.deviceType, userAgent);
    const referrerSource = classifyReferrerSource({
      referrer,
      utmSource,
      utmMedium,
      hasFbclid,
    });
    const productSlug = extractProductSlug(currentPath);

    // Optional user ID for non-bot human traffic only
    let userId: string | null = null;
    if (!botCheck.isBot) {
      try {
        const serverSupabase = await createServerSupabaseClient();
        const {
          data: { user },
        } = await serverSupabase.auth.getUser();
        if (user?.id) userId = user.id;
      } catch {
        // Non-fatal if anonymous
      }
    }

    const adminClient = createAdminClient();
    const { error: rpcError } = await adminClient.rpc('record_visitor_heartbeat', {
      p_session_id: sessionId,
      p_user_id: userId,
      p_ip_address: clientIp,
      p_country: country,
      p_state: state,
      p_city: city,
      p_current_path: currentPath,
      p_referrer: referrer,
      p_user_agent: userAgent,
      p_product_count: botCheck.isBot ? 0 : productCount,
      p_cart_total_paise: botCheck.isBot ? 0 : cartTotalPaise,
      p_is_bot: botCheck.isBot,
      p_bot_reason: botCheck.reason,
      p_referrer_source: referrerSource,
      p_utm_source: utmSource,
      p_utm_medium: utmMedium,
      p_utm_campaign: utmCampaign,
      p_device_type: deviceType,
      p_page_title: pageTitle,
      p_event_type: eventType,
      p_product_slug: productSlug,
    });

    if (rpcError) {
      console.error('[HEARTBEAT_DB_ERROR]', rpcError);
      return NextResponse.json({ success: false, error: rpcError.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      filtered_bot: botCheck.isBot,
      timestamp: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database write error';
    console.error('[HEARTBEAT_DB_ERROR]', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
