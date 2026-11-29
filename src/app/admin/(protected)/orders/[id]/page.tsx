'use client';

import { useEffect, useState, use } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/hooks/useToast';
import { ShipmentDetailPanel } from '@/components/ShipmentDetailPanel';
import { TrackingTimeline, type TrackingScanItem } from '@/components/orders/TrackingTimeline';
import { ShipmentTimeline } from '@/components/ShipmentTimeline';
import { ProviderResponsePanel } from '@/components/ProviderResponsePanel';
import AutomatedRateBookingPanel, { type BookShipmentPayload } from '@/components/admin/AutomatedRateBookingPanel';
import PackingThumbnail from '@/components/admin/PackingThumbnail';
import AdminNotes from '@/components/admin/AdminNotes';
import { getPublicUrl } from '@/lib/media';
import { resolveCategoryLabel } from '@/lib/catalog/categories';
import { getSwatchBackground, normalizeHexColor } from '@/lib/catalog/colorSwatches';
import {
  calculateOrderPackageMetrics,
  type OrderPackageMetrics,
  type PackageLineItemInput,
} from '@/lib/shipping/packageMetrics';
import type { CanonicalShipmentStatus } from '@/lib/shipping/state';
import type { ParsedProviderError } from '@/lib/shipping/types';
import {
  MANUAL_COURIER_PRESETS,
  formatCourierDisplayName,
  resolveTrackingUrl,
} from '@/lib/shipping/couriers';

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

interface Order {
  id: string;
  order_number: string;
  product_id?: string | null;
  product_name?: string | null;
  size?: string | null;
  quantity?: number;
  subtotal_paise: number;
  discount_paise: number;
  shipping_paise: number | null;
  cod_fee_paise: number | null;
  total_paise: number;
  coupon_code: string | null;
  payment_method: string;
  payment_status: string;
  order_status: string;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  customer: { name: string; phone: string; email?: string };
  shipping_address: { line1: string; line2?: string; city: string; state: string; pincode: string };
  tracking_id: string | null;
  tracking_url: string | null;
  label_url: string | null;
  shipping_provider: string | null;
  shipment_mode: 'automated' | 'manual' | null;
  shipment_status?: string | null;
  tracking_events?: TrackingScanItem[] | null;
  last_tracking_sync_at?: string | null;
  estimated_delivery_date?: string | null;
  package_weight_grams?: number | null;
  package_length_cm?: number | null;
  package_breadth_cm?: number | null;
  package_height_cm?: number | null;
  booked_courier_name?: string | null;
  booked_shipping_mode?: string | null;
  booked_rate_inr?: number | null;
  shipped_at: string | null;
  shipped_notified_at: string | null;
  delivered_at: string | null;
  delivered_notified_at: string | null;
  delivery_note: string | null;
  cancel_reason: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  return_type: 'refund' | 'exchange' | null;
  return_reason: string | null;
  return_notes: string | null;
  return_status: string | null;
  return_requested_at: string | null;
  return_resolved_at: string | null;
  return_items?: Array<{
    order_item_id: string;
    product_id: string;
    title: string;
    current_size: string;
    quantity: number;
    unit_price_paise: number;
    subtotal_paise: number;
    requested_size?: string | null;
  }> | null;
  estimated_refund_paise: number | null;
  refund_status: 'none' | 'pending' | 'completed';
  refund_reference: string | null;
  refunded_at: string | null;
  rto_at: string | null;
  rto_reason: string | null;
  rto_notified_at: string | null;
  cod_paid_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  shipment?: {
    id: string;
    tracking_id: string | null;
    provider_name: string | null;
    status: CanonicalShipmentStatus;
    label_url: string | null;
    created_at: string;
    last_provider_event_at: string | null;
    environment: string | null;
    failure_reason: string | null;
    /** KickoffPro: Parsed forensic error with actionable diagnostics */
    parsed_error: ParsedProviderError | null;
    retry_safe: boolean | null;
    latency_ms: number | null;
    last_error_at: string | null;
    operational_category: string | null;
    error_severity: string | null;
    raw_create_response: Record<string, unknown> | null;
  } | null;
  shipment_history?: Array<{
    id: string;
    previous_status: CanonicalShipmentStatus | null;
    next_status: CanonicalShipmentStatus;
    created_at: string;
    source: 'webhook' | 'api' | 'admin' | 'system';
    provider_payload: Record<string, unknown> | null;
  }>;
}

