'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  CheckCircle2,
  Eye,
  Globe,
  Laptop,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  ShoppingBag,
  Smartphone,
  Tablet,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { formatPaise } from '@/lib/format';
import { ANALYTICS_EXCLUDE_KEY } from '@/components/tracking/LiveHeartbeat';
import styles from './analytics.module.css';

type TimeframeKey = '10m' | 'today' | '24h' | '7d';
type FunnelViewKey = 'timeframe' | 'live10m';

interface FunnelSnapshot {
  sessions: number;
  addedToCart: number;
  reachedCheckout: number;
  purchased: number;
}

interface LiveAnalyticsPayload {
  range: TimeframeKey;
  kpis: {
    visitorsRightNow: number;
    sessions: number;
    mobilePct: number;
    orders: number;
    totalSalesPaise: number;
    aovPaise: number;
    conversionRatePct: number;
    activeCartsCount: number;
    activeCartsTotalPaise: number;
  };
  funnel: {
    timeframe: FunnelSnapshot;
    live10m: FunnelSnapshot;
  };
  locations: Array<{
    country: string;
    state: string;
    city: string;
    sessions: number;
    barPct: number;
  }>;
  trafficSources: Array<{
    source: string;
    sessions: number;
    sharePct: number;
  }>;
  devices: Array<{
    device: string;
    sessions: number;
    pct: number;
  }>;
  activePagesNow: Array<{
    path: string;
    productName: string | null;
    visitors: number;
  }>;
  topProducts: Array<{
    slug: string;
    path: string;
    productName: string;
    views: number;
    addToCarts: number;
  }>;
  activityStream: Array<{
    id: string;
    action: 'page_view' | 'add_to_cart' | 'checkout' | 'ordered';
    location: string;
    deviceType: string;
    path: string;
    productName: string | null;
    source: string;
    timestamp: string;
  }>;
  botPingsBlocked: number;
  timestamp: string;
}

const TIMEFRAME_OPTIONS: Array<{ id: TimeframeKey; label: string; summary: string }> = [
  { id: '10m', label: 'Live (10 min)', summary: 'Showing live activity from the last 10 minutes' },
  { id: 'today', label: 'Today (IST)', summary: 'Showing activity since 12:00 AM IST today' },
  { id: '24h', label: 'Last 24h', summary: 'Showing rolling 24-hour window' },
  { id: '7d', label: 'Last 7 Days', summary: 'Showing last 7 IST days' },
];

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

function formatRelativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 15) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 48) return `${diffHour}h ago`;
  return `${Math.floor(diffHour / 24)}d ago`;
}

function pctOf(numerator: number, denominator: number): string {
  if (!denominator || denominator <= 0) return '0.0%';
  return `${Math.min(100, (numerator / denominator) * 100).toFixed(1)}%`;
}

function barWidthPct(numerator: number, denominator: number): number {
  if (!denominator || denominator <= 0) return 0;
  return Math.min(100, Math.round((numerator / denominator) * 100));
}

function DeviceIcon({ device }: { device: string }) {
  const lower = device.toLowerCase();
  if (lower === 'mobile') return <Smartphone size={13} color="#64748b" />;
  if (lower === 'tablet') return <Tablet size={13} color="#64748b" />;
  return <Laptop size={13} color="#64748b" />;
}

function ActionBadge({ action }: { action: 'page_view' | 'add_to_cart' | 'checkout' | 'ordered' }) {
  if (action === 'add_to_cart') {
    return <span className={`${styles.actionBadge} ${styles.actionCart}`}>Added to Cart</span>;
  }
  if (action === 'checkout') {
    return <span className={`${styles.actionBadge} ${styles.actionCheckout}`}>Checkout</span>;
  }
  if (action === 'ordered') {
    return <span className={`${styles.actionBadge} ${styles.actionOrdered}`}>Ordered</span>;
  }
  return <span className={`${styles.actionBadge} ${styles.actionViewing}`}>Viewing</span>;
}

