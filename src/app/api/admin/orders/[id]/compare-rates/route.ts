import { NextRequest } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { apiSuccess, apiError } from '@/lib/api-response';
import {
  applyPackageOverrides,
  calculateOrderPackageMetrics,
  type PackageLineItemInput,
} from '@/lib/shipping/packageMetrics';
import { listEnabledProviderConfigs } from '@/lib/shipping/providerResolver';
import { ShiprocketProvider } from '@/lib/shipping/shiprocket';
import { estimatePincodeDelivery } from '@/lib/shipping/pincodeEta';
import type { ProviderConfig } from '@/lib/shipping/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export interface UnifiedRateQuote {
  provider: 'shiprocket' | 'delhivery';
  courier_id: string;
  courier_name: string;
  mode: 'Surface' | 'Air';
  shipping_mode?: 'Surface' | 'Express';
  total_charge: number;
  freight_charge: number;
  cod_charge: number;
  etd: string;
  estimated_days: number | null;
  rating: number | null;
  is_estimate: boolean;
}

async function fetchShiprocketRates(opts: {
  config: ProviderConfig;
  destPin: string;
  weightKg: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  isCod: boolean;
  totalInr: number;
  supabase: ReturnType<typeof createAdminClient>;
}): Promise<UnifiedRateQuote[]> {
  const provider = new ShiprocketProvider(opts.config);
  const raw = await provider.checkServiceabilityWithPackage({
    pincode: opts.destPin,
    weightKg: opts.weightKg,
    cod: opts.isCod,
    lengthCm: opts.lengthCm,
    breadthCm: opts.breadthCm,
    heightCm: opts.heightCm,
    declaredValueInr: opts.totalInr,
  });

  const refreshed = provider.getRefreshedAuth();
  if (refreshed && opts.config.id) {
    await opts.supabase
      .from('shipping_providers')
      .update({
        token: refreshed.token,
        token_expires_at: refreshed.expires_at,
        last_auth_ok: true,
        last_auth_at: new Date().toISOString(),
      })
      .eq('id', opts.config.id);
  }

  const data = raw.data as Record<string, unknown> | undefined;
  const companies = data?.available_courier_companies;
  if (!Array.isArray(companies) || companies.length === 0) {
    return [];
  }

  return companies
    .map((c: Record<string, unknown>): UnifiedRateQuote | null => {
      const courierName = String(c.courier_name || '').trim();
      const courierId = String(c.courier_company_id ?? '').trim();
      if (!courierName || !courierId) return null;

      const freight = Number(c.freight_charge ?? c.rate ?? 0);
      const codCharge = opts.isCod ? Number(c.cod_charges ?? 0) : 0;
      const total = Number(c.rate ?? freight + codCharge);
      if (!Number.isFinite(total) || total <= 0) return null;

      const isExplicitAir =
        /\bair\b|\bexpress\b/i.test(courierName) && !/\bsurface\b/i.test(courierName);
      const isSurface = isExplicitAir
        ? false
        : c.is_surface === true ||
          String(c.mode ?? '') === '1' ||
          /\bsurface\b/i.test(courierName);
      const days = Number(c.estimated_delivery_days);
      const rating = Number(c.rating);

      return {
        provider: 'shiprocket',
        courier_id: courierId,
        courier_name: courierName,
        mode: isSurface ? 'Surface' : 'Air',
        freight_charge: Number(freight.toFixed(2)),
        cod_charge: Number(codCharge.toFixed(2)),
        total_charge: Number(total.toFixed(2)),
        etd: String(c.etd || (Number.isFinite(days) && days > 0 ? `${days} days` : '—')),
        estimated_days: Number.isFinite(days) && days > 0 ? days : null,
        rating: Number.isFinite(rating) && rating > 0 ? Number(rating.toFixed(1)) : null,
        is_estimate: false,
      };
    })
    .filter((q): q is UnifiedRateQuote => q !== null);
}

