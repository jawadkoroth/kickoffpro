import { NextRequest } from 'next/server';
import { apiSuccess, apiError } from '@/lib/api-response';
import { gateAdmin } from '@/lib/admin/auth';
import { getPublicUrl } from '@/lib/media';
import { resolveCategoryLabel } from '@/lib/catalog/categories';
import { normalizeHexColor } from '@/lib/catalog/colorSwatches';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface HydratedProductMeta {
  name?: string | null;
  slug?: string | null;
  imageUrl?: string | null;
  category?: string | null;
  variety?: string | null;
  color_name?: string | null;
  color_hex?: string | null;
  color_secondary_hex?: string | null;
  weight_grams?: number | null;
  length_cm?: number | null;
  breadth_cm?: number | null;
  height_cm?: number | null;
}

interface OrderLine {
  id: string;
  product_id: string;
  product_name: string;
  size: string;
  quantity: number;
  unit_price_paise: number;
  subtotal_paise: number;
  image_url: string | null;
  product_meta?: HydratedProductMeta | null;
}

/**
 * GET /api/admin/orders/[id]
 *
 * Single order detail API endpoint for Mobile & Web Admin.
 * Guarded by `gateAdmin(req)` supporting dual-auth (Bearer JWT or Web Cookie).
 * Returns complete order details with hydrated product thumbnails, color swatches,
 * sizes, quantities, tracking/AWB, label PDF URL, linked shipment, and return/exchange details.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const gate = await gateAdmin(req);
    if (!gate.ok) {
      return apiError(gate.status, gate.message);
    }
    const supabase = gate.supabase;

    const { id } = await params;

    // 1. Fetch Order Record
    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (orderErr || !order) {
      return apiError(404, 'Order not found');
    }

    // 2. Fetch Order Items
    const { data: itemRows } = await supabase
      .from('order_items')
      .select('id, product_id, product_name, size, quantity, unit_price_paise, subtotal_paise, image_url')
      .eq('order_id', id)
      .order('created_at', { ascending: true });

    const rawLines = (itemRows ?? []) as OrderLine[];

    // Collect all referenced product_ids
    const returnProductIds = Array.isArray(order.return_items)
      ? (order.return_items as Array<{ product_id?: string }>).map((ri) => ri.product_id)
      : [];
    const pidList = Array.from(
      new Set(
        [
          ...rawLines.map((l) => l.product_id),
          order.product_id,
          ...returnProductIds,
        ].filter((pid): pid is string => Boolean(pid)),
      ),
    );

    const metaRecord: Record<string, HydratedProductMeta> = {};
    if (pidList.length > 0) {
      const { data: prodRows } = await supabase
        .from('products')
        .select(
          'id, name, slug, images, category, variety, color_name, color_hex, color_secondary_hex, weight_grams, length_cm, breadth_cm, height_cm',
        )
        .in('id', pidList);

      for (const p of (prodRows ?? []) as Array<{
        id: string;
        name?: string | null;
        slug?: string | null;
        images?: unknown;
        category?: string | null;
        variety?: string | null;
        color_name?: string | null;
        color_hex?: string | null;
        color_secondary_hex?: string | null;
        weight_grams?: number | null;
        length_cm?: number | null;
        breadth_cm?: number | null;
        height_cm?: number | null;
      }>) {
        const imgs = Array.isArray(p.images) ? (p.images as string[]) : [];
        const primaryImg = imgs[0] ? getPublicUrl(imgs[0]) : null;
        metaRecord[p.id] = {
          name: p.name ?? null,
          slug: p.slug ?? null,
          imageUrl: primaryImg,
          category: p.category ? resolveCategoryLabel(p.category) : null,
          variety: p.variety ?? null,
          color_name: p.color_name ?? null,
          color_hex: normalizeHexColor(p.color_hex),
          color_secondary_hex: normalizeHexColor(p.color_secondary_hex),
          weight_grams: p.weight_grams ?? null,
          length_cm: p.length_cm ?? null,
          breadth_cm: p.breadth_cm ?? null,
          height_cm: p.height_cm ?? null,
        };
      }
    }

    let hydratedLines: OrderLine[] = rawLines.map((line) => {
      const meta = metaRecord[line.product_id] ?? null;
      const rawImg = line.image_url ? getPublicUrl(line.image_url) : '';
      const resolvedImg = rawImg || meta?.imageUrl || null;
      return {
        ...line,
        image_url: resolvedImg,
        product_meta: meta,
      };
    });

    // Legacy fallback if order_items is empty
    if (hydratedLines.length === 0 && (order.product_id || order.product_name)) {
      const meta = order.product_id ? metaRecord[order.product_id] ?? null : null;
      const qty = Math.max(1, Number(order.quantity) || 1);
      const subtotal = Number(order.subtotal_paise ?? order.total_paise ?? 0);
      hydratedLines = [
        {
          id: `legacy-${id}`,
          product_id: order.product_id || '',
          product_name: order.product_name || meta?.name || 'Product',
          size: order.size || '—',
          quantity: qty,
          unit_price_paise: Math.round(subtotal / qty),
          subtotal_paise: subtotal,
          image_url: meta?.imageUrl ?? null,
          product_meta: meta,
        },
      ];
    }

    // 3. Fetch Linked Shipment
    const { data: shipment } = await supabase
      .from('shipments')
      .select('id, provider_name, tracking_id, status, label_url, label_url_original, created_at')
      .eq('order_id', id)
      .order('created_at', { ascending: false })
      .maybeSingle();

    // 4. Fetch Shipment History
    let shipmentHistory: unknown[] = [];
    if (shipment?.id) {
      const { data: hist } = await supabase
        .from('shipment_status_history')
        .select('id, previous_status, next_status, source, notes, created_at')
        .eq('shipment_id', shipment.id)
        .order('created_at', { ascending: true });
      shipmentHistory = hist ?? [];
    }

    // 5. Assemble Return Details if applicable
    let returnDetails: Record<string, unknown> | null = null;
    if (order.return_type || order.return_status || order.return_requested_at) {
      const returnItemsRaw = Array.isArray(order.return_items)
        ? (order.return_items as Array<{
            order_item_id?: string;
            product_id?: string;
            title?: string;
            current_size?: string;
            quantity?: number;
            unit_price_paise?: number;
            subtotal_paise?: number;
            requested_size?: string | null;
          }>)
        : [];

      const hydratedReturnItems = returnItemsRaw.map((ri) => {
        const meta = ri.product_id ? metaRecord[ri.product_id] ?? null : null;
        return {
          order_item_id: ri.order_item_id ?? '',
          product_id: ri.product_id ?? '',
          title: ri.title ?? meta?.name ?? 'Item',
          current_size: ri.current_size ?? '—',
          quantity: ri.quantity ?? 1,
          unit_price_paise: ri.unit_price_paise ?? 0,
          subtotal_paise: ri.subtotal_paise ?? 0,
          requested_size: ri.requested_size ?? null,
          product_meta: meta,
        };
      });

      returnDetails = {
        return_type: order.return_type ?? null,
        return_reason: order.return_reason ?? null,
        return_notes: order.return_notes ?? null,
        return_status: order.return_status ?? null,
        return_requested_at: order.return_requested_at ?? null,
        return_resolved_at: order.return_resolved_at ?? null,
        estimated_refund_paise: order.estimated_refund_paise ?? null,
        refund_status: order.refund_status ?? 'none',
        refund_reference: order.refund_reference ?? null,
        refunded_at: order.refunded_at ?? null,
        return_items: hydratedReturnItems,
      };
    }

    return apiSuccess({
      order,
      order_items: hydratedLines,
      shipment: shipment ?? null,
      shipment_history: shipmentHistory,
      return_details: returnDetails,
    });
  } catch (err) {
    console.error('[ADMIN_GET_ORDER_DETAIL_ERROR]', err);
    return apiError(500, 'Internal server error');
  }
}
