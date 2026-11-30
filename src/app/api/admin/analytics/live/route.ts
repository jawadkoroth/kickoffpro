import { NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { apiSuccess, apiError } from '@/lib/api-response';
import { extractProductSlug, normalizeGeoCountry } from '@/lib/analytics/botFilter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type TimeframeKey = '10m' | 'today' | '24h' | '7d';

interface VisitorSessionRow {
  id: string;
  current_path: string | null;
  page_title: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  referrer: string | null;
  referrer_source: string | null;
  utm_source: string | null;
  device_type: string | null;
  last_active_at: string;
  created_at: string;
  added_to_cart_at: string | null;
  reached_checkout_at: string | null;
}

interface VisitorEventRow {
  id: string;
  session_id: string;
  event_type: 'page_view' | 'add_to_cart' | 'checkout' | 'ordered';
  path: string;
  page_title: string | null;
  product_slug: string | null;
  country: string;
  state: string;
  city: string;
  device_type: string | null;
  referrer_source: string | null;
  created_at: string;
}

interface OrderRow {
  id: string;
  order_number: string;
  total_paise: number;
  order_status: string;
  payment_status: string;
  payment_method: string;
  created_at: string;
  shipping_address?: { city?: string; state?: string } | null;
}

async function gateAdmin(req: NextRequest) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return {
      ok: false as const,
      status: 500,
      message: 'Server misconfiguration: SUPABASE_SERVICE_ROLE_KEY is missing.',
    };
  }

  const host = req.headers.get('host') || '';
  const isLocalhost =
    host.startsWith('localhost:') ||
    host === 'localhost' ||
    host.startsWith('127.0.0.1:') ||
    host === '127.0.0.1';
  const isLocalDevAdmin = process.env.LOCAL_DEV_ADMIN === 'true' && isLocalhost;

  if (!isLocalDevAdmin) {
    const serverSupabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await serverSupabase.auth.getUser();

    if (!user) return { ok: false as const, status: 401, message: 'Unauthorized' };

    const supabaseAdmin = createAdminClient();
    const { data: adminUser } = await supabaseAdmin
      .from('admin_users')
      .select('id')
      .eq('id', user.id)
      .maybeSingle();

    if (!adminUser) return { ok: false as const, status: 403, message: 'Forbidden' };
  }

  return { ok: true as const, supabase: createAdminClient() };
}

function getIstDayStartIso(now: Date, daysAgo = 0): string {
  const target = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
  const istDateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
  return new Date(`${istDateStr}T00:00:00+05:30`).toISOString();
}

function getRangeStartIso(range: TimeframeKey, now: Date): string {
  if (range === '10m') {
    return new Date(now.getTime() - 10 * 60 * 1000).toISOString();
  }
  if (range === '24h') {
    return new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  }
  if (range === '7d') {
    return getIstDayStartIso(now, 6);
  }
  return getIstDayStartIso(now, 0);
}

function isRealizedOrder(
  o: Pick<OrderRow, 'order_status' | 'payment_status' | 'payment_method'>,
): boolean {
  if (
    o.order_status === 'cancelled' ||
    o.payment_status === 'failed' ||
    o.payment_status === 'refunded'
  ) {
    return false;
  }
  return (
    o.payment_status === 'paid' ||
    o.payment_status === 'confirmed' ||
    o.payment_status === 'cod_confirmed' ||
    o.payment_method === 'cod'
  );
}

function normalizeSourceLabel(row: Pick<VisitorSessionRow, 'referrer_source' | 'referrer' | 'utm_source'>): string {
  if (row.referrer_source && row.referrer_source !== 'Unknown') {
    return row.referrer_source;
  }
  const utm = (row.utm_source || '').toLowerCase();
  if (/facebook|fb|meta/.test(utm)) return 'Meta Ads';
  if (/instagram|ig/.test(utm)) return 'Instagram';
  if (/google/.test(utm)) return 'Google';
  if (/whatsapp|wa/.test(utm)) return 'WhatsApp';
  if (!row.referrer) return 'Direct';
  const ref = row.referrer.toLowerCase();
  if (ref.includes('instagram.com')) return 'Instagram';
  if (ref.includes('facebook.com') || ref.includes('fb.me')) return 'Meta Ads';
  if (ref.includes('google.')) return 'Google';
  if (ref.includes('whatsapp') || ref.includes('wa.me')) return 'WhatsApp';
  if (ref.includes('kickoffpro.in')) return 'Direct';
  return 'Other Referrers';
}