async function fetchDelhiveryRates(opts: {
  config: ProviderConfig;
  originPin: string;
  destPin: string;
  chargeableGrams: number;
  isCod: boolean;
  codAmountInr: number;
}): Promise<UnifiedRateQuote[]> {
  if (!opts.config.api_key) {
    throw new Error('Delhivery API key not configured');
  }
  const baseUrl = (opts.config.api_url || 'https://track.delhivery.com').replace(/\/+$/, '');
  const etaInfo = estimatePincodeDelivery(opts.destPin);

  const modes: Array<{ md: 'S' | 'E'; label: string; mode: 'Surface' | 'Air'; daysOffset: number }> = [
    { md: 'S', label: 'Delhivery Surface', mode: 'Surface', daysOffset: 0 },
    { md: 'E', label: 'Delhivery Air (Express)', mode: 'Air', daysOffset: -1 },
  ];

  const settled = await Promise.allSettled(
    modes.map(async (m): Promise<UnifiedRateQuote | null> => {
      const params = new URLSearchParams({
        md: m.md,
        cgm: String(Math.max(1, Math.round(opts.chargeableGrams))),
        o_pin: opts.originPin,
        d_pin: opts.destPin,
        ss: 'Delivered',
        pt: opts.isCod ? 'COD' : 'Pre-paid',
      });
      if (opts.isCod) {
        params.set('cod', String(Math.max(0, Math.round(opts.codAmountInr))));
      }

      const res = await fetch(`${baseUrl}/api/kinko/v1/invoice/charges/.json?${params.toString()}`, {
        headers: {
          Authorization: `Token ${opts.config.api_key}`,
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        throw new Error(`Delhivery charge API (${m.md}) HTTP ${res.status}`);
      }
      const raw = (await res.json()) as unknown;
      const entry = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | undefined;
      if (!entry) return null;

      const total = Number(entry.total_amount ?? entry.gross_amount ?? 0);
      const freight = Number(entry.charge_DL ?? total);
      const codCharge = opts.isCod ? Number(entry.charge_COD ?? 0) : 0;
      if (!Number.isFinite(total) || total <= 0) return null;

      const estDays =
        etaInfo && etaInfo.valid
          ? Math.max(1, etaInfo.maxDays + m.daysOffset)
          : m.mode === 'Air'
            ? 3
            : 5;

      return {
        provider: 'delhivery',
        courier_id: `delhivery_${m.md.toLowerCase()}`,
        courier_name: m.label,
        mode: m.mode,
        shipping_mode: m.md === 'E' ? 'Express' : 'Surface',
        freight_charge: Number((freight > 0 ? freight : total - codCharge).toFixed(2)),
        cod_charge: Number(codCharge.toFixed(2)),
        total_charge: Number(total.toFixed(2)),
        etd: `${estDays} days (Est.)`,
        estimated_days: estDays,
        rating: null,
        is_estimate: true,
      };
    }),
  );

  const quotes: UnifiedRateQuote[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value) {
      quotes.push(r.value);
    }
  }
  if (quotes.length === 0) {
    const firstErr = settled.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (firstErr) throw firstErr.reason;
  }
  return quotes;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const serverSupabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await serverSupabase.auth.getUser();
    if (!user) return apiError(401, 'Unauthorized');

    const supabase = createAdminClient();
    const { data: adminUser } = await supabase
      .from('admin_users')
      .select('id')
      .eq('id', user.id)
      .maybeSingle();
    if (!adminUser) return apiError(403, 'Forbidden');

    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as {
      weight_grams?: number;
      length_cm?: number;
      breadth_cm?: number;
      height_cm?: number;
    };

    const { data: order } = await supabase
      .from('orders')
      .select('id, order_number, product_id, quantity, total_paise, payment_method, shipping_address')
      .eq('id', id)
      .maybeSingle();

    if (!order) return apiError(404, 'Order not found');

    const destPin = String((order.shipping_address as { pincode?: string } | null)?.pincode || '')
      .replace(/\D/g, '')
      .slice(0, 6);
    if (!/^\d{6}$/.test(destPin)) {
      return apiError(400, 'Order delivery address is missing a valid 6-digit pincode');
    }

    // Aggregate item package metrics from order_items + products
    const lineInputs: PackageLineItemInput[] = [];
    const { data: itemRows } = await supabase
      .from('order_items')
      .select('product_id, quantity')
      .eq('order_id', id);

    const itemsList = (itemRows ?? []) as Array<{ product_id: string; quantity: number }>;
    if (itemsList.length > 0) {
      const productIds = Array.from(new Set(itemsList.map((it) => it.product_id).filter(Boolean)));
      const { data: prodRows } = productIds.length
        ? await supabase
            .from('products')
            .select('id, weight_grams, length_cm, breadth_cm, height_cm')
            .in('id', productIds)
        : { data: [] };
      const prodMap = new Map((prodRows ?? []).map((p: any) => [p.id, p]));
      for (const it of itemsList) {
        const p = prodMap.get(it.product_id) as Record<string, number | null> | undefined;
        lineInputs.push({
          quantity: it.quantity ?? 1,
          weight_grams: p?.weight_grams,
          length_cm: p?.length_cm,
          breadth_cm: p?.breadth_cm,
          height_cm: p?.height_cm,
        });
      }
    } else if (order.product_id) {
      const { data: singleProd } = await supabase
        .from('products')
        .select('weight_grams, length_cm, breadth_cm, height_cm')
        .eq('id', order.product_id)
        .maybeSingle();
      lineInputs.push({
        quantity: order.quantity ?? 1,
        weight_grams: singleProd?.weight_grams,
        length_cm: singleProd?.length_cm,
        breadth_cm: singleProd?.breadth_cm,
        height_cm: singleProd?.height_cm,
      });
    }

    const baseMetrics = calculateOrderPackageMetrics(lineInputs);
    const metrics = applyPackageOverrides(baseMetrics, {
      weight_grams: body.weight_grams,
      length_cm: body.length_cm,
      breadth_cm: body.breadth_cm,
      height_cm: body.height_cm,
    });

    const enabledConfigs = await listEnabledProviderConfigs();
    if (enabledConfigs.length === 0) {
      return apiSuccess({
        package: metrics,
        quotes: [],
        warnings: ['No shipping providers enabled — enable Shiprocket or Delhivery Direct in /admin/shipping.'],
      });
    }

    const { data: settingsRow } = await supabase
      .from('shipping_settings')
      .select('pickup_pincode')
      .limit(1)
      .maybeSingle();
    const fallbackOriginPin =
      (settingsRow?.pickup_pincode as string | null) || process.env.ORIGIN_PINCODE || '670592';

    const isCod = order.payment_method === 'cod';
    const totalInr = (order.total_paise ?? 0) / 100;

    const settled = await Promise.allSettled(
      enabledConfigs.map(async (cfg) => {
        if (cfg.name === 'shiprocket') {
          return fetchShiprocketRates({
            config: cfg,
            destPin,
            weightKg: metrics.chargeableWeightKg,
            lengthCm: metrics.lengthCm,
            breadthCm: metrics.breadthCm,
            heightCm: metrics.heightCm,
            isCod,
            totalInr,
            supabase,
          });
        }
        return fetchDelhiveryRates({
          config: cfg,
          originPin: (cfg.pickup_pincode || fallbackOriginPin).replace(/\D/g, '').slice(0, 6),
          destPin,
          chargeableGrams: metrics.chargeableWeightGrams,
          isCod,
          codAmountInr: totalInr,
        });
      }),
    );

    const quotes: UnifiedRateQuote[] = [];
    const warnings: string[] = [];

    settled.forEach((res, idx) => {
      const name = enabledConfigs[idx]?.name || 'provider';
      if (res.status === 'fulfilled') {
        quotes.push(...res.value);
      } else {
        const msg = res.reason instanceof Error ? res.reason.message : String(res.reason);
        warnings.push(`${name.toUpperCase()}: ${msg}`);
      }
    });

    quotes.sort((a, b) => {
      if (a.total_charge !== b.total_charge) return a.total_charge - b.total_charge;
      return (a.estimated_days ?? 99) - (b.estimated_days ?? 99);
    });

    return apiSuccess({
      package: metrics,
      quotes,
      warnings,
    });
  } catch (err) {
    console.error('[COMPARE_RATES_ERROR]', err);
    return apiError(500, 'Failed to compare shipping rates');
  }
}
