'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  ChevronRight,
  Clock,
  Image as ImageIcon,
  Layers,
  Megaphone,
  Package,
  PackageX,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { ADMIN_ORDER_CREATED_EVENT } from '@/components/admin/AdminRealtimeProvider';
import DashboardDrilldownModal, {
  type DrilldownOrderItem,
  type DrilldownStockItem,
  type QueueKey,
} from '@/components/admin/DashboardDrilldownModal';
import { getSwatchBackground } from '@/lib/catalog/colorSwatches';
import styles from './dashboard.module.css';

type TimeframeKey = 'today' | '7d' | '30d' | 'all';

interface DashboardSummaryPayload {
  adminName?: string;
  range: TimeframeKey;
  kpis: {
    totalSalesPaise: number;
    ordersCount: number;
    aovPaise: number;
    humanSessions: number;
    conversionRate: number;
    visitorsRightNow: number;
    prepaidOrders: number;
    prepaidSalesPaise: number;
    codOrders: number;
    codSalesPaise: number;
    prepaidSharePct: number;
    pendingCodPaise: number;
    salesDeltaPct: number | null;
    ordersDeltaPct: number | null;
    sessionsDeltaPct: number | null;
  };
  queues: {
    pendingToShip: DrilldownOrderItem[];
    returnRequests: DrilldownOrderItem[];
    rtoOrders: DrilldownOrderItem[];
    outOfStock: DrilldownStockItem[];
    lowStock: DrilldownStockItem[];
    inTransit: DrilldownOrderItem[];
  };
  fulfillmentMix: {
    total: number;
    pendingDispatch: number;
    inTransit: number;
    delivered: number;
    rtoOrCancelled: number;
  };
  trend: Array<{
    key: string;
    label: string;
    revenuePaise: number;
    orders: number;
  }>;
  topProducts: Array<{
    id: string;
    title: string;
    slug: string | null;
    thumbnail: string | null;
    colorName: string | null;
    colorHex: string | null;
    colorSecondaryHex: string | null;
    unitsSold: number;
    revenuePaise: number;
  }>;
  recentOrders: DrilldownOrderItem[];
  timestamp: string;
}

const TIMEFRAME_OPTIONS: Array<{ id: TimeframeKey; label: string; hint: string }> = [
  { id: 'today', label: 'Today (IST)', hint: 'Hourly pace since 12:00 AM IST' },
  { id: '7d', label: 'Last 7 Days', hint: 'Last 7 IST calendar days' },
  { id: '30d', label: 'Last 30 Days', hint: 'Last 30 IST calendar days' },
  { id: 'all', label: 'All Time', hint: 'Cumulative store performance' },
];

function getIstGreetingAndDate(now = new Date()): { greeting: string; dateStr: string } {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false,
  }).format(now);
  const hour = parseInt(hourStr, 10) || 0;
  const greeting =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const dateStr = now.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return { greeting, dateStr };
}

function formatRs(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
}

