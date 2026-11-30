import { NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { apiSuccess, apiError } from '@/lib/api-response';
import { getPublicUrl } from '@/lib/media';
import { normalizeHexColor } from '@/lib/catalog/colorSwatches';
import { resolveCategoryLabel } from '@/lib/catalog/categories';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export type DashboardTimeframe = 'today' | '7d' | '30d' | 'all';

interface OrderDbRow {
  id: string;
  order_number: string;
  product_id: string | null;
  product_name?: string | null;
  size: string | null;
  quantity: number | null;
  subtotal_paise: number | null;
  total_paise: number;
  payment_method: string;
  payment_status: string;
  order_status: string;
  shipping_provider: string | null;
  tracking_id: string | null;
  shipment_status: string | null;
  return_type: string | null;
  return_reason: string | null;
  return_status: string | null;
  return_requested_at: string | null;
  rto_at: string | null;
  rto_reason: string | null;
  cod_paid_at: string | null;
  delivered_at?: string | null;
  customer: { name?: string; phone?: string; email?: string } | null;
  shipping_address: { line1?: string; city?: string; state?: string; pincode?: string } | null;
  created_at: string;
}

interface OrderItemDbRow {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string;
  size: string;
  quantity: number;
  subtotal_paise: number;
}

interface ProductDbRow {
  id: string;
  name: string;
  slug: string;
  images: string[] | null;
  category: string | null;
  variety: string | null;
  color_name: string | null;
  color_hex: string | null;
  color_secondary_hex: string | null;
  is_active: boolean;
  archived_at: string | null;
}

interface InventoryDbRow {
  product_id: string;
  size: string;
  stock: number;
  low_stock_alert: boolean | null;
}

interface ShipmentDbRow {
  order_id: string;
  provider_name: string | null;
  booked_courier_name: string | null;
  tracking_id: string | null;
  status: string;
  created_at: string;
}

interface ReturnRequestDbRow {
  id: string;
  order_id: string;
  order_item_id: string;
  type: string;
  status: string;
  reason: string;
  created_at: string;
}

function extractAdminFirstName(
  fullName: unknown,
  email: string | undefined,
): string {
  if (typeof fullName === 'string' && fullName.trim()) {
    const firstWord = fullName.trim().split(/\s+/)[0];
    if (firstWord) {
      return firstWord.charAt(0).toUpperCase() + firstWord.slice(1);
    }
  }
  if (email && email.includes('@')) {
    const localPart = email.split('@')[0] || '';
    const firstToken = localPart.split(/[._-]/)[0];
    if (firstToken) {
      return firstToken.charAt(0).toUpperCase() + firstToken.slice(1).toLowerCase();
    }
  }
  return 'Admin';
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

  let adminName = 'Admin';
  try {
    const serverSupabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await serverSupabase.auth.getUser();

    if (!isLocalDevAdmin) {
      if (!user) return { ok: false as const, status: 401, message: 'Unauthorized' };

      const adminCheck = createAdminClient();
      const { data: adminUser } = await adminCheck
        .from('admin_users')
        .select('id')
        .eq('id', user.id)
        .maybeSingle();
      if (!adminUser) return { ok: false as const, status: 403, message: 'Forbidden' };
    }

    if (user) {
      const metaName =
        (user.user_metadata?.full_name as string | undefined) ||
        (user.user_metadata?.name as string | undefined);
      adminName = extractAdminFirstName(metaName, user.email);
    }
  } catch {
    if (!isLocalDevAdmin) {
      return { ok: false as const, status: 401, message: 'Unauthorized' };
    }
  }

  return { ok: true as const, supabase: createAdminClient(), adminName };
}

function getIstDateStr(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function getIstHour(d: Date): number {
  const hrStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false,
  }).format(d);
  const parsed = parseInt(hrStr, 10);
  return Number.isNaN(parsed) ? 0 : parsed % 24;
}

function formatIstDayLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00+05:30`);
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  });
}

function formatIstMonthLabel(monthKey: string): string {
  const d = new Date(`${monthKey}-01T00:00:00+05:30`);
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    year: '2-digit',
  });
}

function formatHourLabel(hour: number): string {
  if (hour === 0) return '12 am';
  if (hour < 12) return `${hour} am`;
  if (hour === 12) return '12 pm';
  return `${hour - 12} pm`;
}

function isRealizedOrder(
  o: Pick<OrderDbRow, 'order_status' | 'payment_status' | 'payment_method'>,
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

function computeDeltaPct(current: number, previous: number): number | null {
  if (previous === 0) {
    return current > 0 ? 100 : 0;
  }
  return Math.round(((current - previous) / previous) * 100);
}

const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL'];

function sortInventoryRows(rows: InventoryDbRow[]): InventoryDbRow[] {
  return [...rows].sort((a, b) => {
    const ai = SIZE_ORDER.indexOf(a.size.toUpperCase());
    const bi = SIZE_ORDER.indexOf(b.size.toUpperCase());
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.size.localeCompare(b.size);
  });
}

export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return apiError(gate.status, gate.message);

  try {
    const supabase = gate.supabase;
    const { searchParams } = new URL(req.url);
    const rangeParam = (searchParams.get('range') || 'today') as DashboardTimeframe;
    const range: DashboardTimeframe = ['today', '7d', '30d', 'all'].includes(rangeParam)
      ? rangeParam
      : 'today';

    const now = new Date();
    const nowMs = now.getTime();
    const istTodayStr = getIstDateStr(now);
    const todayStartMs = new Date(`${istTodayStr}T00:00:00+05:30`).getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    let fromMs: number | null = null;
    let prevFromMs: number | null = null;
    let prevToMs: number | null = null;

    if (range === 'today') {
      fromMs = todayStartMs;
      const yesterdayStartMs = todayStartMs - dayMs;
      const elapsedMs = nowMs - todayStartMs;
      prevFromMs = yesterdayStartMs;
      prevToMs = yesterdayStartMs + elapsedMs;
    } else if (range === '7d') {
      fromMs = todayStartMs - 6 * dayMs;
      prevToMs = fromMs - 1;
      prevFromMs = fromMs - 7 * dayMs;
    } else if (range === '30d') {
      fromMs = todayStartMs - 29 * dayMs;
      prevToMs = fromMs - 1;
      prevFromMs = fromMs - 30 * dayMs;
    }

    const fiveMinAgoMs = nowMs - 5 * 60 * 1000;
    const sessionFetchMinMs =
      prevFromMs !== null ? prevFromMs : fromMs !== null ? fromMs : null;

    let sessionsQuery = supabase
      .from('visitor_sessions')
      .select('id, last_active_at')
      .eq('is_bot', false)
      .limit(10000);
    if (sessionFetchMinMs !== null) {
      sessionsQuery = sessionsQuery.gte(
        'last_active_at',
        new Date(sessionFetchMinMs).toISOString(),
      );
    }

    const [ordersRes, returnsRes, shipmentsRes, productsRes, inventoryRes, sessionsRes] =
      await Promise.all([
        supabase
          .from('orders')
          .select(
            'id, order_number, product_id, size, quantity, subtotal_paise, total_paise, payment_method, payment_status, order_status, shipping_provider, tracking_id, shipment_status, return_type, return_reason, return_status, return_requested_at, rto_at, rto_reason, cod_paid_at, delivered_at, customer, shipping_address, created_at',
          )
          .order('created_at', { ascending: false })
          .limit(5000),
        supabase
          .from('return_requests')
          .select('id, order_id, order_item_id, type, status, reason, created_at')
          .in('status', [
            'requested',
            'under_review',
            'approved',
            'pickup_scheduled',
            'picked_up',
            'in_transit',
            'received',
            'inspection',
          ])
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('shipments')
          .select('order_id, provider_name, booked_courier_name, tracking_id, status, created_at')
          .order('created_at', { ascending: false })
          .limit(2000),
        supabase
          .from('products')
          .select(
            'id, name, slug, images, category, variety, color_name, color_hex, color_secondary_hex, is_active, archived_at',
          )
          .order('created_at', { ascending: false })
          .limit(1000),
        supabase
          .from('inventory')
          .select('product_id, size, stock, low_stock_alert')
          .limit(5000),
        sessionsQuery,
      ]);

    if (ordersRes.error) {
      return apiError(500, `Failed loading orders: ${ordersRes.error.message}`);
    }
    if (productsRes.error) {
      return apiError(500, `Failed loading products: ${productsRes.error.message}`);
    }

    const allOrders = (ordersRes.data || []) as OrderDbRow[];
    const openReturnRequests = (returnsRes.data || []) as ReturnRequestDbRow[];
    const allShipments = (shipmentsRes.data || []) as ShipmentDbRow[];
    const allProducts = (productsRes.data || []) as ProductDbRow[];
    const allInventory = (inventoryRes.data || []) as InventoryDbRow[];
    const allSessions = (sessionsRes.data || []) as Array<{
      id: string;
      last_active_at: string;
    }>;

    // Lookup maps
    const productMap = new Map<string, ProductDbRow>();
    for (const p of allProducts) productMap.set(p.id, p);

    const shipmentByOrder = new Map<string, ShipmentDbRow>();
    for (const sh of allShipments) {
      if (!shipmentByOrder.has(sh.order_id)) {
        shipmentByOrder.set(sh.order_id, sh);
      }
    }

    const openReturnByOrder = new Map<string, ReturnRequestDbRow>();
    for (const rr of openReturnRequests) {
      if (!openReturnByOrder.has(rr.order_id)) {
        openReturnByOrder.set(rr.order_id, rr);
      }
    }

    const invByProduct = new Map<string, InventoryDbRow[]>();
    for (const inv of allInventory) {
      const list = invByProduct.get(inv.product_id) || [];
      list.push(inv);
      invByProduct.set(inv.product_id, list);
    }

    // 1. Operational Stock Queues (always live active non-archived products)
    const activeProducts = allProducts.filter((p) => p.archived_at === null && p.is_active);
    const outOfStockQueue: Array<{
      id: string;
      title: string;
      slug: string;
      thumbnail: string | null;
      category: string;
      variety: string | null;
      colorName: string | null;
      colorHex: string | null;
      colorSecondaryHex: string | null;
      totalStock: number;
      zeroSizes: string[];
      lowSizes: string[];
      inventory: Array<{ size: string; stock: number; lowStockAlert: boolean }>;
    }> = [];
    const lowStockQueue: typeof outOfStockQueue = [];

    for (const prod of activeProducts) {
      const rows = sortInventoryRows(invByProduct.get(prod.id) || []);
      const totalStock = rows.reduce((s, r) => s + (Number(r.stock) || 0), 0);
      const zeroSizes = rows.filter((r) => (Number(r.stock) || 0) === 0).map((r) => r.size);
      const lowSizes = rows
        .filter((r) => {
          const qty = Number(r.stock) || 0;
          return (qty >= 1 && qty <= 3) || (qty > 0 && Boolean(r.low_stock_alert));
        })
        .map((r) => r.size);

      const firstImg =
        Array.isArray(prod.images) && prod.images.length > 0 && prod.images[0]
          ? getPublicUrl(prod.images[0])
          : null;

      const entry = {
        id: prod.id,
        title: prod.name,
        slug: prod.slug,
        thumbnail: firstImg,
        category: resolveCategoryLabel(prod.category),
        variety: prod.variety || null,
        colorName: prod.color_name || null,
        colorHex: normalizeHexColor(prod.color_hex),
        colorSecondaryHex: normalizeHexColor(prod.color_secondary_hex),
        totalStock,
        zeroSizes,
        lowSizes,
        inventory: rows.map((r) => ({
          size: r.size,
          stock: Number(r.stock) || 0,
          lowStockAlert: Boolean(r.low_stock_alert),
        })),
      };

      if (totalStock === 0 || zeroSizes.length > 0) {
        outOfStockQueue.push(entry);
      } else if (lowSizes.length > 0) {
        lowStockQueue.push(entry);
      }
    }

    // 2. Operational Order Queues (always live / active across all time)
    const pendingToShipRaw: OrderDbRow[] = [];
    const returnRequestsRaw: OrderDbRow[] = [];
    const rtoOrdersRaw: OrderDbRow[] = [];
    const inTransitRaw: OrderDbRow[] = [];

    const RTO_SHIPMENT_STATUSES = new Set([
      'rto_initiated',
      'rto_delivered',
      'rto_in_transit',
      'failed',
      'returned',
      'ndr',
      'exception',
    ]);
    const IN_TRANSIT_SHIPMENT_STATUSES = new Set([
      'shipment_created',
      'picked_up',
      'in_transit',
      'out_for_delivery',
    ]);

    for (const o of allOrders) {
      const sh = shipmentByOrder.get(o.id);
      const awb = (sh?.tracking_id || o.tracking_id || '').trim();
      const shipStatus = (o.shipment_status || sh?.status || '').toLowerCase();

      const hasOpenReturn =
        o.order_status === 'return_requested' ||
        (o.return_status &&
          ['requested', 'under_review', 'approved', 'pickup_scheduled', 'pending'].includes(
            o.return_status.toLowerCase(),
          )) ||
        openReturnByOrder.has(o.id);

      if (hasOpenReturn) {
        returnRequestsRaw.push(o);
      }

      const isRto =
        o.order_status === 'rto' ||
        RTO_SHIPMENT_STATUSES.has(shipStatus) ||
        (sh && ['failed', 'returned'].includes(sh.status.toLowerCase()));

      if (isRto) {
        rtoOrdersRaw.push(o);
      }

      const isReadyForDispatch =
        (o.order_status === 'confirmed' ||
          (o.order_status === 'pending' &&
            (o.payment_method === 'cod' || o.payment_status === 'paid'))) &&
        !awb &&
        !isRto;

      if (isReadyForDispatch) {
        pendingToShipRaw.push(o);
      }

      const isMoving =
        (o.order_status === 'shipped' || IN_TRANSIT_SHIPMENT_STATUSES.has(shipStatus)) &&
        o.order_status !== 'delivered' &&
        o.order_status !== 'cancelled' &&
        o.order_status !== 'returned' &&
        !isRto;

      if (isMoving) {
        inTransitRaw.push(o);
      }
    }

    // 3. Filter Period Orders & Sessions
    const periodOrders =
      fromMs === null
        ? allOrders
        : allOrders.filter((o) => new Date(o.created_at).getTime() >= fromMs!);
    const realizedPeriodOrders = periodOrders.filter(isRealizedOrder);

    const prevRealizedOrders =
      prevFromMs !== null && prevToMs !== null
        ? allOrders.filter((o) => {
            const ms = new Date(o.created_at).getTime();
            return ms >= prevFromMs! && ms <= prevToMs! && isRealizedOrder(o);
          })
        : [];

    const periodSessions =
      fromMs === null
        ? allSessions
        : allSessions.filter((s) => new Date(s.last_active_at).getTime() >= fromMs!);
    const prevSessions =
      prevFromMs !== null && prevToMs !== null
        ? allSessions.filter((s) => {
            const ms = new Date(s.last_active_at).getTime();
            return ms >= prevFromMs! && ms <= prevToMs!;
          })
        : [];
    const visitorsRightNow = allSessions.filter(
      (s) => new Date(s.last_active_at).getTime() >= fiveMinAgoMs,
    ).length;

    // 4. Period KPIs + D2C Payment Split
    const ordersCount = realizedPeriodOrders.length;
    const totalSalesPaise = realizedPeriodOrders.reduce(
      (s, o) => s + (Number(o.total_paise) || 0),
      0,
    );
    const aovPaise = ordersCount > 0 ? Math.round(totalSalesPaise / ordersCount) : 0;
    const humanSessions = periodSessions.length;
    const conversionRate =
      humanSessions > 0 ? Number(((ordersCount / humanSessions) * 100).toFixed(2)) : 0;

    const prepaidList = realizedPeriodOrders.filter((o) => o.payment_method !== 'cod');
    const codList = realizedPeriodOrders.filter((o) => o.payment_method === 'cod');
    const prepaidOrders = prepaidList.length;
    const prepaidSalesPaise = prepaidList.reduce((s, o) => s + (Number(o.total_paise) || 0), 0);
    const codOrders = codList.length;
    const codSalesPaise = codList.reduce((s, o) => s + (Number(o.total_paise) || 0), 0);
    const prepaidSharePct =
      ordersCount > 0 ? Math.round((prepaidOrders / ordersCount) * 100) : 0;

    // Pending COD revenue in flight (active uncancelled/non-rto COD orders not yet delivered/settled)
    const pendingCodPaise = allOrders
      .filter(
        (o) =>
          o.payment_method === 'cod' &&
          !o.cod_paid_at &&
          o.payment_status !== 'paid' &&
          !['delivered', 'cancelled', 'returned', 'rto'].includes(o.order_status),
      )
      .reduce((s, o) => s + (Number(o.total_paise) || 0), 0);

    const prevSalesPaise = prevRealizedOrders.reduce(
      (s, o) => s + (Number(o.total_paise) || 0),
      0,
    );

    const salesDeltaPct =
      range === 'all' ? null : computeDeltaPct(totalSalesPaise, prevSalesPaise);
    const ordersDeltaPct =
      range === 'all' ? null : computeDeltaPct(ordersCount, prevRealizedOrders.length);
    const sessionsDeltaPct =
      range === 'all' ? null : computeDeltaPct(humanSessions, prevSessions.length);

    // 5. Fulfillment Mix (across selected timeframe's active+cancelled non-abandoned orders)
    const funnelOrders = periodOrders.filter(
      (o) => !(o.payment_method === 'online' && o.payment_status === 'pending'),
    );
    let mixPending = 0;
    let mixTransit = 0;
    let mixDelivered = 0;
    let mixRtoCancelled = 0;
    for (const o of funnelOrders) {
      if (o.order_status === 'cancelled' || o.order_status === 'rto' || o.order_status === 'returned') {
        mixRtoCancelled += 1;
      } else if (o.order_status === 'delivered') {
        mixDelivered += 1;
      } else if (o.order_status === 'shipped') {
        mixTransit += 1;
      } else {
        mixPending += 1;
      }
    }

    // 6. Batch-fetch order_items for Hydration + Top Selling Products
    const relevantOrderIds = Array.from(
      new Set([
        ...realizedPeriodOrders.map((o) => o.id),
        ...pendingToShipRaw.map((o) => o.id),
        ...returnRequestsRaw.map((o) => o.id),
        ...rtoOrdersRaw.map((o) => o.id),
        ...inTransitRaw.map((o) => o.id),
        ...allOrders.slice(0, 10).map((o) => o.id),
      ]),
    );

    const itemsByOrder = new Map<string, OrderItemDbRow[]>();
    if (relevantOrderIds.length > 0) {
      for (let i = 0; i < relevantOrderIds.length; i += 400) {
        const chunk = relevantOrderIds.slice(i, i + 400);
        const { data: oiData } = await supabase
          .from('order_items')
          .select('id, order_id, product_id, product_name, size, quantity, subtotal_paise')
          .in('order_id', chunk);
        for (const row of (oiData || []) as OrderItemDbRow[]) {
          const list = itemsByOrder.get(row.order_id) || [];
          list.push(row);
          itemsByOrder.set(row.order_id, list);
        }
      }
    }

    function hydrateOrder(o: OrderDbRow) {
      const items = itemsByOrder.get(o.id) || [];
      const firstItem = items[0];
      const primaryProductId = firstItem?.product_id || o.product_id || null;
      const prod = primaryProductId ? productMap.get(primaryProductId) : undefined;
      const sh = shipmentByOrder.get(o.id);
      const rr = openReturnByOrder.get(o.id);

      const firstImg =
        prod && Array.isArray(prod.images) && prod.images.length > 0 && prod.images[0]
          ? getPublicUrl(prod.images[0])
          : null;

      const totalQty =
        items.length > 0
          ? items.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0)
          : Math.max(1, Number(o.quantity) || 1);

      return {
        id: o.id,
        orderNumber: o.order_number,
        customerName: o.customer?.name || 'Guest',
        city: o.shipping_address?.city || '',
        state: o.shipping_address?.state || '',
        paymentMethod: o.payment_method === 'cod' ? ('COD' as const) : ('PREPAID' as const),
        paymentStatus: o.payment_status,
        totalPaise: Number(o.total_paise) || 0,
        status: o.order_status,
        shipmentStatus: o.shipment_status || sh?.status || null,
        createdAt: o.created_at,
        itemCount: totalQty,
        courierName:
          sh?.booked_courier_name || sh?.provider_name || o.shipping_provider || null,
        awb: sh?.tracking_id || o.tracking_id || null,
        returnReason: o.return_reason || rr?.reason || o.return_type || rr?.type || null,
        rtoReason: o.rto_reason || null,
        primaryProduct: {
          productId: primaryProductId,
          title: prod?.name || firstItem?.product_name || o.product_name || 'Apparel Item',
          slug: prod?.slug || null,
          thumbnail: firstImg,
          colorName: prod?.color_name || null,
          colorHex: normalizeHexColor(prod?.color_hex ?? null),
          colorSecondaryHex: normalizeHexColor(prod?.color_secondary_hex ?? null),
          size: firstItem?.size || o.size || null,
          quantity: firstItem?.quantity || o.quantity || 1,
        },
      };
    }

    // 7. Sales Trend Series (IST Hourly for 'today', Daily for 7d/30d, Monthly/Daily for 'all')
    let trend: Array<{ key: string; label: string; revenuePaise: number; orders: number }> = [];
    if (range === 'today') {
      const currentHour = getIstHour(now);
      const buckets = new Map<number, { revenuePaise: number; orders: number }>();
      for (let h = 0; h <= currentHour; h++) {
        buckets.set(h, { revenuePaise: 0, orders: 0 });
      }
      for (const o of realizedPeriodOrders) {
        const h = getIstHour(new Date(o.created_at));
        const slot = buckets.get(h) || { revenuePaise: 0, orders: 0 };
        slot.orders += 1;
        slot.revenuePaise += Number(o.total_paise) || 0;
        buckets.set(h, slot);
      }
      trend = Array.from(buckets.entries())
        .sort(([a], [b]) => a - b)
        .map(([h, v]) => ({
          key: `h-${h}`,
          label: formatHourLabel(h),
          revenuePaise: v.revenuePaise,
          orders: v.orders,
        }));
    } else if (range === '7d' || range === '30d') {
      const days = range === '7d' ? 7 : 30;
      const buckets = new Map<string, { revenuePaise: number; orders: number }>();
      for (let i = days - 1; i >= 0; i--) {
        const dStr = getIstDateStr(new Date(todayStartMs - i * dayMs));
        buckets.set(dStr, { revenuePaise: 0, orders: 0 });
      }
      for (const o of realizedPeriodOrders) {
        const dStr = getIstDateStr(new Date(o.created_at));
        const slot = buckets.get(dStr);
        if (slot) {
          slot.orders += 1;
          slot.revenuePaise += Number(o.total_paise) || 0;
        }
      }
      trend = Array.from(buckets.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([dStr, v]) => ({
          key: dStr,
          label: formatIstDayLabel(dStr),
          revenuePaise: v.revenuePaise,
          orders: v.orders,
        }));
    } else {
      // 'all': group by IST month if span > 45 days, else by day
      const earliestMs =
        realizedPeriodOrders.length > 0
          ? new Date(realizedPeriodOrders[realizedPeriodOrders.length - 1].created_at).getTime()
          : todayStartMs - 14 * dayMs;
      const spanDays = Math.ceil((nowMs - earliestMs) / dayMs);
      if (spanDays > 45) {
        const buckets = new Map<string, { revenuePaise: number; orders: number }>();
        for (const o of realizedPeriodOrders) {
          const monthKey = getIstDateStr(new Date(o.created_at)).slice(0, 7);
          const slot = buckets.get(monthKey) || { revenuePaise: 0, orders: 0 };
          slot.orders += 1;
          slot.revenuePaise += Number(o.total_paise) || 0;
          buckets.set(monthKey, slot);
        }
        trend = Array.from(buckets.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([monthKey, v]) => ({
            key: monthKey,
            label: formatIstMonthLabel(monthKey),
            revenuePaise: v.revenuePaise,
            orders: v.orders,
          }));
      } else {
        const days = Math.max(7, Math.min(45, spanDays + 1));
        const buckets = new Map<string, { revenuePaise: number; orders: number }>();
        for (let i = days - 1; i >= 0; i--) {
          const dStr = getIstDateStr(new Date(todayStartMs - i * dayMs));
          buckets.set(dStr, { revenuePaise: 0, orders: 0 });
        }
        for (const o of realizedPeriodOrders) {
          const dStr = getIstDateStr(new Date(o.created_at));
          const slot = buckets.get(dStr) || { revenuePaise: 0, orders: 0 };
          slot.orders += 1;
          slot.revenuePaise += Number(o.total_paise) || 0;
          buckets.set(dStr, slot);
        }
        trend = Array.from(buckets.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([dStr, v]) => ({
            key: dStr,
            label: formatIstDayLabel(dStr),
            revenuePaise: v.revenuePaise,
            orders: v.orders,
          }));
      }
    }

    // 8. Top Selling Products (Top 5 for selected timeframe)
    const prodAgg = new Map<string, { units: number; revenuePaise: number; fallbackName: string }>();
    for (const o of realizedPeriodOrders) {
      const items = itemsByOrder.get(o.id) || [];
      if (items.length > 0) {
        for (const it of items) {
          if (!it.product_id) continue;
          const cur = prodAgg.get(it.product_id) || {
            units: 0,
            revenuePaise: 0,
            fallbackName: it.product_name || 'Product',
          };
          cur.units += Number(it.quantity) || 1;
          cur.revenuePaise += Number(it.subtotal_paise) || 0;
          prodAgg.set(it.product_id, cur);
        }
      } else if (o.product_id) {
        const cur = prodAgg.get(o.product_id) || {
          units: 0,
          revenuePaise: 0,
          fallbackName: o.product_name || 'Product',
        };
        cur.units += Math.max(1, Number(o.quantity) || 1);
        cur.revenuePaise += Number(o.total_paise) || 0;
        prodAgg.set(o.product_id, cur);
      }
    }

    const topProducts = Array.from(prodAgg.entries())
      .map(([productId, agg]) => {
        const prod = productMap.get(productId);
        const firstImg =
          prod && Array.isArray(prod.images) && prod.images.length > 0 && prod.images[0]
            ? getPublicUrl(prod.images[0])
            : null;
        return {
          id: productId,
          title: prod?.name || agg.fallbackName,
          slug: prod?.slug || null,
          thumbnail: firstImg,
          colorName: prod?.color_name || null,
          colorHex: normalizeHexColor(prod?.color_hex ?? null),
          colorSecondaryHex: normalizeHexColor(prod?.color_secondary_hex ?? null),
          unitsSold: agg.units,
          revenuePaise: agg.revenuePaise,
        };
      })
      .sort((a, b) => b.revenuePaise - a.revenuePaise || b.unitsSold - a.unitsSold)
      .slice(0, 5);

    // 9. Recent Orders (latest 8 valid orders — excluding abandoned unpaid Razorpay drafts if desired? Keep latest 8 placed/active orders cleanly!)
    const recentOrders = allOrders
      .filter((o) => !(o.payment_method === 'online' && o.payment_status === 'pending'))
      .slice(0, 8)
      .map(hydrateOrder);

    return apiSuccess({
      adminName: gate.adminName,
      range,
      kpis: {
        totalSalesPaise,
        ordersCount,
        aovPaise,
        humanSessions,
        conversionRate,
        visitorsRightNow,
        prepaidOrders,
        prepaidSalesPaise,
        codOrders,
        codSalesPaise,
        prepaidSharePct,
        pendingCodPaise,
        salesDeltaPct,
        ordersDeltaPct,
        sessionsDeltaPct,
      },
      queues: {
        pendingToShip: pendingToShipRaw.map(hydrateOrder),
        returnRequests: returnRequestsRaw.map(hydrateOrder),
        rtoOrders: rtoOrdersRaw.map(hydrateOrder),
        outOfStock: outOfStockQueue,
        lowStock: lowStockQueue,
        inTransit: inTransitRaw.map(hydrateOrder),
      },
      fulfillmentMix: {
        total: funnelOrders.length,
        pendingDispatch: mixPending,
        inTransit: mixTransit,
        delivered: mixDelivered,
        rtoOrCancelled: mixRtoCancelled,
      },
      trend,
      topProducts,
      recentOrders,
      timestamp: now.toISOString(),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to build dashboard summary';
    console.error('[ADMIN_DASHBOARD_SUMMARY_ERROR]', msg);
    return apiError(500, msg);
  }
}