export default function AdminLiveAnalyticsPage() {
  const [range, setRange] = useState<TimeframeKey>('10m');
  const [funnelView, setFunnelView] = useState<FunnelViewKey>('timeframe');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [browserExcluded, setBrowserExcluded] = useState(false);

  const [data, setData] = useState<LiveAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [purging, setPurging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      setBrowserExcluded(window.localStorage.getItem(ANALYTICS_EXCLUDE_KEY) === '1');
    } catch {}
  }, []);

  const fetchAnalytics = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const res = await fetch(`/api/admin/analytics/live?range=${range}`, {
          cache: 'no-store',
          credentials: 'include',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          throw new Error(json?.error || `Failed to load analytics (${res.status})`);
        }
        setData(json as LiveAnalyticsPayload);
        setError(null);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to load live analytics';
        setError(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [range],
  );

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      fetchAnalytics();
    }, 15000);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchAnalytics]);

  function handleToggleExcludeBrowser() {
    const next = !browserExcluded;
    setBrowserExcluded(next);
    try {
      if (next) {
        window.localStorage.setItem(ANALYTICS_EXCLUDE_KEY, '1');
      } else {
        window.localStorage.removeItem(ANALYTICS_EXCLUDE_KEY);
      }
      setNotice(
        next
          ? 'This browser is now excluded from storefront live analytics.'
          : 'This browser will now be tracked on storefront pages.',
      );
    } catch {}
  }

  async function handlePurgeBots() {
    setPurging(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/analytics/live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'purge_bots' }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to purge bot records');
      }
      setNotice(json.message || 'Purged blocked bot records.');
      await fetchAnalytics(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Purge failed';
      setError(msg);
    } finally {
      setPurging(false);
    }
  }

  if (loading && !data) {
    return (
      <div className={styles.page}>
        <div className={styles.loadingBox}>Loading live storefront analytics...</div>
      </div>
    );
  }

  const kpis = data?.kpis || {
    visitorsRightNow: 0,
    sessions: 0,
    mobilePct: 0,
    orders: 0,
    totalSalesPaise: 0,
    aovPaise: 0,
    conversionRatePct: 0,
    activeCartsCount: 0,
    activeCartsTotalPaise: 0,
  };

  const activeRangeOption =
    TIMEFRAME_OPTIONS.find((opt) => opt.id === range) || TIMEFRAME_OPTIONS[0];

  const effectiveFunnel =
    range === '10m' || funnelView === 'live10m'
      ? data?.funnel.live10m || { sessions: 0, addedToCart: 0, reachedCheckout: 0, purchased: 0 }
      : data?.funnel.timeframe || { sessions: 0, addedToCart: 0, reachedCheckout: 0, purchased: 0 };

  const mobileDevice = data?.devices.find((d) => d.device === 'Mobile') || {
    device: 'Mobile',
    sessions: 0,
    pct: 0,
  };
  const desktopDevice = data?.devices.find((d) => d.device === 'Desktop') || {
    device: 'Desktop',
    sessions: 0,
    pct: 0,
  };
  const tabletDevice = data?.devices.find((d) => d.device === 'Tablet') || {
    device: 'Tablet',
    sessions: 0,
    pct: 0,
  };

  return (
    <div className={styles.page}>
      {/* Two-Tier Header Bar */}
      <header className={styles.headerWrap}>
        <div className={styles.headerTop}>
          <div>
            <p className={styles.eyebrow}>KickoffPro · Storefront Intelligence</p>
            <h1 className={styles.title}>Live Analytics</h1>
            <p className={styles.subtitle}>
              Real-time human storefront activity, conversion velocity, and traffic intelligence (IST).
            </p>
          </div>

          <div className={styles.headerActions}>
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={styles.livePill}
              title={autoRefresh ? 'Pause 15s auto-refresh' : 'Resume 15s auto-refresh'}
            >
              <span className={autoRefresh ? styles.liveDot : styles.pausedDot} />
              <span>{autoRefresh ? 'Live · 15s' : 'Paused'}</span>
              {autoRefresh ? (
                <Pause size={12} color="#64748b" />
              ) : (
                <Play size={12} color="#64748b" />
              )}
            </button>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => fetchAnalytics(true)}
              className={styles.btnSecondary}
            >
              <RefreshCw size={13} />
              {refreshing ? 'Refreshing' : 'Refresh'}
            </button>

            <button
              type="button"
              onClick={handleToggleExcludeBrowser}
              className={`${styles.btnSecondary} ${
                browserExcluded ? styles.btnToggleActive : ''
              }`}
              title="Prevent your own storefront visits on this browser from counting in analytics"
            >
              <Ban size={13} />
              {browserExcluded ? 'Browser Excluded' : 'Exclude Browser'}
            </button>
          </div>
        </div>

        <div className={styles.toolbarRow}>
          <div className={styles.segmented}>
            {TIMEFRAME_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setRange(opt.id);
                  setFunnelView('timeframe');
                }}
                className={`${styles.segmentBtn} ${
                  range === opt.id ? styles.segmentBtnActive : ''
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className={styles.rangeHint}>{activeRangeOption.summary}</span>
        </div>
      </header>

      {/* Banners */}
      {error && (
        <div className={`${styles.banner} ${styles.bannerError}`}>
          <span>
            <strong>Analytics Error:</strong> {error}
          </span>
          <button type="button" onClick={() => fetchAnalytics(true)} className={styles.btnSecondary}>
            Retry
          </button>
        </div>
      )}

      {notice && (
        <div className={`${styles.banner} ${styles.bannerInfo}`}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <CheckCircle2 size={15} />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className={styles.btnInlineAction}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top KPI Strip (5 Aligned Metric Cards) */}
      <section className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Visitors Now</span>
            <span className={styles.liveDot} />
          </div>
          <div className={styles.kpiValue}>{kpis.visitorsRightNow}</div>
          <div className={styles.kpiSub}>
            {kpis.activeCartsCount > 0
              ? `${plural(kpis.activeCartsCount, 'active cart')} (${formatPaise(kpis.activeCartsTotalPaise)})`
              : 'Active in last 5 min'}
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Sessions</span>
            <Smartphone size={14} color="#64748b" />
          </div>
          <div className={styles.kpiValue}>{kpis.sessions}</div>
          <div className={styles.kpiSub}>{kpis.mobilePct}% Mobile traffic</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Orders</span>
            <ShoppingBag size={14} color="#64748b" />
          </div>
          <div className={styles.kpiValue}>{kpis.orders}</div>
          <div className={styles.kpiSub}>Paid &amp; confirmed COD</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Total Sales</span>
            <TrendingUp size={14} color="#64748b" />
          </div>
          <div className={styles.kpiValue}>{formatPaise(kpis.totalSalesPaise)}</div>
          <div className={styles.kpiSub}>AOV {formatPaise(kpis.aovPaise)}</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Conversion</span>
            <Activity size={14} color="#64748b" />
          </div>
          <div className={styles.kpiValue}>{kpis.conversionRatePct.toFixed(2)}%</div>
          <div className={styles.kpiSub}>Orders / human sessions</div>
        </div>
      </section>

      {/* Conversion Funnel Card (Full Width, Uniform Step Baselines) */}
      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <h2 className={styles.cardTitle}>Conversion Funnel</h2>
            <span className={styles.cardSub}>
              {range === '10m' || funnelView === 'live10m'
                ? 'Last 10 minutes'
                : activeRangeOption.label}
            </span>
          </div>

          {range !== '10m' && (
            <div className={styles.segmented}>
              <button
                type="button"
                onClick={() => setFunnelView('timeframe')}
                className={`${styles.segmentBtn} ${
                  funnelView === 'timeframe' ? styles.segmentBtnActive : ''
                }`}
              >
                {activeRangeOption.label}
              </button>
              <button
                type="button"
                onClick={() => setFunnelView('live10m')}
                className={`${styles.segmentBtn} ${
                  funnelView === 'live10m' ? styles.segmentBtnActive : ''
                }`}
              >
                Live (10 min)
              </button>
            </div>
          )}
        </div>

        <div className={styles.funnelGrid}>
          <div className={styles.funnelStep}>
            <div className={styles.funnelStepTop}>
              <span className={styles.funnelStepLabel}>1. Sessions</span>
              <span className={styles.funnelRateBadge}>100.0%</span>
            </div>
            <div className={styles.funnelMid}>
              <span className={styles.funnelCount}>{effectiveFunnel.sessions}</span>
              <span className={styles.funnelCaption}>Total entry</span>
            </div>
            <div className={styles.barTrack}>
              <div
                className={styles.barFill}
                style={{ width: effectiveFunnel.sessions > 0 ? '100%' : '0%' }}
              />
            </div>
          </div>

          <div className={styles.funnelStep}>
            <div className={styles.funnelStepTop}>
              <span className={styles.funnelStepLabel}>2. Added to Cart</span>
              <span className={styles.funnelRateBadge}>
                {pctOf(effectiveFunnel.addedToCart, effectiveFunnel.sessions)}
              </span>
            </div>
            <div className={styles.funnelMid}>
              <span className={styles.funnelCount}>{effectiveFunnel.addedToCart}</span>
              <span className={styles.funnelCaption}>Cart rate</span>
            </div>
            <div className={styles.barTrack}>
              <div
                className={styles.barFill}
                style={{
                  width: `${barWidthPct(effectiveFunnel.addedToCart, effectiveFunnel.sessions)}%`,
                }}
              />
            </div>
          </div>

          <div className={styles.funnelStep}>
            <div className={styles.funnelStepTop}>
              <span className={styles.funnelStepLabel}>3. Checkout</span>
              <span className={styles.funnelRateBadge}>
                {pctOf(effectiveFunnel.reachedCheckout, effectiveFunnel.sessions)}
              </span>
            </div>
            <div className={styles.funnelMid}>
              <span className={styles.funnelCount}>{effectiveFunnel.reachedCheckout}</span>
              <span className={styles.funnelCaption}>Checkout rate</span>
            </div>
            <div className={styles.barTrack}>
              <div
                className={styles.barFill}
                style={{
                  width: `${barWidthPct(
                    effectiveFunnel.reachedCheckout,
                    effectiveFunnel.sessions,
                  )}%`,
                }}
              />
            </div>
          </div>

          <div className={styles.funnelStep}>
            <div className={styles.funnelStepTop}>
              <span className={styles.funnelStepLabel}>4. Purchased</span>
              <span className={styles.funnelRateBadge}>
                {pctOf(effectiveFunnel.purchased, effectiveFunnel.sessions)}
              </span>
            </div>
            <div className={styles.funnelMid}>
              <span className={styles.funnelCount}>{effectiveFunnel.purchased}</span>
              <span className={styles.funnelCaption}>Buy rate</span>
            </div>
            <div className={styles.barTrack}>
              <div
                className={styles.barFill}
                style={{
                  width: `${barWidthPct(effectiveFunnel.purchased, effectiveFunnel.sessions)}%`,
                }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Row 1 (Paired Symmetrical Cards): Active Pages | Top Viewed Products */}
      <div className={styles.pairedGrid}>
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <Eye size={15} color="#0f172a" />
              <h2 className={styles.cardTitle}>Pages Active Right Now</h2>
            </div>
            <span className={styles.cardSub}>Last 5 min</span>
          </div>

          <div className={styles.cardBodyGrow}>
            {data?.activePagesNow && data.activePagesNow.length > 0 ? (
              <div className={styles.listRows}>
                {data.activePagesNow.map((page) => (
                  <div key={page.path} className={styles.listRowTop}>
                    <div style={{ minWidth: 0 }}>
                      <div className={styles.listPrimary}>{page.productName || page.path}</div>
                      {page.productName && (
                        <div className={styles.listSecondary}>{page.path}</div>
                      )}
                    </div>
                    <span className={styles.listMetric}>
                      {plural(page.visitors, 'visitor')}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className={styles.emptyState}>No active shoppers right now</div>
            )}
          </div>
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <ShoppingBag size={15} color="#0f172a" />
              <h2 className={styles.cardTitle}>Top Viewed Products</h2>
            </div>
            <span className={styles.cardSub}>Views &amp; Add-to-Carts</span>
          </div>

          <div className={styles.cardBodyGrow}>
            {data?.topProducts && data.topProducts.length > 0 ? (
              <div className={styles.listRows}>
                {data.topProducts.map((prod) => (
                  <div key={prod.slug} className={styles.listRowTop}>
                    <div style={{ minWidth: 0 }}>
                      <div className={styles.listPrimary}>{prod.productName}</div>
                      <div className={styles.listSecondary}>{prod.path}</div>
                    </div>
                    <div className={styles.productRowMeta}>
                      <span className={styles.listMetric}>{plural(prod.views, 'view')}</span>
                      <span className={styles.listMetricSub}>{prod.addToCarts} ATC</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={styles.emptyState}>
                No product views recorded in this timeframe yet.
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Row 2 (Paired Symmetrical Cards): Top Locations | Traffic Sources */}
      <div className={styles.pairedGrid}>
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <MapPin size={15} color="#0f172a" />
              <h2 className={styles.cardTitle}>Top Locations (Real Visitors)</h2>
            </div>
            <span className={styles.cardSub}>{plural(kpis.sessions, 'human session')}</span>
          </div>

          <div className={styles.cardBodyGrow}>
            {data?.locations && data.locations.length > 0 ? (
              <div className={styles.listRows}>
                {data.locations.map((loc, idx) => (
                  <div
                    key={`${loc.country}-${loc.state}-${loc.city}-${idx}`}
                    className={styles.listRow}
                  >
                    <div className={styles.listRowTop}>
                      <span className={styles.listPrimary}>
                        {loc.city}, {loc.state}, {loc.country}
                      </span>
                      <span className={styles.listMetric}>
                        {plural(loc.sessions, 'session')}
                      </span>
                    </div>
                    <div className={styles.barTrack}>
                      <div className={styles.barFill} style={{ width: `${loc.barPct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={styles.emptyState}>
                No verified human location sessions in this timeframe.
              </div>
            )}
          </div>

          <div className={styles.cardFooter}>
            <span>{plural(data?.botPingsBlocked ?? 0, 'bot ping')} blocked</span>
            {(data?.botPingsBlocked ?? 0) > 0 && (
              <button
                type="button"
                disabled={purging}
                onClick={handlePurgeBots}
                className={styles.btnInlineAction}
              >
                <Trash2 size={11} style={{ marginRight: 4, verticalAlign: 'text-top' }} />
                {purging ? 'Purging...' : 'Purge Bot Records'}
              </button>
            )}
          </div>
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <Globe size={15} color="#0f172a" />
              <h2 className={styles.cardTitle}>Traffic Sources &amp; UTM Attribution</h2>
            </div>
            <span className={styles.cardSub}>Channel share</span>
          </div>

          <div className={styles.cardBodyGrow}>
            {data?.trafficSources && data.trafficSources.length > 0 ? (
              <div className={styles.listRows}>
                {data.trafficSources.map((src) => (
                  <div key={src.source} className={styles.listRow}>
                    <div className={styles.listRowTop}>
                      <span className={styles.listPrimary}>{src.source}</span>
                      <span className={styles.listMetric}>
                        {src.sessions} <span className={styles.listMetricSub}>({src.sharePct}%)</span>
                      </span>
                    </div>
                    <div className={styles.barTrack}>
                      <div className={styles.barFillMuted} style={{ width: `${src.sharePct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={styles.emptyState}>No referral attribution recorded yet.</div>
            )}
          </div>
        </section>
      </div>

      {/* Row 3 (Full Width Compact Strip): Device Breakdown */}
      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <Smartphone size={15} color="#0f172a" />
            <h2 className={styles.cardTitle}>Device Breakdown</h2>
          </div>
          <span className={styles.cardSub}>{plural(kpis.sessions, 'session')}</span>
        </div>

        <div className={styles.deviceMultiBar}>
          <div
            className={styles.deviceSegmentMobile}
            style={{ width: `${mobileDevice.pct}%` }}
            title={`Mobile: ${mobileDevice.pct}%`}
          />
          <div
            className={styles.deviceSegmentDesktop}
            style={{ width: `${desktopDevice.pct}%` }}
            title={`Desktop: ${desktopDevice.pct}%`}
          />
          <div
            className={styles.deviceSegmentTablet}
            style={{ width: `${tabletDevice.pct}%` }}
            title={`Tablet: ${tabletDevice.pct}%`}
          />
        </div>

        <div className={styles.deviceLegend}>
          <div className={styles.deviceItem}>
            <span className={styles.deviceItemLeft}>
              <Smartphone size={14} color="#0f172a" />
              Mobile
            </span>
            <div className={styles.deviceItemRight}>
              <span className={styles.deviceItemVal}>{mobileDevice.pct}%</span>
              <span className={styles.cardSub}>({mobileDevice.sessions})</span>
            </div>
          </div>

          <div className={styles.deviceItem}>
            <span className={styles.deviceItemLeft}>
              <Laptop size={14} color="#475569" />
              Desktop
            </span>
            <div className={styles.deviceItemRight}>
              <span className={styles.deviceItemVal}>{desktopDevice.pct}%</span>
              <span className={styles.cardSub}>({desktopDevice.sessions})</span>
            </div>
          </div>

          <div className={styles.deviceItem}>
            <span className={styles.deviceItemLeft}>
              <Tablet size={14} color="#64748b" />
              Tablet
            </span>
            <div className={styles.deviceItemRight}>
              <span className={styles.deviceItemVal}>{tabletDevice.pct}%</span>
              <span className={styles.cardSub}>({tabletDevice.sessions})</span>
            </div>
          </div>
        </div>
      </section>

      {/* Row 4 (Full Width): Real-Time Visitor Activity Stream */}
      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <Activity size={15} color="#0f172a" />
            <h2 className={styles.cardTitle}>Real-Time Visitor Activity Stream</h2>
          </div>
          <span className={styles.cardSub}>Latest 20 human events</span>
        </div>

        {data?.activityStream && data.activityStream.length > 0 ? (
          <div className={styles.streamList}>
            {data.activityStream.map((ev) => (
              <div key={ev.id} className={styles.streamRow}>
                <div>
                  <ActionBadge action={ev.action} />
                </div>
                <div className={styles.streamLocation}>
                  <DeviceIcon device={ev.deviceType} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {ev.location}
                  </span>
                </div>
                <div className={styles.listPrimary}>
                  {ev.productName ? `${ev.productName} · ` : ''}
                  <span className={styles.listSecondary}>{ev.path}</span>
                </div>
                <span className={styles.streamTime}>{formatRelativeTime(ev.timestamp)}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className={styles.emptyState}>
            Waiting for verified human storefront activity in this timeframe.
          </div>
        )}
      </section>
    </div>
  );
}