function formatLocationLabel(city: string | null, state: string | null, country: string | null): string {
  const parts: string[] = [];
  if (city && city !== 'Unknown') parts.push(city);
  if (state && state !== 'Unknown') parts.push(state);
  parts.push(normalizeGeoCountry(country));
  return parts.join(', ');
}

export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return apiError(gate.status, gate.message);

  try {
    const supabase = gate.supabase;
    const { searchParams } = new URL(req.url);
    const rangeParam = (searchParams.get('range') || '10m') as TimeframeKey;
    const range: TimeframeKey = ['10m', 'today', '24h', '7d'].includes(rangeParam)
      ? rangeParam
      : '10m';

    const now = new Date();
    const nowMs = now.getTime();
    const fiveMinAgoIso = new Date(nowMs - 5 * 60 * 1000).toISOString();
    const tenMinAgoIso = new Date(nowMs - 10 * 60 * 1000).toISOString();
    const fifteenMinAgoIso = new Date(nowMs - 15 * 60 * 1000).toISOString();
    const rangeStartIso = getRangeStartIso(range, now);
    const rangeStartMs = new Date(rangeStartIso).getTime();

    const [
      sessionsRes,
      eventsRes,
      ordersRes,
      activeCartsRes,
      botCountRes,
      productsRes,
    ] = await Promise.all([
      supabase
        .from('visitor_sessions')
        .select(
          'id, current_path, page_title, country, state, city, referrer, referrer_source, utm_source, device_type, last_active_at, created_at, added_to_cart_at, reached_checkout_at',
        )
        .eq('is_bot', false)
        .gte('last_active_at', rangeStartIso)
        .order('last_active_at', { ascending: false })
        .limit(5000),
      supabase
        .from('visitor_events')
        .select(
          'id, session_id, event_type, path, page_title, product_slug, country, state, city, device_type, referrer_source, created_at',
        )
        .eq('is_bot', false)
        .gte('created_at', rangeStartIso)
        .order('created_at', { ascending: false })
        .limit(5000),
      supabase
        .from('orders')
        .select(
          'id, order_number, total_paise, order_status, payment_status, payment_method, created_at, shipping_address',
        )
        .gte('created_at', rangeStartIso)
        .order('created_at', { ascending: false })
        .limit(2000),
      supabase
        .from('active_carts_tracker')
        .select('session_id, product_count, cart_total_paise, updated_at')
        .gt('product_count', 0)
        .gte('updated_at', fifteenMinAgoIso),
      supabase
        .from('visitor_sessions')
        .select('id', { count: 'exact', head: true })
        .eq('is_bot', true),
      supabase.from('products').select('slug, name').limit(500),
    ]);

    if (sessionsRes.error) {
      return apiError(500, `Failed to load visitor sessions: ${sessionsRes.error.message}`);
    }
    if (ordersRes.error) {
      return apiError(500, `Failed to load orders: ${ordersRes.error.message}`);
    }

    const sessions = (sessionsRes.data || []) as VisitorSessionRow[];
    const events = (eventsRes.data || []) as VisitorEventRow[];
    const realizedOrders = ((ordersRes.data || []) as OrderRow[]).filter(isRealizedOrder);

    const productNameBySlug = new Map<string, string>();
    for (const p of productsRes.data || []) {
      if (p.slug && p.name) {
        productNameBySlug.set(p.slug, p.name);
      }
    }

    const sessionIdSet = new Set(sessions.map((s) => s.id));
    const humanActiveCarts = (activeCartsRes.data || []).filter((c) =>
      sessionIdSet.has(c.session_id),
    );
    const activeCartsCount = humanActiveCarts.length;
    const activeCartsTotalPaise = humanActiveCarts.reduce(
      (sum, c) => sum + (Number(c.cart_total_paise) || 0),
      0,
    );

    // 1. Visitors right now (strictly 5 minutes)
    const live5mSessions = sessions.filter((s) => s.last_active_at >= fiveMinAgoIso);
    const live10mSessions = sessions.filter((s) => s.last_active_at >= tenMinAgoIso);
    const visitorsRightNow = live5mSessions.length;

    // 2. Timeframe KPI summary
    const totalSessions = sessions.length;
    const ordersCount = realizedOrders.length;
    const totalSalesPaise = realizedOrders.reduce(
      (sum, o) => sum + (Number(o.total_paise) || 0),
      0,
    );
    const aovPaise = ordersCount > 0 ? Math.round(totalSalesPaise / ordersCount) : 0;
    const conversionRatePct =
      totalSessions > 0 ? Number(((ordersCount / totalSessions) * 100).toFixed(2)) : 0;

    // 3. Device breakdown
    let mobileCount = 0;
    let desktopCount = 0;
    let tabletCount = 0;
    for (const s of sessions) {
      const dev = (s.device_type || 'desktop').toLowerCase();
      if (dev === 'mobile') mobileCount += 1;
      else if (dev === 'tablet') tabletCount += 1;
      else desktopCount += 1;
    }
    const mobilePct =
      totalSessions > 0 ? Math.round((mobileCount / totalSessions) * 100) : 0;

    const devicesBreakdown = [
      {
        device: 'Mobile',
        sessions: mobileCount,
        pct: totalSessions > 0 ? Math.round((mobileCount / totalSessions) * 100) : 0,
      },
      {
        device: 'Desktop',
        sessions: desktopCount,
        pct: totalSessions > 0 ? Math.round((desktopCount / totalSessions) * 100) : 0,
      },
      {
        device: 'Tablet',
        sessions: tabletCount,
        pct: totalSessions > 0 ? Math.round((tabletCount / totalSessions) * 100) : 0,
      },
    ];

    // 4. Timeframe & Live (10m) Funnels
    const cartSessionIdsRange = new Set<string>();
    const checkoutSessionIdsRange = new Set<string>();
    for (const s of sessions) {
      if (s.added_to_cart_at && new Date(s.added_to_cart_at).getTime() >= rangeStartMs) {
        cartSessionIdsRange.add(s.id);
      }
      if (
        (s.reached_checkout_at && new Date(s.reached_checkout_at).getTime() >= rangeStartMs) ||
        s.current_path?.startsWith('/checkout')
      ) {
        checkoutSessionIdsRange.add(s.id);
      }
    }
    for (const ev of events) {
      if (ev.event_type === 'add_to_cart') cartSessionIdsRange.add(ev.session_id);
      if (ev.event_type === 'checkout') checkoutSessionIdsRange.add(ev.session_id);
    }

    const funnelPurchased = ordersCount;
    const funnelReachedCheckout = Math.max(checkoutSessionIdsRange.size, funnelPurchased);
    const funnelAddedToCart = Math.max(
      cartSessionIdsRange.size,
      funnelReachedCheckout,
      activeCartsCount,
    );
    const funnelSessions = Math.max(totalSessions, funnelAddedToCart);

    // Live 10m funnel
    const tenMinMs = new Date(tenMinAgoIso).getTime();
    const live10mCartIds = new Set<string>();
    const live10mCheckoutIds = new Set<string>();
    for (const s of live10mSessions) {
      if (s.added_to_cart_at && new Date(s.added_to_cart_at).getTime() >= tenMinMs) {
        live10mCartIds.add(s.id);
      }
      if (
        (s.reached_checkout_at && new Date(s.reached_checkout_at).getTime() >= tenMinMs) ||
        s.current_path?.startsWith('/checkout')
      ) {
        live10mCheckoutIds.add(s.id);
      }
    }
    for (const ev of events) {
      if (ev.created_at < tenMinAgoIso) continue;
      if (ev.event_type === 'add_to_cart') live10mCartIds.add(ev.session_id);
      if (ev.event_type === 'checkout') live10mCheckoutIds.add(ev.session_id);
    }
    const live10mOrdersCount = realizedOrders.filter((o) => o.created_at >= tenMinAgoIso).length;
    const liveFunnelCheckout = Math.max(live10mCheckoutIds.size, live10mOrdersCount);
    const liveFunnelCart = Math.max(live10mCartIds.size, liveFunnelCheckout);
    const liveFunnelSessions = Math.max(live10mSessions.length, liveFunnelCart);

    // 5. Locations (distinct sessions in selected timeframe)
    const locationMap = new Map<
      string,
      { country: string; state: string; city: string; sessions: number }
    >();
    for (const s of sessions) {
      const country = normalizeGeoCountry(s.country);
      const state = s.state && s.state !== 'Unknown' ? s.state : 'General';
      const city = s.city && s.city !== 'Unknown' ? s.city : 'General';
      const key = `${country}|${state}|${city}`;
      const cur = locationMap.get(key);
      if (cur) cur.sessions += 1;
      else locationMap.set(key, { country, state, city, sessions: 1 });
    }
    const topLocations = Array.from(locationMap.values())
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 8);
    const maxLocCount = topLocations[0]?.sessions || 1;
    const locationsWithShare = topLocations.map((loc) => ({
      ...loc,
      barPct: Math.min(100, Math.round((loc.sessions / maxLocCount) * 100)),
    }));

    // 6. Traffic Sources & UTM Attribution
    const sourceOrder = ['Direct', 'Instagram', 'Meta Ads', 'Google', 'WhatsApp', 'Other Referrers'];
    const sourceCounts = new Map<string, number>();
    for (const s of sessions) {
      const label = normalizeSourceLabel(s);
      const mapped = label === 'Other' ? 'Other Referrers' : label;
      sourceCounts.set(mapped, (sourceCounts.get(mapped) || 0) + 1);
    }
    const trafficSources = Array.from(sourceCounts.entries())
      .map(([source, count]) => ({
        source,
        sessions: count,
        sharePct: totalSessions > 0 ? Math.round((count / totalSessions) * 100) : 0,
      }))
      .sort((a, b) => {
        if (b.sessions !== a.sessions) return b.sessions - a.sessions;
        return sourceOrder.indexOf(a.source) - sourceOrder.indexOf(b.source);
      });

    // 7. Pages Active Right Now (strictly last 5 minutes, empty when 0)
    const pageMap = new Map<string, number>();
    for (const s of live5mSessions) {
      const path = s.current_path || '/';
      pageMap.set(path, (pageMap.get(path) || 0) + 1);
    }
    const activePagesNow = Array.from(pageMap.entries())
      .map(([path, visitors]) => {
        const slug = extractProductSlug(path);
        const productName = slug ? productNameBySlug.get(slug) || null : null;
        return { path, productName, visitors };
      })
      .sort((a, b) => b.visitors - a.visitors)
      .slice(0, 8);

    // 8. Top Viewed Products (in selected timeframe)
    const productStatsMap = new Map<
      string,
      { slug: string; path: string; productName: string; views: number; addToCarts: number }
    >();
    const sessionCurrentProduct = new Map<string, string>();
    // Sort chronological ascending briefly to attribute add_to_cart on product pages accurately
    const eventsChron = [...events].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );
    for (const ev of eventsChron) {
      const slug = ev.product_slug || extractProductSlug(ev.path);
      if (slug) {
        sessionCurrentProduct.set(ev.session_id, slug);
        const existing = productStatsMap.get(slug) || {
          slug,
          path: `/product/${slug}`,
          productName: productNameBySlug.get(slug) || ev.page_title || slug,
          views: 0,
          addToCarts: 0,
        };
        if (ev.event_type === 'page_view') existing.views += 1;
        if (ev.event_type === 'add_to_cart') existing.addToCarts += 1;
        productStatsMap.set(slug, existing);
      } else if (ev.event_type === 'add_to_cart') {
        const lastSlug = sessionCurrentProduct.get(ev.session_id);
        if (lastSlug) {
          const existing = productStatsMap.get(lastSlug);
          if (existing) existing.addToCarts += 1;
        }
      }
    }
    const topProducts = Array.from(productStatsMap.values())
      .sort((a, b) => b.views - a.views || b.addToCarts - a.addToCarts)
      .slice(0, 8);

    // 9. Real-Time Visitor Activity Stream (latest 20 real human events + realized recent orders)
    const eventFeedItems = events.slice(0, 25).map((ev) => {
      const slug = ev.product_slug || extractProductSlug(ev.path);
      const productName = slug ? productNameBySlug.get(slug) || null : null;
      return {
        id: ev.id,
        action: ev.event_type,
        location: formatLocationLabel(ev.city, ev.state, ev.country),
        deviceType: ev.device_type || 'desktop',
        path: ev.path,
        productName,
        source: ev.referrer_source || 'Direct',
        timestamp: ev.created_at,
      };
    });

    const orderFeedItems = realizedOrders.slice(0, 8).map((o) => ({
      id: `ord_${o.id}`,
      action: 'ordered' as const,
      location: formatLocationLabel(
        o.shipping_address?.city || null,
        o.shipping_address?.state || null,
        'India',
      ),
      deviceType: 'mobile',
      path: `/order/${o.order_number}`,
      productName: `Order #${o.order_number}`,
      source: o.payment_method === 'cod' ? 'COD' : 'Prepaid',
      timestamp: o.created_at,
    }));

    const activityStream = [...eventFeedItems, ...orderFeedItems]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 20);

    return apiSuccess({
      range,
      kpis: {
        visitorsRightNow,
        sessions: totalSessions,
        mobilePct,
        orders: ordersCount,
        totalSalesPaise,
        aovPaise,
        conversionRatePct,
        activeCartsCount,
        activeCartsTotalPaise,
      },
      funnel: {
        timeframe: {
          sessions: funnelSessions,
          addedToCart: funnelAddedToCart,
          reachedCheckout: funnelReachedCheckout,
          purchased: funnelPurchased,
        },
        live10m: {
          sessions: liveFunnelSessions,
          addedToCart: liveFunnelCart,
          reachedCheckout: liveFunnelCheckout,
          purchased: live10mOrdersCount,
        },
      },
      locations: locationsWithShare,
      trafficSources,
      devices: devicesBreakdown,
      activePagesNow,
      topProducts,
      activityStream,
      botPingsBlocked: botCountRes.count ?? 0,
      timestamp: now.toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch live analytics';
    console.error('[ADMIN_LIVE_ANALYTICS_ERROR]', message);
    return apiError(500, message);
  }
}

export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return apiError(gate.status, gate.message);

  let body: { action?: string };
  try {
    body = await req.json();
  } catch {
    return apiError(400, 'Invalid JSON body');
  }

  if (body.action === 'purge_bots') {
    const supabase = gate.supabase;
    const { data: botSessions, error: findErr } = await supabase
      .from('visitor_sessions')
      .select('id')
      .eq('is_bot', true)
      .limit(5000);

    if (findErr) {
      return apiError(500, `Failed scanning bot records: ${findErr.message}`);
    }

    const ids = (botSessions || []).map((b) => b.id);
    if (ids.length === 0) {
      return apiSuccess({ message: 'No bot records found to purge.', purgedCount: 0 });
    }

    await supabase.from('visitor_events').delete().eq('is_bot', true);
    const { error: delErr } = await supabase
      .from('visitor_sessions')
      .delete()
      .in('id', ids);

    if (delErr) {
      return apiError(500, `Failed purging bot records: ${delErr.message}`);
    }

    return apiSuccess({
      message: `Purged ${ids.length} blocked bot session records.`,
      purgedCount: ids.length,
    });
  }

  return apiError(400, `Unknown analytics action: ${body.action || 'missing'}`);
}