function formatShortAge(iso: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function DeltaBadge({ delta }: { delta: number | null }) {
  if (delta === null) return null;
  const cls =
    delta > 0 ? styles.deltaUp : delta < 0 ? styles.deltaDown : styles.deltaFlat;
  const sign = delta > 0 ? '+' : '';
  return (
    <span className={`${styles.deltaPill} ${cls}`}>
      {sign}
      {delta}%
    </span>
  );
}

function SalesTrendChart({
  data,
}: {
  data: DashboardSummaryPayload['trend'];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const totalRevenue = useMemo(
    () => data.reduce((sum, d) => sum + d.revenuePaise, 0),
    [data],
  );
  const maxRev = useMemo(
    () => Math.max(1, ...data.map((d) => d.revenuePaise)),
    [data],
  );

  const activeIndex =
    hoverIdx !== null && data[hoverIdx] ? hoverIdx : data.length > 0 ? data.length - 1 : -1;
  const activePoint = activeIndex >= 0 ? data[activeIndex] : null;

  if (data.length === 0) {
    return <div className={styles.emptyState}>No sales trend data in this period.</div>;
  }

  const width = 580;
  const height = 205;
  const padLeft = 10;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const slotW = plotW / Math.max(1, data.length);
  const barW = Math.max(5, Math.min(28, slotW * 0.56));
  const labelStride = Math.max(1, Math.ceil(data.length / 7));

  return (
    <div>
      {totalRevenue === 0 ? (
        <p className={styles.chartEmptyNote}>
          No completed sales in this window yet — bars update live as orders arrive.
        </p>
      ) : (
        activePoint && (
          <div className={styles.chartTooltip}>
            <span>
              Window: <strong>{activePoint.label}</strong>
            </span>
            <span>
              Revenue: <strong>{formatRs(activePoint.revenuePaise)}</strong> · Orders:{' '}
              <strong>{activePoint.orders}</strong>
            </span>
          </div>
        )
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={styles.chartSvg}
        onMouseLeave={() => setHoverIdx(null)}
        aria-label="Sales trend chart"
      >
        {[0, 0.5, 1].map((frac) => {
          const y = padTop + plotH * (1 - frac);
          return (
            <line
              key={frac}
              x1={padLeft}
              x2={width - padRight}
              y1={y}
              y2={y}
              stroke="#e2e8f0"
              strokeWidth="1"
              strokeDasharray={frac === 0 ? undefined : '3 3'}
            />
          );
        })}

        {data.map((point, idx) => {
          const cx = padLeft + idx * slotW + slotW / 2;
          const barH =
            point.revenuePaise > 0
              ? Math.max(5, (point.revenuePaise / maxRev) * plotH)
              : 3;
          const x = cx - barW / 2;
          const y = padTop + plotH - barH;
          const isHighlighted = idx === hoverIdx;
          const showLabel =
            idx === 0 || idx === data.length - 1 || idx % labelStride === 0;

          return (
            <g
              key={point.key}
              onMouseEnter={() => setHoverIdx(idx)}
              style={{ cursor: 'pointer' }}
            >
              <rect
                x={padLeft + idx * slotW}
                y={padTop}
                width={slotW}
                height={plotH}
                fill="transparent"
              />
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={3}
                fill={
                  point.revenuePaise === 0
                    ? '#dbeafe'
                    : isHighlighted
                      ? '#1d4ed8'
                      : '#2563eb'
                }
              />
              {showLabel && (
                <text
                  x={cx}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#64748b"
                >
                  {point.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function AdminDashboardPage() {
  const [range, setRange] = useState<TimeframeKey>('today');
  const [data, setData] = useState<DashboardSummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeQueue, setActiveQueue] = useState<QueueKey | null>(null);
  const [istClock, setIstClock] = useState(() => getIstGreetingAndDate());
  const realtimeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setIstClock(getIstGreetingAndDate());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const fetchSummary = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const res = await fetch(`/api/admin/dashboard/summary?range=${range}`, {
          cache: 'no-store',
          credentials: 'include',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          throw new Error(json?.error || `Failed to load dashboard (${res.status})`);
        }
        setData(json as DashboardSummaryPayload);
        setError(null);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard summary');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [range],
  );

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    const onNewOrder = () => {
      if (realtimeTimer.current) clearTimeout(realtimeTimer.current);
      realtimeTimer.current = setTimeout(() => {
        fetchSummary();
      }, 800);
    };
    window.addEventListener(ADMIN_ORDER_CREATED_EVENT, onNewOrder);
    return () => {
      window.removeEventListener(ADMIN_ORDER_CREATED_EVENT, onNewOrder);
      if (realtimeTimer.current) clearTimeout(realtimeTimer.current);
    };
  }, [fetchSummary]);

  if (loading && !data) {
    return (
      <div className={styles.page} data-dashboard-page="true">
        <div className={styles.loadingBox}>Loading Store Command Center...</div>
      </div>
    );
  }

  const adminName = data?.adminName || 'Admin';
  const kpis = data?.kpis || {
    totalSalesPaise: 0,
    ordersCount: 0,
    aovPaise: 0,
    humanSessions: 0,
    conversionRate: 0,
    visitorsRightNow: 0,
    prepaidOrders: 0,
    prepaidSalesPaise: 0,
    codOrders: 0,
    codSalesPaise: 0,
    prepaidSharePct: 0,
    pendingCodPaise: 0,
    salesDeltaPct: null,
    ordersDeltaPct: null,
    sessionsDeltaPct: null,
  };

  const queues = data?.queues || {
    pendingToShip: [],
    returnRequests: [],
    rtoOrders: [],
    outOfStock: [],
    lowStock: [],
    inTransit: [],
  };

  const mix = data?.fulfillmentMix || {
    total: 0,
    pendingDispatch: 0,
    inTransit: 0,
    delivered: 0,
    rtoOrCancelled: 0,
  };

  const activeRangeMeta =
    TIMEFRAME_OPTIONS.find((opt) => opt.id === range) || TIMEFRAME_OPTIONS[0];

  const queueCards: Array<{
    key: QueueKey;
    title: string;
    count: number;
    caption: string;
    activeCardCls: string;
    activeBadgeCls: string;
    Icon: typeof Clock;
  }> = [
    {
      key: 'pendingToShip',
      title: 'Pending to Ship',
      count: queues.pendingToShip.length,
      caption: 'Awaiting dispatch',
      activeCardCls: styles.queueAmber,
      activeBadgeCls: styles.badgeAmber,
      Icon: Clock,
    },
    {
      key: 'returnRequests',
      title: 'Return / Exchange',
      count: queues.returnRequests.length,
      caption: 'Open customer cases',
      activeCardCls: styles.queueOrange,
      activeBadgeCls: styles.badgeOrange,
      Icon: RotateCcw,
    },
    {
      key: 'rtoOrders',
      title: 'RTO & Delivery Issues',
      count: queues.rtoOrders.length,
      caption: 'Exceptions & returns',
      activeCardCls: styles.queueRose,
      activeBadgeCls: styles.badgeRose,
      Icon: AlertTriangle,
    },
    {
      key: 'outOfStock',
      title: 'Out of Stock',
      count: queues.outOfStock.length,
      caption: 'Zero-unit SKUs or sizes',
      activeCardCls: styles.queueRose,
      activeBadgeCls: styles.badgeRose,
      Icon: PackageX,
    },
    {
      key: 'lowStock',
      title: 'Low Stock',
      count: queues.lowStock.length,
      caption: 'Sizes with 1–3 units',
      activeCardCls: styles.queueAmber,
      activeBadgeCls: styles.badgeAmber,
      Icon: AlertCircle,
    },
    {
      key: 'inTransit',
      title: 'In Transit',
      count: queues.inTransit.length,
      caption: 'Active courier parcels',
      activeCardCls: styles.queueSky,
      activeBadgeCls: styles.badgeSky,
      Icon: Truck,
    },
  ];

  const modalOrders =
    activeQueue && activeQueue !== 'outOfStock' && activeQueue !== 'lowStock'
      ? queues[activeQueue]
      : [];
  const modalStock =
    activeQueue === 'outOfStock' || activeQueue === 'lowStock' ? queues[activeQueue] : [];

  const pctShare = (n: number, denom: number) =>
    denom > 0 ? Math.round((n / denom) * 100) : 0;

  return (
    <div className={styles.page} data-dashboard-page="true">
      {/* Signature Navy & Gold Personalized Hero Banner + Timeframe Toolbar */}
      <header className={styles.heroWrap}>
        <div className={styles.heroBanner}>
          <div className={styles.heroLeft}>
            <p className={styles.heroEyebrow}>KickoffPro · Store Command Center</p>
            <h1 className={styles.heroTitle}>
              {istClock.greeting}, {adminName}
            </h1>
            <p className={styles.heroSubtitle}>
              {istClock.dateStr} · Here&apos;s what&apos;s happening on KickoffPro today
            </p>
          </div>

          <div className={styles.heroActions}>
            <Link href="/admin/analytics" className={styles.liveLinkPill}>
              <span className={styles.liveDot} />
              <span>{kpis.visitorsRightNow} live now</span>
            </Link>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => fetchSummary(true)}
              className={styles.btnHeroOutline}
            >
              <RefreshCw size={13} />
              {refreshing ? 'Refreshing' : 'Refresh'}
            </button>

            <Link href="/admin/products/new" className={styles.btnGoldPrimary}>
              <Plus size={14} />
              Add Product
            </Link>

            <Link href="/admin/orders" className={styles.btnHeroOutline}>
              <ShoppingCart size={13} />
              Orders
            </Link>

            <Link href="/admin/broadcasts" className={styles.btnHeroOutline}>
              <Megaphone size={13} />
              Broadcast
            </Link>
          </div>
        </div>

        <div className={styles.toolbarRow}>
          <div className={styles.segmented}>
            {TIMEFRAME_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`${styles.segmentBtn} ${
                  range === opt.id ? styles.segmentBtnActive : ''
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className={styles.rangeHint}>{activeRangeMeta.hint}</span>
        </div>
      </header>

      {/* Error Banner */}
      {error && (
        <div className={styles.errorBanner}>
          <span>
            <strong>Dashboard Error:</strong> {error}
          </span>
          <button type="button" onClick={() => fetchSummary(true)} className={styles.btnSecondary}>
            Retry
          </button>
        </div>
      )}

      {/* Top KPI Strip (5 Color-Coded Metric Cards) */}
      <section className={styles.kpiGrid}>
        <div className={`${styles.kpiCard} ${styles.kpiCardSales}`}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Total Sales</span>
            <span className={`${styles.kpiIconChip} ${styles.chipEmerald}`}>
              <TrendingUp size={15} />
            </span>
          </div>
          <div className={styles.kpiValueRow}>
            <span className={styles.kpiValue}>{formatRs(kpis.totalSalesPaise)}</span>
            <DeltaBadge delta={kpis.salesDeltaPct} />
          </div>
          <div className={styles.kpiSub}>Realized revenue</div>
        </div>

        <div className={`${styles.kpiCard} ${styles.kpiCardOrders}`}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Orders</span>
            <span className={`${styles.kpiIconChip} ${styles.chipBlue}`}>
              <ShoppingBag size={15} />
            </span>
          </div>
          <div className={styles.kpiValueRow}>
            <span className={styles.kpiValue}>{kpis.ordersCount}</span>
            <DeltaBadge delta={kpis.ordersDeltaPct} />
          </div>
          <div className={styles.kpiSub}>AOV {formatRs(kpis.aovPaise)}</div>
        </div>

        <div className={`${styles.kpiCard} ${styles.kpiCardSessions}`}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Human Sessions</span>
            <span className={`${styles.kpiIconChip} ${styles.chipViolet}`}>
              <Activity size={15} />
            </span>
          </div>
          <div className={styles.kpiValueRow}>
            <span className={styles.kpiValue}>{kpis.humanSessions}</span>
            <DeltaBadge delta={kpis.sessionsDeltaPct} />
          </div>
          <div className={styles.kpiSub}>Verified human visits</div>
        </div>

        <div className={`${styles.kpiCard} ${styles.kpiCardConversion}`}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Conversion Rate</span>
            <span className={`${styles.kpiIconChip} ${styles.chipAmber}`}>
              <Layers size={15} />
            </span>
          </div>
          <div className={styles.kpiValueRow}>
            <span className={styles.kpiValue}>{kpis.conversionRate.toFixed(2)}%</span>
          </div>
          <div className={styles.kpiSub}>Orders / sessions</div>
        </div>

        <div className={`${styles.kpiCard} ${styles.kpiCardPrepaid}`}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Prepaid vs COD</span>
            <span className={`${styles.kpiIconChip} ${styles.chipTeal}`}>
              <Banknote size={15} />
            </span>
          </div>
          <div className={styles.kpiValueRow}>
            <span className={styles.kpiValue}>{kpis.prepaidSharePct}% Prepaid</span>
          </div>
          <div className={styles.kpiSub}>{formatRs(kpis.pendingCodPaise)} COD unsettled</div>
        </div>
      </section>

      {/* Needs Attention & Live Operations Grid (6 Interactive Cards) */}
      <section className={styles.sectionWrap}>
        <div className={styles.sectionTop}>
          <h2 className={styles.sectionTitle}>Needs Attention &amp; Live Operations</h2>
          <span className={styles.sectionSub}>Click any queue to inspect &amp; act</span>
        </div>

        <div className={styles.queueGrid}>
          {queueCards.map((q) => {
            const isClear = q.count === 0;
            const CardIcon = isClear ? CheckCircle2 : q.Icon;

            return (
              <button
                key={q.key}
                type="button"
                onClick={() => setActiveQueue(q.key)}
                className={`${styles.queueCard} ${
                  isClear ? styles.queueClear : q.activeCardCls
                }`}
              >
                <div className={styles.queueMainRow}>
                  <span
                    className={`${styles.queueIconBadge} ${
                      isClear ? styles.badgeClear : q.activeBadgeCls
                    }`}
                  >
                    <CardIcon size={17} />
                  </span>

                  <div className={styles.queueTitleBlock}>
                    <div className={styles.queueTitle}>{q.title}</div>
                    <div className={styles.queueCount}>{q.count}</div>
                  </div>
                </div>

                <div className={styles.queueFoot}>
                  {isClear ? (
                    <span className={styles.clearStatusPill}>All clear</span>
                  ) : (
                    <span>{q.caption}</span>
                  )}
                  <span className={styles.queueCta}>
                    View details
                    <ChevronRight size={13} />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Paired Row 1: Sales Trend + Cashflow & Fulfillment Mix */}
      <div className={styles.pairedTrendRow}>
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Sales &amp; Orders Trend</h2>
            <span className={styles.sectionSub}>{activeRangeMeta.label}</span>
          </div>
          <SalesTrendChart data={data?.trend || []} />
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Cashflow &amp; Fulfillment Mix</h2>
            <span className={styles.sectionSub}>{kpis.ordersCount} realized orders</span>
          </div>

          <div className={styles.splitBar}>
            <div
              className={styles.splitPrepaid}
              style={{
                width: `${kpis.ordersCount > 0 ? kpis.prepaidSharePct : 50}%`,
              }}
            />
            <div
              className={styles.splitCod}
              style={{
                width: `${kpis.ordersCount > 0 ? 100 - kpis.prepaidSharePct : 50}%`,
              }}
            />
          </div>

          <div className={styles.splitSummaryRow}>
            <div className={styles.splitStatBox}>
              <div className={styles.splitStatLabel}>
                <span className={styles.splitDotEmerald} />
                Prepaid
              </div>
              <div className={styles.splitStatVal}>{formatRs(kpis.prepaidSalesPaise)}</div>
              <div className={styles.splitStatSub}>{kpis.prepaidOrders} orders</div>
            </div>

            <div className={styles.splitStatBox}>
              <div className={styles.splitStatLabel}>
                <span className={styles.splitDotAmber} />
                COD
              </div>
              <div className={styles.splitStatVal}>{formatRs(kpis.codSalesPaise)}</div>
              <div className={styles.splitStatSub}>
                {kpis.codOrders} orders ({formatRs(kpis.pendingCodPaise)} unsettled)
              </div>
            </div>
          </div>

          <h3 className={styles.funnelHeading}>Fulfillment Funnel</h3>
          <div className={styles.funnelList}>
            {(
              [
                ['Pending Dispatch', mix.pendingDispatch, styles.barAmber],
                ['In Transit', mix.inTransit, styles.barBlue],
                ['Delivered', mix.delivered, styles.barEmerald],
                ['RTO / Cancelled', mix.rtoOrCancelled, styles.barRose],
              ] as Array<[string, number, string]>
            ).map(([label, count, barCls]) => {
              const pct = pctShare(count, mix.total);
              return (
                <div key={label}>
                  <div className={styles.funnelRowTop}>
                    <span>{label}</span>
                    <span>
                      <strong>{count}</strong> ({pct}%)
                    </span>
                  </div>
                  <div className={styles.barTrack}>
                    <div className={barCls} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Paired Row 2: Top Selling Products + Recent Orders */}
      <div className={styles.pairedBottomRow}>
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Top Selling Products</h2>
            <Link href="/admin/products" className={styles.cardLink}>
              Catalog
              <ArrowRight size={13} />
            </Link>
          </div>

          {data?.topProducts && data.topProducts.length > 0 ? (
            <div className={styles.listStack}>
              {data.topProducts.map((prod) => (
                <Link
                  key={prod.id}
                  href={`/admin/products/${prod.id}/edit`}
                  className={styles.itemRow}
                >
                  <div className={styles.itemLeft}>
                    <div className={styles.thumb}>
                      {prod.thumbnail ? (
                        <img
                          src={prod.thumbnail}
                          alt={prod.title}
                          className={styles.thumbImg}
                          loading="lazy"
                        />
                      ) : (
                        <ImageIcon size={16} />
                      )}
                    </div>
                    <div className={styles.rowText}>
                      <span className={styles.rowPrimaryTitle}>{prod.title}</span>
                      <div className={styles.rowSubMeta}>
                        {(prod.colorHex || prod.colorName) && (
                          <>
                            <span
                              className={styles.swatchDot}
                              style={{
                                background: prod.colorHex
                                  ? getSwatchBackground(prod.colorHex, prod.colorSecondaryHex)
                                  : '#e2e8f0',
                              }}
                            />
                            <span>{prod.colorName || prod.colorHex}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className={styles.rowRight}>
                    <div className={styles.rowPrice}>{formatRs(prod.revenuePaise)}</div>
                    <div className={styles.rowRightSub}>{prod.unitsSold} sold</div>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className={styles.emptyState}>
              No product sales recorded in this timeframe.
            </div>
          )}
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Recent Orders</h2>
            <Link href="/admin/orders" className={styles.cardLink}>
              View All Orders
              <ArrowRight size={13} />
            </Link>
          </div>

          {data?.recentOrders && data.recentOrders.length > 0 ? (
            <div className={styles.listStack}>
              {data.recentOrders.map((ord) => (
                <Link
                  key={ord.id}
                  href={`/admin/orders/${ord.id}`}
                  className={styles.itemRow}
                >
                  <div className={styles.itemLeft}>
                    <div className={styles.thumb}>
                      {ord.primaryProduct.thumbnail ? (
                        <img
                          src={ord.primaryProduct.thumbnail}
                          alt={ord.primaryProduct.title}
                          className={styles.thumbImg}
                          loading="lazy"
                        />
                      ) : (
                        <Package size={16} />
                      )}
                    </div>
                    <div className={styles.rowText}>
                      <span className={styles.rowPrimaryTitle}>
                        #{ord.orderNumber} · {ord.customerName}
                      </span>
                      <div className={styles.rowSubMeta}>
                        {ord.city && <span>{ord.city}</span>}
                        <span
                          className={`${styles.payPill} ${
                            ord.paymentMethod === 'COD' ? styles.payCod : styles.payPrepaid
                          }`}
                        >
                          {ord.paymentMethod}
                        </span>
                        <span className={styles.statusPill}>{ord.status}</span>
                      </div>
                    </div>
                  </div>

                  <div className={styles.rowRight}>
                    <div className={styles.rowPrice}>{formatRs(ord.totalPaise)}</div>
                    <div className={styles.rowRightSub}>{formatShortAge(ord.createdAt)}</div>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className={styles.emptyState}>No recent orders yet.</div>
          )}
        </section>
      </div>

      {/* In-Screen Drilldown Modal for All 6 Operational Queues */}
      <DashboardDrilldownModal
        activeQueue={activeQueue}
        ordersList={modalOrders}
        stockList={modalStock}
        onClose={() => setActiveQueue(null)}
      />
    </div>
  );
}