export default function AdminOrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [lines, setLines] = useState<OrderLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [noteText, setNoteText] = useState('');
  const { toast, showToast } = useToast();
  const [shipmentData, setShipmentData] = useState<{
    shipment: Order['shipment'];
    history: Order['shipment_history'];
  }>({ shipment: null, history: [] });

  // Dual fulfillment state (Option A: Automated courier vs Option B: Manual / India Post)
  const [fulfillMode, setFulfillMode] = useState<'automated' | 'manual'>('automated');
  const [productMetaById, setProductMetaById] = useState<Record<string, HydratedProductMeta>>({});
  const [defaultPackageMetrics, setDefaultPackageMetrics] = useState<OrderPackageMetrics>(() =>
    calculateOrderPackageMetrics([]),
  );
  const [manualCourier, setManualCourier] = useState('india_post');
  const [customCourierName, setCustomCourierName] = useState('');
  const [manualTrackingId, setManualTrackingId] = useState('');
  const [manualTrackingUrl, setManualTrackingUrl] = useState(
    'https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx',
  );
  const [manualUrlTouched, setManualUrlTouched] = useState(false);

  // Explicit delivery verification modal state
  const [showDeliverModal, setShowDeliverModal] = useState(false);
  const [deliveryVerified, setDeliveryVerified] = useState(false);
  const [forceOverrideAutomated, setForceOverrideAutomated] = useState(false);
  const [deliveryNote, setDeliveryNote] = useState('');

  // Return inspection + manual Razorpay refund + RTO state
  const [returnInspectionChecked, setReturnInspectionChecked] = useState(false);
  const [refundRefNote, setRefundRefNote] = useState('');
  const [refundConfirmedCheck, setRefundConfirmedCheck] = useState(false);
  const [showRtoModal, setShowRtoModal] = useState(false);
  const [rtoReason, setRtoReason] = useState('Customer unavailable / Address not found');
  const [rtoConfirmCheck, setRtoConfirmCheck] = useState(false);

  useEffect(() => {
    fetchOrder();
    fetchShipmentData();
  }, [id]);

  async function fetchOrder() {
    const supabase = createClient();
    const { data } = await supabase.from('orders').select('*').eq('id', id).single();
    if (data) {
      setOrder(data);
      setNoteText(data.notes || '');
      // Multi-line aware: load order_items rather than chasing
      // legacy orders.product_id. Every order has ≥1 row since
      // phase B1 backfill, so this is uniform across history.
      const { data: itemRows } = await supabase
        .from('order_items')
        .select('id, product_id, product_name, size, quantity, unit_price_paise, subtotal_paise, image_url')
        .eq('order_id', id)
        .order('created_at', { ascending: true });
      const rawLines = (itemRows ?? []) as OrderLine[];

      // Collect all referenced product_ids (order_items, legacy order.product_id, return_items)
      const returnProductIds = Array.isArray(data.return_items)
        ? (data.return_items as Array<{ product_id?: string }>).map((ri) => ri.product_id)
        : [];
      const pidList = Array.from(
        new Set(
          [
            ...rawLines.map((l) => l.product_id),
            data.product_id,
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
      setProductMetaById(metaRecord);

      let hydratedLines: OrderLine[] = rawLines.map((line) => {
        const meta = metaRecord[line.product_id] ?? null;
        const resolvedImg = (line.image_url ? getPublicUrl(line.image_url) : '') || meta?.imageUrl || null;
        return {
          ...line,
          image_url: resolvedImg,
          product_meta: meta,
        };
      });

      // Graceful legacy single-item fallback if order_items is empty
      if (hydratedLines.length === 0 && (data.product_id || data.product_name)) {
        const meta = data.product_id ? metaRecord[data.product_id] ?? null : null;
        const qty = Math.max(1, Number(data.quantity) || 1);
        const subtotal = Number(data.subtotal_paise ?? data.total_paise ?? 0);
        hydratedLines = [
          {
            id: `legacy-${id}`,
            product_id: data.product_id || '',
            product_name: data.product_name || meta?.name || 'Product',
            size: data.size || '—',
            quantity: qty,
            unit_price_paise: Math.round(subtotal / qty),
            subtotal_paise: subtotal,
            image_url: meta?.imageUrl ?? null,
            product_meta: meta,
          },
        ];
      }

      setLines(hydratedLines);

      // Compute aggregated package metrics (sum weights + tare, max L/B, stacked H)
      const pkgInputs: PackageLineItemInput[] = hydratedLines.map((line) => ({
        quantity: line.quantity ?? 1,
        weight_grams: line.product_meta?.weight_grams,
        length_cm: line.product_meta?.length_cm,
        breadth_cm: line.product_meta?.breadth_cm,
        height_cm: line.product_meta?.height_cm,
      }));
      setDefaultPackageMetrics(calculateOrderPackageMetrics(pkgInputs));
    }
    setLoading(false);
  }

  async function fetchShipmentData() {
    const supabase = createClient();
    // Fetch shipment from new shipments table with KickoffPro forensic fields
    const { data: shipment } = await supabase
      .from('shipments')
      .select(`
        id, tracking_id, provider_name, status, label_url, created_at,
        last_provider_event_at, environment, failure_reason,
        parsed_error, retry_safe, latency_ms, last_error_at,
        operational_category, error_severity, raw_create_response
      `)
      .eq('order_id', id)
      .order('created_at', { ascending: false })
      .maybeSingle();

    if (shipment) {
      const { data: history } = await supabase
        .from('shipment_status_history')
        .select('id, previous_status, next_status, created_at, source, provider_payload')
        .eq('shipment_id', shipment.id)
        .order('created_at', { ascending: true });
      setShipmentData({ shipment, history: history ?? [] });
    } else {
      // Fall back to legacy shipment data from orders table
      const { data: order } = await supabase
        .from('orders')
        .select('tracking_id, label_url, shipping_provider, order_status, updated_at, shipped_at, delivered_at')
        .eq('id', id)
        .single();

      if (order && order.tracking_id) {
        const legacyStatus: CanonicalShipmentStatus =
          order.order_status === 'delivered'
            ? 'delivered'
            : order.order_status === 'cancelled'
              ? 'cancelled'
              : order.order_status === 'shipped'
                ? 'in_transit'
                : 'pending';
        // Create a legacy / manual shipment object for display
        const legacyShipment = {
          id: `manual-${id}`,
          tracking_id: order.tracking_id,
          provider_name: order.shipping_provider,
          status: legacyStatus,
          label_url: order.label_url,
          created_at: order.shipped_at || order.updated_at,
          last_provider_event_at: order.delivered_at || order.shipped_at || order.updated_at,
          environment: null,
          failure_reason: null,
          parsed_error: null,
          retry_safe: null,
          latency_ms: null,
          last_error_at: null,
          operational_category: null,
          error_severity: null,
          raw_create_response: null,
        };
        setShipmentData({ shipment: legacyShipment, history: [] });
      } else {
        setShipmentData({ shipment: null, history: [] });
      }
    }
  }

  const formatPrice = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN');
  const formatDate = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  async function handleAction(action: string) {
    if (actionLoading || !order) return;
    setActionLoading(action);

    const supabase = createClient();

    try {
      if (action === 'cod-paid') {
        if (!window.confirm('Confirm that COD cash/remittance has been collected and mark payment as PAID?')) {
          setActionLoading('');
          return;
        }
        const nowIso = new Date().toISOString();
        await supabase
          .from('orders')
          .update({ payment_status: 'paid', cod_paid_at: nowIso, updated_at: nowIso })
          .eq('id', id)
          .eq('payment_method', 'cod')
          .eq('order_status', 'delivered');
      }

      // Track which actions transition order_status so we can fire
      // the lifecycle email afterwards. Notes / payment-verify are
      // not status transitions and skip the notify call.
      let statusChanged = false;

      if (action === 'confirm') {
        await supabase.from('orders').update({ order_status: 'confirmed' }).eq('id', id);
        statusChanged = true;
      }

      if (action === 'cancel') {
        if (!cancelReason.trim()) { setActionLoading(''); return; }
        
        // Fetch current status to ensure transition safety (not_cancelled -> cancelled)
        const { data: currentOrder } = await supabase
          .from('orders')
          .select('order_status, payment_status')
          .eq('id', id)
          .single();

        if (currentOrder && currentOrder.order_status !== 'cancelled') {
          const { data: updatedOrders } = await supabase
            .from('orders')
            .update({
              order_status: 'cancelled',
              cancel_reason: cancelReason,
              cancelled_by: 'admin',
              cancelled_at: new Date().toISOString(),
              refund_status: currentOrder.payment_status === 'paid' ? 'pending' : 'none',
            })
            .eq('id', id)
            .in('order_status', ['pending', 'confirmed'])
            .select('id');

          if (updatedOrders && updatedOrders.length > 0) {
            if (currentOrder.payment_status !== 'failed') {
              await supabase.rpc('restore_order_stock', { p_order_id: id });
            }
            statusChanged = true;
          }
        }
      }

      if (action === 'ship') {
        const res = await fetch(`/api/admin/orders/${id}/ship`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'automated' }),
        });
        const data = await res.json();
        if (!data.success) {
          await fetchShipmentData();
          showToast(data.error || 'Shipment creation failed', 'error');
          setActionLoading('');
          return;
        }
      }

      if (action === 'ship-manual') {
        const res = await fetch(`/api/admin/orders/${id}/ship`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'manual',
            courier_partner: manualCourier,
            custom_courier_name: manualCourier === 'custom' ? customCourierName : undefined,
            tracking_id: manualTrackingId,
            tracking_url: manualTrackingUrl,
          }),
        });
        const data = await res.json();
        if (!data.success) {
          showToast(data.error || 'Manual shipment failed', 'error');
          setActionLoading('');
          return;
        }
      }

      if (action === 'deliver') {
        const res = await fetch(`/api/admin/orders/${id}/deliver`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            confirmed_by_admin: deliveryVerified,
            force_override_automated: forceOverrideAutomated,
            delivery_note: deliveryNote,
          }),
        });
        const data = await res.json();
        if (!data.success) {
          showToast(data.error || 'Delivery verification failed', 'error');
          setActionLoading('');
          return;
        }
        setShowDeliverModal(false);
        setDeliveryVerified(false);
        setForceOverrideAutomated(false);
        setDeliveryNote('');
      }

      if (action === 'save-notes') {
        await supabase.from('orders').update({ notes: noteText }).eq('id', id);
      }

      // Fire-and-forget lifecycle email for confirm/cancel transitions
      // (ship and deliver notify deterministically on the server with DB idempotency).
      if (statusChanged) {
        fetch(`/api/admin/orders/${id}/notify-status`, { method: 'POST' }).catch(() => { });
      }

      await fetchOrder();
      await fetchShipmentData();
      showToast('Action successful', 'success');
    } catch (err) {
      console.error('Action failed:', err);
      showToast('Action failed', 'error');
    }
    setActionLoading('');
  }

  async function handleReturnStatus(nextStatus: string, inspectionPassed = false) {
    if (actionLoading || !order) return;
    if (nextStatus === 'rejected' && !window.confirm('Close/reject this return request and revert status to Delivered?')) {
      return;
    }
    setActionLoading(`return:${nextStatus}`);
    try {
      const res = await fetch(`/api/admin/orders/${id}/return-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ return_status: nextStatus, inspection_passed: inspectionPassed }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast(json.error || 'Failed to update return status', 'error');
      } else {
        setReturnInspectionChecked(false);
        await fetchOrder();
        showToast(`Return status updated to ${nextStatus.replace('_', ' ')}`, 'success');
      }
    } catch {
      showToast('Failed to update return status', 'error');
    } finally {
      setActionLoading('');
    }
  }

  async function handleManualRefund() {
    if (actionLoading || !order) return;
    setActionLoading('refund');
    try {
      const res = await fetch(`/api/admin/orders/${id}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmed_by_admin: refundConfirmedCheck,
          refund_reference: refundRefNote.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast(json.error || 'Failed to record manual refund', 'error');
      } else {
        setRefundConfirmedCheck(false);
        setRefundRefNote('');
        await fetchOrder();
        showToast('Marked refunded via Razorpay cleanly', 'success');
      }
    } catch {
      showToast('Failed to record manual refund', 'error');
    } finally {
      setActionLoading('');
    }
  }

  async function handleMarkRto() {
    if (actionLoading || !order) return;
    setActionLoading('rto');
    try {
      const res = await fetch(`/api/admin/orders/${id}/rto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmed_by_admin: rtoConfirmCheck,
          rto_reason: rtoReason.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast(json.error || 'Failed to mark order as RTO', 'error');
      } else {
        setShowRtoModal(false);
        setRtoConfirmCheck(false);
        await fetchOrder();
        await fetchShipmentData();
        showToast('Order marked as RTO & customer notified', 'success');
      }
    } catch {
      showToast('Failed to mark order as RTO', 'error');
    } finally {
      setActionLoading('');
    }
  }

  if (loading) return <div className="animate-pulse text-muted" style={{ textAlign: 'center', padding: 'var(--space-8)' }}>Loading...</div>;
  if (!order) return <div className="text-muted" style={{ textAlign: 'center', padding: 'var(--space-8)' }}>Order not found</div>;

  const isCOD = order.payment_method === 'cod';
  const isPending = order.order_status === 'pending';
  const isConfirmed = order.order_status === 'confirmed';
  const isCancelled = order.order_status === 'cancelled';

  return (
    <div>
      {toast && <div className={`toast toast-${toast.type}`}>{toast.message}</div>}

      <button onClick={() => router.push('/admin/orders')} className="btn btn-ghost btn-sm" style={{ marginBottom: 'var(--space-4)' }}>← Back to Orders</button>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-5)' }}>
        <div>
          <h1 style={{ fontSize: '1.125rem', fontWeight: 600, fontFamily: 'monospace' }}>{order.order_number}</h1>
          <p className="text-xs text-muted">{formatDate(order.created_at)}</p>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <span className={`badge badge-${order.order_status}`}>{order.order_status}</span>
          <span className={`badge ${order.payment_status === 'paid' ? 'badge-paid' : 'badge-pending'}`}>
            {order.payment_method === 'cod'
              ? order.payment_status === 'paid'
                ? 'COD COLLECTED & PAID'
                : 'COD Pending'
              : order.payment_status}
          </span>
        </div>
      </div>

      {/* Prominent Return / Exchange Alert & Contact Card (Light Yellow) */}
      {(order.order_status === 'return_requested' || order.order_status === 'returned' || order.return_type) && (
        <div
          className="card"
          style={{
            marginBottom: 'var(--space-4)',
            background: 'rgba(250, 204, 21, 0.14)',
            border: '1px solid rgba(250, 204, 21, 0.5)',
            borderLeft: '4px solid #FACC15',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 'var(--space-3)' }}>
            <p className="input-label" style={{ margin: 0, color: '#FACC15' }}>
              Return / Exchange Request — {(order.return_type || 'refund').toUpperCase()}
            </p>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                background: 'rgba(250, 204, 21, 0.25)',
                color: '#FDE047',
                fontSize: '0.6875rem',
                fontWeight: 700,
                textTransform: 'uppercase',
              }}
            >
              {(order.return_status || 'requested').replace(/_/g, ' ')}
            </span>
          </div>

          <div style={{ fontSize: '0.875rem', marginBottom: 'var(--space-3)' }}>
            <div>
              <strong>Reason:</strong> {order.return_reason || '—'}
            </div>
            {order.return_notes && (
              <div style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
                <strong>Customer Notes:</strong> {order.return_notes}
              </div>
            )}
            {order.return_requested_at && (
              <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                Requested on {formatDate(order.return_requested_at)}
              </div>
            )}
          </div>

          {/* Item-Level Selection & Exact Exchange Sizes / Calculated Refund */}
          {Array.isArray(order.return_items) && order.return_items.length > 0 && (
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: 8,
                padding: '12px 14px',
                marginBottom: 'var(--space-3)',
                border: '1px solid #E2E8F0',
                color: '#0F172A',
              }}
            >
              <div
                style={{
                  fontSize: '0.6875rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: '#64748B',
                  marginBottom: 8,
                }}
              >
                Selected Return Items ({order.return_items.length})
              </div>
              {order.return_items.map((ri, rIdx) => {
                const meta = productMetaById[ri.product_id];
                const matchingLine = lines.find((l) => l.product_id === ri.product_id);
                const thumbSrc = meta?.imageUrl || matchingLine?.image_url || null;
                const swatchHex = meta?.color_hex ?? null;
                const swatchSecondary = meta?.color_secondary_hex ?? null;
                const colorLabel = meta?.color_name ?? null;
                return (
                  <div
                    key={ri.order_item_id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      paddingTop: rIdx === 0 ? 4 : 10,
                      paddingBottom: 10,
                      borderTop: rIdx === 0 ? 'none' : '1px solid #E2E8F0',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                      <PackingThumbnail
                        src={thumbSrc}
                        alt={ri.title}
                        width={44}
                        height={44}
                        href={meta?.slug ? `/product/${meta.slug}` : undefined}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#0F172A' }}>
                          {ri.title}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                          {(swatchHex || colorLabel) && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                padding: '2px 7px',
                                borderRadius: 5,
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                                fontSize: '0.6875rem',
                                fontWeight: 600,
                                color: '#0F172A',
                              }}
                            >
                              {swatchHex && (
                                <span
                                  style={{
                                    width: 12,
                                    height: 12,
                                    borderRadius: '50%',
                                    background: getSwatchBackground(swatchHex, swatchSecondary),
                                    boxShadow: 'inset 0 0 0 1px rgba(15,23,42,0.16)',
                                    display: 'inline-block',
                                    flexShrink: 0,
                                  }}
                                />
                              )}
                              <span>{colorLabel || swatchHex}</span>
                            </span>
                          )}
                          {order.return_type === 'exchange' && ri.requested_size ? (
                            <span
                              style={{
                                padding: '2px 7px',
                                borderRadius: 5,
                                background: '#EFF6FF',
                                border: '1px solid #BFDBFE',
                                color: '#1D4ED8',
                                fontSize: '0.6875rem',
                                fontWeight: 700,
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              SIZE {ri.current_size} → SIZE {ri.requested_size}
                            </span>
                          ) : (
                            <span
                              style={{
                                padding: '2px 7px',
                                borderRadius: 5,
                                background: '#F1F5F9',
                                border: '1px solid #CBD5E1',
                                color: '#0F172A',
                                fontSize: '0.6875rem',
                                fontWeight: 700,
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              SIZE {ri.current_size}
                            </span>
                          )}
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: 5,
                              background: ri.quantity > 1 ? '#FEF3C7' : '#F8FAFC',
                              border: `1px solid ${ri.quantity > 1 ? '#F59E0B' : '#E2E8F0'}`,
                              color: ri.quantity > 1 ? '#9A3412' : '#475569',
                              fontSize: '0.6875rem',
                              fontWeight: ri.quantity > 1 ? 800 : 600,
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            QTY {ri.quantity}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: '0.8125rem',
                        fontWeight: 600,
                        color: '#0F172A',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {formatPrice(ri.subtotal_paise)}
                    </div>
                  </div>
                );
              })}
              {order.return_type === 'refund' && typeof order.estimated_refund_paise === 'number' && (
                <div
                  style={{
                    marginTop: 6,
                    paddingTop: 8,
                    borderTop: '1px solid #E2E8F0',
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '0.8125rem',
                    fontWeight: 700,
                    color: '#15803D',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <span>Calculated Refund Amount (Selected Items)</span>
                  <span>{formatPrice(order.estimated_refund_paise)}</span>
                </div>
              )}
            </div>
          )}

          {/* Direct Customer Contact Block (High Contrast) */}
          <div
            style={{
              background: '#0F172A',
              borderRadius: 'var(--radius-sm)',
              padding: '10px 12px',
              marginBottom: 'var(--space-3)',
              border: '1px solid rgba(255,255,255,0.14)',
              color: '#F8FAFC',
              fontSize: '0.8125rem',
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 4, color: '#FFFFFF' }}>Contact Customer Directly</div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <span>{order.customer.name}</span>
              <a href={`tel:${order.customer.phone}`} style={{ color: '#93C5FD', fontWeight: 700, textDecoration: 'underline' }}>
                📞 {order.customer.phone}
              </a>
              {order.customer.email && (
                <a href={`mailto:${order.customer.email}`} style={{ color: '#FDE68A', fontWeight: 600, textDecoration: 'underline' }}>
                  ✉ {order.customer.email}
                </a>
              )}
            </div>
            <div style={{ marginTop: 4, fontSize: '0.75rem', color: '#CBD5E1' }}>
              Pickup Address: {order.shipping_address.line1}
              {order.shipping_address.line2 ? `, ${order.shipping_address.line2}` : ''}, {order.shipping_address.city}, {order.shipping_address.state} {order.shipping_address.pincode}
            </div>
          </div>

          {order.order_status === 'return_requested' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {order.return_status === 'requested' && (
                <button
                  type="button"
                  className={`btn btn-primary btn-sm ${actionLoading === 'return:approved' ? 'btn-loading' : ''}`}
                  disabled={!!actionLoading}
                  onClick={() => handleReturnStatus('approved')}
                >
                  Approve Return
                </button>
              )}
              {(order.return_status === 'requested' || order.return_status === 'approved') && (
                <button
                  type="button"
                  className={`btn btn-secondary btn-sm ${actionLoading === 'return:pickup_scheduled' ? 'btn-loading' : ''}`}
                  disabled={!!actionLoading}
                  onClick={() => handleReturnStatus('pickup_scheduled')}
                >
                  Mark Pickup Scheduled
                </button>
              )}
              {order.return_status === 'received' && (
                <button
                  type="button"
                  className={`btn btn-success btn-sm ${actionLoading === 'return:completed' ? 'btn-loading' : ''}`}
                  disabled={!!actionLoading}
                  onClick={() => handleReturnStatus('completed', true)}
                >
                  {order.return_type === 'refund'
                    ? 'Complete Return (Refund Flagged Pending)'
                    : 'Complete Exchange'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Manual Razorpay Refund Card (Cancelled Prepaid OR Verified Undamaged Return-Refund) */}
      {(order.refund_status === 'pending' ||
        order.refund_status === 'completed' ||
        order.payment_status === 'refunded' ||
        (order.payment_status === 'paid' &&
          (isCancelled ||
            order.order_status === 'rto' ||
            (order.return_type === 'refund' &&
              (order.order_status === 'return_requested' || order.order_status === 'returned'))))) && (
        <div
          className="card"
          style={{
            marginBottom: 'var(--space-4)',
            background:
              order.refund_status === 'completed' || order.payment_status === 'refunded'
                ? 'rgba(34, 197, 94, 0.08)'
                : 'rgba(249, 115, 22, 0.12)',
            border:
              order.refund_status === 'completed' || order.payment_status === 'refunded'
                ? '1px solid rgba(34, 197, 94, 0.35)'
                : '1px solid rgba(249, 115, 22, 0.45)',
            borderLeft:
              order.refund_status === 'completed' || order.payment_status === 'refunded'
                ? '4px solid #22C55E'
                : '4px solid #F97316',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 'var(--space-3)' }}>
            <p
              className="input-label"
              style={{
                margin: 0,
                color:
                  order.refund_status === 'completed' || order.payment_status === 'refunded'
                    ? '#4ADE80'
                    : '#FB923C',
              }}
            >
              Manual Razorpay Refund
            </p>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                background:
                  order.refund_status === 'completed' || order.payment_status === 'refunded'
                    ? 'rgba(34, 197, 94, 0.2)'
                    : 'rgba(249, 115, 22, 0.25)',
                color:
                  order.refund_status === 'completed' || order.payment_status === 'refunded'
                    ? '#4ADE80'
                    : '#FB923C',
                fontSize: '0.6875rem',
                fontWeight: 800,
                textTransform: 'uppercase',
              }}
            >
              {order.refund_status === 'completed' || order.payment_status === 'refunded'
                ? 'REFUND COMPLETED'
                : 'REFUND PENDING'}
            </span>
          </div>

          <div style={{ fontSize: '0.8125rem', display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 'var(--space-3)' }}>
            <div>
              Paid Amount: <strong>{formatPrice(order.total_paise)}</strong> ({order.payment_status})
            </div>
            <div>
              Razorpay Payment ID:{' '}
              <strong style={{ fontFamily: 'monospace' }}>
                {order.razorpay_payment_id || '—'}
              </strong>
            </div>
          </div>

          {order.refund_status === 'completed' || order.payment_status === 'refunded' ? (
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
              {order.refunded_at && (
                <div>Refunded at: <strong>{formatDate(order.refunded_at)}</strong></div>
              )}
              {order.refund_reference && (
                <div>Refund ID / Note: <strong style={{ fontFamily: 'monospace' }}>{order.refund_reference}</strong></div>
              )}
            </div>
          ) : (order.order_status === 'return_requested' || order.order_status === 'returned') &&
            order.return_status !== 'received' &&
            order.return_status !== 'completed' ? (
            <div className="text-xs" style={{ color: '#FCD34D' }}>
              Inspect and confirm returned product as undamaged above before issuing manual Razorpay refund.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                className="input-field"
                placeholder="Razorpay Refund ID / Note (optional, e.g. rfnd_...)"
                value={refundRefNote}
                onChange={(e) => setRefundRefNote(e.target.value)}
              />
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.8125rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={refundConfirmedCheck}
                  onChange={(e) => setRefundConfirmedCheck(e.target.checked)}
                />
                <span>I have manually processed this refund in the Razorpay Dashboard</span>
              </label>
              <button
                type="button"
                className={`btn btn-primary btn-sm ${actionLoading === 'refund' ? 'btn-loading' : ''}`}
                disabled={!!actionLoading || !refundConfirmedCheck}
                onClick={handleManualRefund}
              >
                Mark Refunded via Razorpay
              </button>
            </div>
          )}
        </div>
      )}

      {/* Prominent RTO Banner (Orange-Red) */}
      {order.order_status === 'rto' && (
        <div
          className="card"
          style={{
            marginBottom: 'var(--space-4)',
            background: 'rgba(249, 115, 22, 0.12)',
            border: '1px solid rgba(249, 115, 22, 0.45)',
            borderLeft: '4px solid #F97316',
          }}
        >
          <p className="input-label" style={{ color: '#FB923C', margin: '0 0 4px' }}>
            RETURNED TO ORIGIN (RTO)
          </p>
          {order.rto_reason && <p className="text-sm" style={{ margin: 0 }}>{order.rto_reason}</p>}
          <p className="text-xs text-muted" style={{ margin: '6px 0 0' }}>
            {order.rto_at ? `Marked RTO: ${formatDate(order.rto_at)}` : ''}
            {order.rto_notified_at ? ` · Customer RTO Email Sent (${formatDate(order.rto_notified_at)})` : ''}
          </p>
        </div>
      )}

      {/* Prominent Cancelled Order Banner (Light Red) */}
      {isCancelled && (
        <div
          className="card"
          style={{
            marginBottom: 'var(--space-4)',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            borderLeft: '4px solid #EF4444',
          }}
        >
          <p className="input-label" style={{ color: '#F87171', margin: '0 0 4px' }}>
            ORDER CANCELLED {order.cancelled_by === 'customer' ? 'BY CUSTOMER' : ''} — DO NOT DISPATCH
          </p>
          {order.cancel_reason && (
            <p className="text-sm" style={{ margin: 0 }}>{order.cancel_reason}</p>
          )}
          {order.cancelled_at && (
            <p className="text-xs text-muted" style={{ margin: '4px 0 0' }}>
              Cancelled on {formatDate(order.cancelled_at)}
            </p>
          )}
        </div>
      )}

      {/* Customer */}
      <div className="card" style={{ marginBottom: 'var(--space-4)' }}>
        <p className="input-label" style={{ marginBottom: 'var(--space-3)' }}>Customer</p>
        <p style={{ fontWeight: 500 }}>{order.customer.name}</p>
        <p className="text-sm text-muted">{order.customer.phone}</p>
        {order.customer.email && <p className="text-sm text-muted">{order.customer.email}</p>}
      </div>

      {/* Address */}
      <div className="card" style={{ marginBottom: 'var(--space-4)' }}>
        <p className="input-label" style={{ marginBottom: 'var(--space-3)' }}>Shipping Address</p>
        <p className="text-sm">{order.shipping_address.line1}</p>
        {order.shipping_address.line2 && <p className="text-sm">{order.shipping_address.line2}</p>}
        <p className="text-sm">{order.shipping_address.city}, {order.shipping_address.state} {order.shipping_address.pincode}</p>
      </div>

      {/* Packing-First Items Card */}
      <div className="card" style={{ marginBottom: 'var(--space-4)', border: '1px solid #E2E8F0' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            paddingBottom: 12,
            borderBottom: '1px solid #E2E8F0',
            marginBottom: 4,
          }}
        >
          <p className="input-label" style={{ margin: 0, color: '#0F172A' }}>
            ITEMS
          </p>
          {lines.length > 0 && (() => {
            const totalPieces = lines.reduce((sum, l) => sum + (l.quantity || 1), 0);
            return (
              <span
                style={{
                  fontSize: '0.6875rem',
                  fontWeight: 700,
                  letterSpacing: '0.05em',
                  padding: '3px 9px',
                  borderRadius: 6,
                  background: totalPieces > 1 ? '#FEF3C7' : '#F1F5F9',
                  border: `1px solid ${totalPieces > 1 ? '#F59E0B' : '#E2E8F0'}`,
                  color: totalPieces > 1 ? '#9A3412' : '#475569',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {totalPieces} {totalPieces === 1 ? 'PIECE' : 'PIECES'}
              </span>
            );
          })()}
        </div>

        {lines.length === 0 ? (
          <p className="text-sm text-muted" style={{ padding: '12px 0', margin: 0 }}>
            No line items found.
          </p>
        ) : (
          <div>
            {lines.map((line, idx) => {
              const meta = line.product_meta;
              const fitCategoryLine = [meta?.category, meta?.variety].filter(Boolean).join(' · ');
              const hasColorInfo = Boolean(meta?.color_hex || meta?.color_name);
              const isMultiQty = (line.quantity || 1) > 1;
              return (
                <div
                  key={line.id}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 14,
                    padding: '14px 0',
                    borderTop: idx === 0 ? 'none' : '1px solid #E2E8F0',
                  }}
                >
                  {/* Left: Product Thumbnail */}
                  <PackingThumbnail
                    src={line.image_url}
                    alt={line.product_name}
                    width={64}
                    height={76}
                    href={meta?.slug ? `/product/${meta.slug}` : undefined}
                  />

                  {/* Center: Product Identity & Packing Specs */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '0.9375rem',
                        fontWeight: 600,
                        color: '#0F172A',
                        lineHeight: 1.35,
                      }}
                    >
                      {line.product_name}
                    </div>

                    {fitCategoryLine && (
                      <div
                        style={{
                          fontSize: '0.75rem',
                          color: '#64748B',
                          marginTop: 2,
                        }}
                      >
                        {fitCategoryLine}
                      </div>
                    )}

                    {/* Structured Packing Attribute Row */}
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 6,
                        marginTop: 8,
                      }}
                    >
                      {hasColorInfo && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '3px 9px',
                            borderRadius: 6,
                            background: '#F8FAFC',
                            border: '1px solid #E2E8F0',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            color: '#0F172A',
                          }}
                        >
                          {meta?.color_hex && (
                            <span
                              style={{
                                width: 14,
                                height: 14,
                                borderRadius: '50%',
                                background: getSwatchBackground(
                                  meta.color_hex,
                                  meta.color_secondary_hex,
                                ),
                                boxShadow: 'inset 0 0 0 1px rgba(15,23,42,0.16)',
                                display: 'inline-block',
                                flexShrink: 0,
                              }}
                            />
                          )}
                          <span>{meta?.color_name || meta?.color_hex}</span>
                        </span>
                      )}

                      <span
                        style={{
                          padding: '3px 9px',
                          borderRadius: 6,
                          background: '#F1F5F9',
                          border: '1px solid #CBD5E1',
                          color: '#0F172A',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        SIZE {line.size}
                      </span>

                      <span
                        style={{
                          padding: '3px 9px',
                          borderRadius: 6,
                          background: isMultiQty ? '#FEF3C7' : '#F8FAFC',
                          border: `1px solid ${isMultiQty ? '#F59E0B' : '#E2E8F0'}`,
                          color: isMultiQty ? '#9A3412' : '#475569',
                          fontSize: '0.75rem',
                          fontWeight: isMultiQty ? 800 : 600,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        QTY {line.quantity}
                      </span>
                    </div>
                  </div>

                  {/* Right: Line Pricing */}
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div
                      style={{
                        fontSize: '0.9375rem',
                        fontWeight: 600,
                        color: '#0F172A',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {formatPrice(line.subtotal_paise)}
                    </div>
                    {isMultiQty && (
                      <div
                        style={{
                          fontSize: '0.75rem',
                          color: '#64748B',
                          marginTop: 2,
                          fontVariantNumeric: 'tabular-nums',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatPrice(line.unit_price_paise)} × {line.quantity}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {order.coupon_code && (
          <div
            style={{
              marginTop: 8,
              paddingTop: 10,
              borderTop: '1px solid #E2E8F0',
              fontSize: '0.75rem',
              color: '#64748B',
            }}
          >
            Applied Coupon: <strong style={{ color: '#0F172A', fontFamily: 'monospace' }}>{order.coupon_code}</strong>
          </div>
        )}
      </div>

      {/* Totals breakdown */}
      <div className="card" style={{ marginBottom: 'var(--space-4)', border: '1px solid #E2E8F0' }}>
        <p className="input-label" style={{ marginBottom: 'var(--space-3)', color: '#0F172A' }}>
          TOTALS
        </p>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '0.875rem',
            marginBottom: 6,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span style={{ color: '#64748B' }}>Subtotal</span>
          <span style={{ color: '#0F172A' }}>{formatPrice(order.subtotal_paise)}</span>
        </div>
        {order.discount_paise > 0 && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '0.875rem',
              marginBottom: 6,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span style={{ color: '#64748B' }}>
              Discount{order.coupon_code ? ` (${order.coupon_code})` : ''}
            </span>
            <span style={{ color: '#15803D', fontWeight: 500 }}>− {formatPrice(order.discount_paise)}</span>
          </div>
        )}
        {(order.shipping_paise ?? 0) > 0 && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '0.875rem',
              marginBottom: 6,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span style={{ color: '#64748B' }}>Shipping</span>
            <span style={{ color: '#0F172A' }}>{formatPrice(order.shipping_paise ?? 0)}</span>
          </div>
        )}
        {(order.cod_fee_paise ?? 0) > 0 && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '0.875rem',
              marginBottom: 6,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span style={{ color: '#64748B' }}>COD fee</span>
            <span style={{ color: '#0F172A' }}>{formatPrice(order.cod_fee_paise ?? 0)}</span>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontWeight: 700,
            fontSize: '0.9375rem',
            color: '#0F172A',
            marginTop: 10,
            paddingTop: 10,
            borderTop: '1px solid #E2E8F0',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span>Total</span>
          <span>{formatPrice(order.total_paise)}</span>
        </div>
        {isCOD && order.payment_status === 'paid' && (
          <div
            style={{
              marginTop: 'var(--space-3)',
              padding: '8px 10px',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(34, 197, 94, 0.12)',
              border: '1px solid rgba(34, 197, 94, 0.35)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.78rem',
              color: '#4ADE80',
              fontWeight: 700,
            }}
          >
            <span>✓ COD COLLECTED &amp; PAID</span>
            {order.cod_paid_at && (
              <span style={{ fontWeight: 500, color: '#BBF7D0' }}>{formatDate(order.cod_paid_at)}</span>
            )}
          </div>
        )}
      </div>

      {/* Shipment Detail Panel */}
      <div className="card" style={{ marginBottom: 'var(--space-4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-4)', gap: 8, flexWrap: 'wrap' }}>
          <p className="input-label" style={{ margin: 0 }}>Shipment &amp; Notification Audit</p>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            {order.tracking_id && order.shipment_mode !== 'manual' && (
              <button
                type="button"
                onClick={async () => {
                  if (actionLoading) return;
                  setActionLoading('sync-tracking');
                  try {
                    const res = await fetch(`/api/admin/orders/${order.id}/sync-tracking`, {
                      method: 'POST',
                    });
                    const json = await res.json();
                    if (!json.success) {
                      showToast(json.error || 'Failed to sync tracking', 'error');
                    } else {
                      const sync = json.sync as { rawStatus?: string; eventsCount?: number };
                      showToast(
                        sync?.rawStatus
                          ? `Synced: ${sync.rawStatus} (${sync.eventsCount ?? 0} scans)`
                          : 'Live tracking synced',
                        'success',
                      );
                      await Promise.all([fetchOrder(), fetchShipmentData()]);
                    }
                  } catch {
                    showToast('Failed to sync tracking', 'error');
                  } finally {
                    setActionLoading('');
                  }
                }}
                disabled={Boolean(actionLoading)}
                style={{
                  fontSize: '0.6875rem',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: 4,
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-input)',
                  color: 'var(--text-primary)',
                  cursor: actionLoading ? 'not-allowed' : 'pointer',
                }}
              >
                {actionLoading === 'sync-tracking' ? 'Syncing...' : '↻ Sync Live Tracking'}
              </button>
            )}
            {order.shipment_mode && (
              <span style={{
                fontSize: '0.5625rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: order.shipment_mode === 'manual' ? '#FACC15' : '#60A5FA',
                padding: '2px 8px',
                background: 'var(--bg-tertiary)',
                borderRadius: 3,
                border: '1px solid var(--border-color)',
              }}>
                {order.shipment_mode}
              </span>
            )}
            {(shipmentData.shipment?.provider_name || order.shipping_provider) && (
              <span style={{
                fontSize: '0.5625rem',
                fontWeight: 700,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: 'var(--text-muted)',
                padding: '2px 8px',
                background: 'var(--bg-tertiary)',
                borderRadius: 3,
                border: '1px solid var(--border-color)',
              }}>
                {formatCourierDisplayName(shipmentData.shipment?.provider_name || order.shipping_provider)}
              </span>
            )}
          </div>
        </div>
        <ShipmentDetailPanel
          shipment={shipmentData.shipment ?? null}
          orderNumber={order.order_number}
        />

        {order.shipment_status === 'rto_initiated' && order.order_status !== 'rto' && (
          <div
            style={{
              marginTop: 'var(--space-3)',
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(249, 115, 22, 0.14)',
              border: '1px solid rgba(249, 115, 22, 0.45)',
              color: '#FB923C',
              fontSize: '0.75rem',
              fontWeight: 700,
            }}
          >
            ⚠ RTO IN TRANSIT — Courier has initiated Return to Origin. Inventory will auto-restore once RTO is delivered back to warehouse.
          </div>
        )}

        {(order.tracking_id || order.tracking_url || order.shipped_notified_at || order.delivered_notified_at || (order.tracking_events && order.tracking_events.length > 0)) && (
          <div style={{
            marginTop: 'var(--space-3)',
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-input)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: '0.75rem',
          }}>
            {order.tracking_url && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="text-muted">Customer Tracking Link</span>
                <a
                  href={order.tracking_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--gold, #D4AF37)', fontWeight: 600, textDecoration: 'underline' }}
                >
                  Open {formatCourierDisplayName(order.shipping_provider)} Tracking ↗
                </a>
              </div>
            )}
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', color: 'var(--text-muted)' }}>
              <span>
                Shipped Email:{' '}
                <strong style={{ color: order.shipped_notified_at ? '#4ADE80' : 'var(--text-muted)' }}>
                  {order.shipped_notified_at ? `Sent (${formatDate(order.shipped_notified_at)})` : 'Not sent'}
                </strong>
              </span>
              <span>
                Delivered Email:{' '}
                <strong style={{ color: order.delivered_notified_at ? '#4ADE80' : 'var(--text-muted)' }}>
                  {order.delivered_notified_at ? `Sent (${formatDate(order.delivered_notified_at)})` : 'Not sent'}
                </strong>
              </span>
              {order.last_tracking_sync_at && (
                <span>
                  Last Synced: <strong>{formatDate(order.last_tracking_sync_at)}</strong>
                </span>
              )}
              {order.estimated_delivery_date && (
                <span>
                  Est. Delivery: <strong>{order.estimated_delivery_date}</strong>
                </span>
              )}
              {(order.booked_courier_name || order.package_weight_grams) && (
                <span>
                  Booked / Pkg:{' '}
                  <strong>
                    {[
                      order.booked_courier_name,
                      order.booked_shipping_mode,
                      order.booked_rate_inr ? `₹${order.booked_rate_inr}` : null,
                      order.package_weight_grams ? `${order.package_weight_grams}g` : null,
                      order.package_length_cm && order.package_breadth_cm && order.package_height_cm
                        ? `${order.package_length_cm}×${order.package_breadth_cm}×${order.package_height_cm}cm`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </strong>
                </span>
              )}
            </div>
            {order.delivery_note && (
              <div className="text-muted">Delivery note: {order.delivery_note}</div>
            )}
            {order.tracking_events && order.tracking_events.length > 0 && (
              <div style={{ marginTop: 6, paddingTop: 8, borderTop: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.6875rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
                  Live Courier Scan Timeline ({order.tracking_events.length})
                </div>
                <TrackingTimeline events={order.tracking_events} />
              </div>
            )}
          </div>
        )}

        {/* KickoffPro: Provider Response Panel — shows forensic error details for failed shipments */}
        {shipmentData.shipment && (
          <ProviderResponsePanel
            provider={shipmentData.shipment.provider_name}
            status={shipmentData.shipment.status}
            parsedError={shipmentData.shipment.parsed_error}
            latencyMs={shipmentData.shipment.latency_ms}
            lastErrorAt={shipmentData.shipment.last_error_at}
            rawResponse={shipmentData.shipment.raw_create_response}
          />
        )}
      </div>

      {/* Shipment Timeline */}
      {shipmentData.history && shipmentData.history.length > 0 && (
        <div className="card" style={{ marginBottom: 'var(--space-4)' }}>
          <p className="input-label" style={{ marginBottom: 'var(--space-4)' }}>Shipment History</p>
          <ShipmentTimeline
            events={shipmentData.history}
            providerName={shipmentData.shipment?.provider_name}
          />
        </div>
      )}

      {/* Actions */}
      {!isCancelled && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', marginBottom: 'var(--space-5)' }}>
          {/* Only allow marking COD cash as Paid AFTER order is genuinely delivered */}
          {isCOD && order.order_status === 'delivered' && order.payment_status === 'pending' && (
            <div
              className="card"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
                padding: '12px 16px',
              }}
            >
              <div>
                <div style={{ fontSize: '0.8125rem', fontWeight: 600 }}>COD Cash Collection Pending</div>
                <div className="text-xs text-muted">Mark as Paid once COD remittance is settled.</div>
              </div>
              <button
                className={`btn btn-secondary btn-sm ${actionLoading === 'cod-paid' ? 'btn-loading' : ''}`}
                onClick={() => handleAction('cod-paid')}
                disabled={!!actionLoading}
              >
                Mark COD Paid
              </button>
            </div>
          )}

          {isPending && (
            <button
              className={`btn btn-primary ${actionLoading === 'confirm' ? 'btn-loading' : ''}`}
              onClick={() => handleAction('confirm')}
              disabled={!!actionLoading}
            >
              CONFIRM ORDER
            </button>
          )}

          {isConfirmed && !order.tracking_id && (
            <div className="card" style={{ borderColor: 'rgba(212,175,55,0.35)' }}>
              <p className="input-label" style={{ marginBottom: 'var(--space-3)' }}>
                Fulfillment — Dispatch Order
              </p>

              {/* Option A vs Option B switcher */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 'var(--space-4)' }}>
                <button
                  type="button"
                  onClick={() => setFulfillMode('automated')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: `1px solid ${fulfillMode === 'automated' ? 'var(--gold, #D4AF37)' : 'var(--border-color)'}`,
                    background: fulfillMode === 'automated' ? 'rgba(212,175,55,0.12)' : 'var(--bg-input)',
                    color: fulfillMode === 'automated' ? 'var(--gold, #D4AF37)' : 'var(--text-secondary)',
                    fontSize: '0.8125rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Option A: Auto Courier
                </button>
                <button
                  type="button"
                  onClick={() => setFulfillMode('manual')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: `1px solid ${fulfillMode === 'manual' ? 'var(--gold, #D4AF37)' : 'var(--border-color)'}`,
                    background: fulfillMode === 'manual' ? 'rgba(212,175,55,0.12)' : 'var(--bg-input)',
                    color: fulfillMode === 'manual' ? 'var(--gold, #D4AF37)' : 'var(--text-secondary)',
                    fontSize: '0.8125rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Option B: Manual / India Post
                </button>
              </div>

              {fulfillMode === 'automated' ? (
                <AutomatedRateBookingPanel
                  orderId={id}
                  defaultMetrics={defaultPackageMetrics}
                  actionLoading={actionLoading}
                  onBookQuote={async (payload: BookShipmentPayload) => {
                    if (actionLoading || !order) return;
                    const loadKey =
                      payload.provider && payload.courier_id
                        ? `ship:${payload.provider}:${payload.courier_id}`
                        : payload.provider && payload.shipping_mode
                          ? `ship:${payload.provider}:delhivery_${payload.shipping_mode === 'Express' ? 'e' : 's'}`
                          : 'ship';
                    setActionLoading(loadKey);
                    try {
                      const res = await fetch(`/api/admin/orders/${id}/ship`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          mode: 'automated',
                          ...payload,
                        }),
                      });
                      const data = await res.json();
                      if (!data.success) {
                        await fetchShipmentData();
                        showToast(data.error || 'Shipment booking failed', 'error');
                        return;
                      }
                      showToast(
                        data.tracking_id
                          ? `Booked & shipped! AWB: ${data.tracking_id}`
                          : 'Shipment created successfully',
                        'success',
                      );
                      await Promise.all([fetchOrder(), fetchShipmentData()]);
                    } catch {
                      showToast('Network error while booking shipment', 'error');
                    } finally {
                      setActionLoading('');
                    }
                  }}
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                  <div>
                    <label className="input-label" style={{ display: 'block', marginBottom: 6 }}>
                      Courier Partner
                    </label>
                    <select
                      className="input-field"
                      value={manualCourier}
                      onChange={(e) => {
                        const nextCourier = e.target.value;
                        setManualCourier(nextCourier);
                        if (!manualUrlTouched) {
                          setManualTrackingUrl(
                            resolveTrackingUrl(nextCourier, manualTrackingId) || '',
                          );
                        }
                      }}
                    >
                      {MANUAL_COURIER_PRESETS.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {manualCourier === 'custom' && (
                    <div>
                      <label className="input-label" style={{ display: 'block', marginBottom: 6 }}>
                        Custom Courier Name *
                      </label>
                      <input
                        className="input-field"
                        placeholder="e.g. Trackon Courier, Professional Courier"
                        value={customCourierName}
                        onChange={(e) => setCustomCourierName(e.target.value)}
                      />
                    </div>
                  )}

                  <div>
                    <label className="input-label" style={{ display: 'block', marginBottom: 6 }}>
                      Consignment / Tracking Number *
                    </label>
                    <input
                      className="input-field"
                      placeholder={
                        MANUAL_COURIER_PRESETS.find((c) => c.key === manualCourier)?.placeholderTrackingId ||
                        'Enter tracking ID'
                      }
                      value={manualTrackingId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setManualTrackingId(nextId);
                        if (!manualUrlTouched) {
                          setManualTrackingUrl(
                            resolveTrackingUrl(manualCourier, nextId) || '',
                          );
                        }
                      }}
                    />
                  </div>

                  <div>
                    <label className="input-label" style={{ display: 'block', marginBottom: 6 }}>
                      Tracking Portal URL (Optional — Included in Shipped Email)
                    </label>
                    <input
                      className="input-field"
                      type="url"
                      placeholder="https://..."
                      value={manualTrackingUrl}
                      onChange={(e) => {
                        setManualUrlTouched(true);
                        setManualTrackingUrl(e.target.value);
                      }}
                    />
                  </div>

                  <button
                    className={`btn btn-primary ${actionLoading === 'ship-manual' ? 'btn-loading' : ''}`}
                    onClick={() => handleAction('ship-manual')}
                    disabled={
                      !!actionLoading ||
                      manualTrackingId.trim().length < 4 ||
                      (manualCourier === 'custom' && !customCourierName.trim())
                    }
                    style={{ width: '100%' }}
                  >
                    MARK SHIPPED &amp; NOTIFY CUSTOMER
                  </button>
                </div>
              )}
            </div>
          )}

          {order.order_status === 'shipped' && (
            <button
              className="btn btn-success"
              onClick={() => {
                setDeliveryVerified(false);
                setForceOverrideAutomated(false);
                setShowDeliverModal(true);
              }}
              disabled={!!actionLoading}
            >
              CONFIRM DELIVERY...
            </button>
          )}

          {showDeliverModal && (
            <div
              role="dialog"
              aria-modal="true"
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0,0,0,0.75)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 1000,
                padding: 16,
              }}
            >
              <div className="card" style={{ maxWidth: 460, width: '100%', padding: 'var(--space-5)' }}>
                <p className="input-label" style={{ color: '#4ADE80', marginBottom: 6 }}>
                  Verify &amp; Confirm Delivery
                </p>
                <p className="text-sm" style={{ marginBottom: 'var(--space-3)' }}>
                  Confirming delivery sends the <strong>Product Delivered</strong> email to{' '}
                  <strong>{order.customer.name}</strong>. Please verify parcel receipt first.
                </p>

                <div
                  style={{
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    padding: 12,
                    fontSize: '0.8125rem',
                    marginBottom: 'var(--space-3)',
                  }}
                >
                  <div>
                    Courier: <strong>{formatCourierDisplayName(order.shipping_provider)}</strong> ({order.shipment_mode || 'automated'})
                  </div>
                  <div>
                    Tracking ID: <strong style={{ fontFamily: 'monospace' }}>{order.tracking_id || 'Missing'}</strong>
                  </div>
                  {order.tracking_url && (
                    <div style={{ marginTop: 6 }}>
                      <a
                        href={order.tracking_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: 'var(--gold, #D4AF37)', textDecoration: 'underline' }}
                      >
                        Check {formatCourierDisplayName(order.shipping_provider)} Tracking Status ↗
                      </a>
                    </div>
                  )}
                </div>

                {order.shipment_mode !== 'manual' &&
                  shipmentData.shipment &&
                  shipmentData.shipment.status !== 'delivered' && (
                    <div
                      style={{
                        background: 'rgba(250,204,21,0.1)',
                        border: '1px solid rgba(250,204,21,0.35)',
                        borderRadius: 'var(--radius-sm)',
                        padding: 10,
                        fontSize: '0.75rem',
                        color: '#FACC15',
                        marginBottom: 'var(--space-3)',
                      }}
                    >
                      ⚠ Automated courier webhook still reports{' '}
                      <strong>{shipmentData.shipment.status}</strong>. Normally wait for courier webhook.
                      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, color: '#FDE68A', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={forceOverrideAutomated}
                          onChange={(e) => setForceOverrideAutomated(e.target.checked)}
                        />
                        Override automated status (courier tracking confirms delivered)
                      </label>
                    </div>
                  )}

                <div style={{ marginBottom: 'var(--space-3)' }}>
                  <label className="input-label" style={{ display: 'block', marginBottom: 6 }}>
                    Delivery Verification Note (Optional)
                  </label>
                  <input
                    className="input-field"
                    placeholder="e.g. India Post status shows Item Delivered"
                    value={deliveryNote}
                    onChange={(e) => setDeliveryNote(e.target.value)}
                  />
                </div>

                <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: '0.8125rem', marginBottom: 'var(--space-4)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={deliveryVerified}
                    onChange={(e) => setDeliveryVerified(e.target.checked)}
                    style={{ marginTop: 3 }}
                  />
                  <span>I verify this order has genuinely been delivered and approve sending the delivery confirmation email.</span>
                </label>

                <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowDeliverModal(false)}
                    disabled={!!actionLoading}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className={`btn btn-success btn-sm ${actionLoading === 'deliver' ? 'btn-loading' : ''}`}
                    style={{ flex: 1 }}
                    disabled={
                      !!actionLoading ||
                      !deliveryVerified ||
                      (order.shipment_mode !== 'manual' &&
                        Boolean(shipmentData.shipment) &&
                        shipmentData.shipment?.status !== 'delivered' &&
                        !forceOverrideAutomated)
                    }
                    onClick={() => handleAction('deliver')}
                  >
                    CONFIRM DELIVERED &amp; NOTIFY
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Chronological Order History (preserved when old orders bump to top on Return) */}
      <div className="card" style={{ marginBottom: 'var(--space-4)' }}>
        <p className="input-label" style={{ marginBottom: 'var(--space-3)' }}>Order Lifecycle History</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.8125rem' }}>
          <div>• Order Placed: <strong>{formatDate(order.created_at)}</strong></div>
          {order.shipped_at && (
            <div>• Shipped ({formatCourierDisplayName(order.shipping_provider)} · {order.tracking_id || '—'}): <strong>{formatDate(order.shipped_at)}</strong></div>
          )}
          {order.delivered_at && (
            <div>• Delivered: <strong>{formatDate(order.delivered_at)}</strong></div>
          )}
          {isCOD && order.cod_paid_at && (
            <div style={{ color: '#4ADE80' }}>• COD Collected &amp; Paid: <strong>{formatDate(order.cod_paid_at)}</strong></div>
          )}
          {order.rto_at && (
            <div style={{ color: '#FB923C' }}>
              • Returned to Origin (RTO): <strong>{formatDate(order.rto_at)}</strong>
              {order.rto_reason ? ` — ${order.rto_reason}` : ''}
            </div>
          )}
          {order.cancelled_at && (
            <div style={{ color: '#F87171' }}>
              • Cancelled ({order.cancelled_by || 'admin'}): <strong>{formatDate(order.cancelled_at)}</strong>
              {order.cancel_reason ? ` — ${order.cancel_reason}` : ''}
            </div>
          )}
          {order.return_requested_at && (
            <div style={{ color: '#FACC15' }}>
              • Return Requested ({(order.return_type || 'refund').toUpperCase()}): <strong>{formatDate(order.return_requested_at)}</strong> — {order.return_reason}
            </div>
          )}
          {order.return_resolved_at && (
            <div>• Return Resolved ({order.return_status}): <strong>{formatDate(order.return_resolved_at)}</strong></div>
          )}
          {order.refund_status === 'pending' && (
            <div style={{ color: '#FB923C' }}>• Manual Razorpay Refund Pending</div>
          )}
          {order.refunded_at && (
            <div style={{ color: '#4ADE80' }}>
              • Manual Refund Completed: <strong>{formatDate(order.refunded_at)}</strong>
              {order.refund_reference ? ` (${order.refund_reference})` : ''}
            </div>
          )}
        </div>
      </div>

      {/* Admin Notes — Premium Internal Thread */}
      <AdminNotes orderId={id} />

      {/* Isolated Sensitive / Danger Actions Section (Bottom of page to prevent accidental clicks) */}
      {(isPending ||
        isConfirmed ||
        order.order_status === 'shipped' ||
        order.order_status === 'return_requested') && (
        <div
          className="card"
          style={{
            marginTop: 'var(--space-5)',
            background: 'rgba(239, 68, 68, 0.04)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
          }}
        >
          <p className="input-label" style={{ color: '#F87171', marginBottom: 4 }}>
            Sensitive / Danger Actions
          </p>
          <p className="text-xs text-muted" style={{ marginBottom: 'var(--space-3)' }}>
            Separated here to prevent accidental clicks. Each action updates inventory or customer order state cleanly.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {order.order_status === 'return_requested' && order.return_status !== 'received' && (
              <div
                style={{
                  background: 'rgba(0,0,0,0.2)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px 12px',
                  border: '1px solid rgba(250, 204, 21, 0.3)',
                }}
              >
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.8125rem', cursor: 'pointer', marginBottom: 8 }}>
                  <input
                    type="checkbox"
                    checked={returnInspectionChecked}
                    onChange={(e) => setReturnInspectionChecked(e.target.checked)}
                  />
                  <span>I confirm the returned product was received back in undamaged condition</span>
                </label>
                <button
                  type="button"
                  className={`btn btn-success btn-sm ${actionLoading === 'return:received' ? 'btn-loading' : ''}`}
                  disabled={!!actionLoading || !returnInspectionChecked}
                  onClick={() => handleReturnStatus('received', true)}
                >
                  {order.return_type === 'refund' && order.payment_status === 'paid'
                    ? 'Mark Received Undamaged & Flag Refund Pending'
                    : 'Mark Item Received Undamaged'}
                </button>
              </div>
            )}

            {order.order_status === 'return_requested' && (
              <div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: 'var(--error)', border: '1px solid rgba(239,68,68,0.35)' }}
                  disabled={!!actionLoading}
                  onClick={() => handleReturnStatus('rejected')}
                >
                  Reject / Close Return Request
                </button>
              </div>
            )}

            {order.order_status === 'shipped' && (
              <div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: '#FB923C', border: '1px solid rgba(249,115,22,0.4)' }}
                  disabled={!!actionLoading}
                  onClick={() => {
                    setRtoConfirmCheck(false);
                    setShowRtoModal(true);
                  }}
                >
                  Mark as RTO (Return to Origin)...
                </button>
              </div>
            )}

            {(isPending || isConfirmed) && (
              !showCancelForm ? (
                <div>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowCancelForm(true)}
                    style={{ color: 'var(--error)', border: '1px solid rgba(239,68,68,0.35)' }}
                  >
                    Cancel Order
                  </button>
                </div>
              ) : (
                <div className="card" style={{ borderColor: 'rgba(239,68,68,0.4)' }}>
                  <p className="input-label" style={{ marginBottom: 'var(--space-3)' }}>Cancel Reason</p>
                  <input
                    className="input-field"
                    placeholder="Enter reason..."
                    value={cancelReason}
                    onChange={e => setCancelReason(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 'var(--space-3)', marginTop: 'var(--space-3)' }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => setShowCancelForm(false)}>Back</button>
                    <button
                      className={`btn btn-danger btn-sm ${actionLoading === 'cancel' ? 'btn-loading' : ''}`}
                      onClick={() => handleAction('cancel')}
                      disabled={!cancelReason.trim() || !!actionLoading}
                      style={{ flex: 1 }}
                    >
                      CANCEL ORDER
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* RTO Confirmation Modal */}
      {showRtoModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 16,
          }}
        >
          <div className="card" style={{ maxWidth: 460, width: '100%', padding: 'var(--space-5)' }}>
            <p className="input-label" style={{ color: '#FB923C', marginBottom: 6 }}>
              Mark Order as RTO (Return to Origin)
            </p>
            <p className="text-sm" style={{ marginBottom: 'var(--space-3)' }}>
              This marks <strong>{order.order_number}</strong> as returned undelivered, restores stock, sends the RTO customer email
              {order.payment_status === 'paid' ? ', and flags a manual Razorpay refund as pending.' : '.'}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 'var(--space-3)' }}>
              {[
                'Customer unavailable / Address not found',
                'Customer refused delivery',
                'Customer unreachable on phone',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRtoReason(preset)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    border: `1px solid ${rtoReason === preset ? '#FB923C' : 'var(--border-color)'}`,
                    background: rtoReason === preset ? 'rgba(249,115,22,0.16)' : 'var(--bg-input)',
                    color: rtoReason === preset ? '#FB923C' : 'var(--text-secondary)',
                    fontSize: '0.72rem',
                    cursor: 'pointer',
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              className="input-field"
              value={rtoReason}
              onChange={(e) => setRtoReason(e.target.value)}
              placeholder="RTO reason..."
              style={{ marginBottom: 'var(--space-3)' }}
            />
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.8125rem', marginBottom: 'var(--space-4)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={rtoConfirmCheck}
                onChange={(e) => setRtoConfirmCheck(e.target.checked)}
              />
              <span>Confirm this shipment returned undelivered (RTO) and notify customer</span>
            </label>
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowRtoModal(false)}
                disabled={!!actionLoading}
              >
                Back
              </button>
              <button
                type="button"
                className={`btn btn-danger btn-sm ${actionLoading === 'rto' ? 'btn-loading' : ''}`}
                style={{ flex: 1 }}
                disabled={!!actionLoading || !rtoConfirmCheck}
                onClick={handleMarkRto}
              >
                CONFIRM RTO &amp; NOTIFY CUSTOMER
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
