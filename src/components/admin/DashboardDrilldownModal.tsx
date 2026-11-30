'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Image as ImageIcon,
  Search,
  X,
} from 'lucide-react';
import { getSwatchBackground } from '@/lib/catalog/colorSwatches';
import styles from './DashboardDrilldownModal.module.css';

export type QueueKey =
  | 'pendingToShip'
  | 'returnRequests'
  | 'rtoOrders'
  | 'outOfStock'
  | 'lowStock'
  | 'inTransit';

export interface DrilldownOrderItem {
  id: string;
  orderNumber: string;
  customerName: string;
  city: string;
  state: string;
  paymentMethod: 'PREPAID' | 'COD';
  paymentStatus: string;
  totalPaise: number;
  status: string;
  shipmentStatus: string | null;
  createdAt: string;
  itemCount: number;
  courierName: string | null;
  awb: string | null;
  returnReason: string | null;
  rtoReason: string | null;
  primaryProduct: {
    productId: string | null;
    title: string;
    slug: string | null;
    thumbnail: string | null;
    colorName: string | null;
    colorHex: string | null;
    colorSecondaryHex: string | null;
    size: string | null;
    quantity: number;
  };
}

export interface DrilldownStockItem {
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
}

interface DashboardDrilldownModalProps {
  activeQueue: QueueKey | null;
  ordersList: DrilldownOrderItem[];
  stockList: DrilldownStockItem[];
  onClose: () => void;
}

const QUEUE_META: Record<
  QueueKey,
  {
    title: string;
    subtitle: string;
    emptyTitle: string;
    emptySub: string;
    footerLabel: string;
    footerHref: string;
  }
> = {
  pendingToShip: {
    title: 'Pending to Ship',
    subtitle: 'Confirmed and COD orders awaiting packing & AWB dispatch.',
    emptyTitle: 'All caught up — no pending shipments right now.',
    emptySub: 'Every confirmed order has been handed over to dispatch.',
    footerLabel: 'Go to Orders Console',
    footerHref: '/admin/orders',
  },
  returnRequests: {
    title: 'Return & Exchange Requests',
    subtitle: 'Open customer return or size-exchange requests needing review.',
    emptyTitle: 'No open return or exchange requests.',
    emptySub: 'Customer return queue is clear right now.',
    footerLabel: 'View Return Orders',
    footerHref: '/admin/orders',
  },
  rtoOrders: {
    title: 'RTO & Delivery Issues',
    subtitle: 'Orders marked RTO, failed delivery, or courier exception.',
    emptyTitle: 'Zero active RTO or delivery issues.',
    emptySub: 'All active parcels are moving smoothly.',
    footerLabel: 'Inspect Orders',
    footerHref: '/admin/orders',
  },
  outOfStock: {
    title: 'Out of Stock Products',
    subtitle: 'Active SKUs with 0 total stock or at least one sold-out size.',
    emptyTitle: 'No out-of-stock active sizes.',
    emptySub: 'Every size across active products currently has stock.',
    footerLabel: 'Go to Product Catalog',
    footerHref: '/admin/products',
  },
  lowStock: {
    title: 'Low Stock Products',
    subtitle: 'Active products running low (1–3 units in any size or alert flagged).',
    emptyTitle: 'Healthy inventory levels across active SKUs.',
    emptySub: 'No active sizes are running below 4 units.',
    footerLabel: 'Go to Product Catalog',
    footerHref: '/admin/products',
  },
  inTransit: {
    title: 'In Transit Shipments',
    subtitle: 'Dispatched orders currently out for delivery or moving with courier.',
    emptyTitle: 'No parcels currently in transit.',
    emptySub: 'Active in-flight shipments will appear here once dispatched.',
    footerLabel: 'Track All Orders',
    footerHref: '/admin/orders',
  },
};

function formatPriceRs(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
}

function formatAge(iso: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function DashboardDrilldownModal({
  activeQueue,
  ordersList,
  stockList,
  onClose,
}: DashboardDrilldownModalProps) {
  const [search, setSearch] = useState('');

  useEffect(() => {
    setSearch('');
  }, [activeQueue]);

  useEffect(() => {
    if (!activeQueue) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeQueue, onClose]);

  const isStockModal = activeQueue === 'outOfStock' || activeQueue === 'lowStock';

  const filteredStock = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stockList;
    return stockList.filter((item) =>
      [item.title, item.category, item.variety ?? '', item.colorName ?? '', item.slug]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [stockList, search]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ordersList;
    return ordersList.filter((o) =>
      [
        o.orderNumber,
        o.customerName,
        o.city,
        o.state,
        o.primaryProduct.title,
        o.primaryProduct.colorName ?? '',
        o.courierName ?? '',
        o.awb ?? '',
        o.returnReason ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [ordersList, search]);

  if (!activeQueue) return null;

  const meta = QUEUE_META[activeQueue];
  const totalCount = isStockModal ? stockList.length : ordersList.length;
  const shownCount = isStockModal ? filteredStock.length : filteredOrders.length;

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* Sticky Header */}
        <div className={styles.header}>
          <div className={styles.headerTop}>
            <div>
              <div className={styles.titleRow}>
                <h2 className={styles.title}>{meta.title}</h2>
                <span className={styles.countPill}>{totalCount}</span>
              </div>
              <p className={styles.subtitle}>{meta.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className={styles.closeBtn}
              aria-label="Close drill-down modal"
            >
              <X size={16} />
            </button>
          </div>

          {totalCount > 0 && (
            <div className={styles.searchWrap}>
              <Search size={14} className={styles.searchIcon} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isStockModal
                    ? 'Search product title, category, or color...'
                    : 'Search order #, customer, city, product, or AWB...'
                }
                className={styles.searchInput}
                autoFocus
              />
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className={styles.body}>
          {totalCount === 0 ? (
            <div className={styles.emptyState}>
              <CheckCircle2 size={24} color="#047857" />
              <p className={styles.emptyTitle}>{meta.emptyTitle}</p>
              <p className={styles.emptySub}>{meta.emptySub}</p>
            </div>
          ) : shownCount === 0 ? (
            <div className={styles.emptyState}>
              <p className={styles.emptyTitle}>No matches for &ldquo;{search}&rdquo;</p>
              <p className={styles.emptySub}>Try clearing your search filter.</p>
            </div>
          ) : isStockModal ? (
            filteredStock.map((item) => (
              <div key={item.id} className={styles.rowCard}>
                <div className={styles.rowMain}>
                  <div className={styles.thumbWrap}>
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt={item.title}
                        className={styles.thumbImg}
                        loading="lazy"
                      />
                    ) : (
                      <ImageIcon size={18} />
                    )}
                  </div>

                  <div className={styles.rowContent}>
                    <div className={styles.rowTopLine}>
                      <span className={styles.rowTitle}>{item.title}</span>
                    </div>
                    <div className={styles.rowSub}>
                      {item.category}
                      {item.variety ? ` · ${item.variety}` : ''}
                    </div>
                    {(item.colorHex || item.colorName) && (
                      <div className={styles.swatchMeta}>
                        <span
                          className={styles.swatchDot}
                          style={{
                            background: item.colorHex
                              ? getSwatchBackground(item.colorHex, item.colorSecondaryHex)
                              : '#e2e8f0',
                          }}
                        />
                        <span>{item.colorName || item.colorHex}</span>
                      </div>
                    )}
                    <div className={styles.sizeRow}>
                      {item.inventory.map((inv) => {
                        const cls =
                          inv.stock === 0
                            ? styles.sizeOut
                            : inv.stock <= 3 || inv.lowStockAlert
                              ? styles.sizeLow
                              : styles.sizeOk;
                        return (
                          <span key={inv.size} className={`${styles.sizePill} ${cls}`}>
                            {inv.size}: {inv.stock}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className={styles.rowRight}>
                  <div className={styles.priceCol}>
                    <div className={styles.priceValue}>{item.totalStock} total</div>
                    <div className={styles.ageText}>
                      {item.zeroSizes.length > 0
                        ? `${item.zeroSizes.length} sold out`
                        : `${item.lowSizes.length} low`}
                    </div>
                  </div>
                  <Link href={`/admin/products/${item.id}/edit`} className={styles.actionBtn}>
                    Update Stock
                    <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            ))
          ) : (
            filteredOrders.map((order) => (
              <div key={order.id} className={styles.rowCard}>
                <div className={styles.rowMain}>
                  <div className={styles.thumbWrap}>
                    {order.primaryProduct.thumbnail ? (
                      <img
                        src={order.primaryProduct.thumbnail}
                        alt={order.primaryProduct.title}
                        className={styles.thumbImg}
                        loading="lazy"
                      />
                    ) : (
                      <ImageIcon size={18} />
                    )}
                    {order.itemCount > 1 && (
                      <span className={styles.moreBadge}>+{order.itemCount - 1}</span>
                    )}
                  </div>

                  <div className={styles.rowContent}>
                    <div className={styles.rowTopLine}>
                      <span className={styles.orderNum}>#{order.orderNumber}</span>
                      <span
                        className={`${styles.payPill} ${
                          order.paymentMethod === 'COD' ? styles.payCod : styles.payPrepaid
                        }`}
                      >
                        {order.paymentMethod}
                      </span>
                      <span className={styles.rowTitle}>{order.customerName}</span>
                      {(order.city || order.state) && (
                        <span className={styles.rowSub}>
                          {[order.city, order.state].filter(Boolean).join(', ')}
                        </span>
                      )}
                    </div>

                    <div className={styles.swatchMeta}>
                      {(order.primaryProduct.colorHex || order.primaryProduct.colorName) && (
                        <span
                          className={styles.swatchDot}
                          style={{
                            background: order.primaryProduct.colorHex
                              ? getSwatchBackground(
                                  order.primaryProduct.colorHex,
                                  order.primaryProduct.colorSecondaryHex,
                                )
                              : '#e2e8f0',
                          }}
                        />
                      )}
                      <span>
                        {order.primaryProduct.title}
                        {order.primaryProduct.size ? ` · Size ${order.primaryProduct.size}` : ''}
                        {order.primaryProduct.quantity > 1
                          ? ` ×${order.primaryProduct.quantity}`
                          : ''}
                        {order.primaryProduct.colorName
                          ? ` (${order.primaryProduct.colorName})`
                          : ''}
                      </span>
                    </div>

                    {activeQueue === 'returnRequests' && order.returnReason && (
                      <span className={styles.contextTag}>
                        Return reason: {order.returnReason}
                      </span>
                    )}
                    {activeQueue === 'rtoOrders' && (
                      <span className={styles.contextTag}>
                        RTO{order.rtoReason ? `: ${order.rtoReason}` : ''}
                        {order.courierName ? ` · ${order.courierName}` : ''}
                        {order.awb ? ` (${order.awb})` : ''}
                      </span>
                    )}
                    {activeQueue === 'inTransit' && (order.courierName || order.awb) && (
                      <span className={styles.contextTag}>
                        {order.courierName || 'Courier'}
                        {order.awb ? ` · AWB ${order.awb}` : ''}
                        {order.shipmentStatus ? ` · ${order.shipmentStatus}` : ''}
                      </span>
                    )}
                    {activeQueue === 'pendingToShip' && (
                      <span className={styles.contextTag}>
                        Placed {formatAge(order.createdAt)} · {order.status}
                      </span>
                    )}
                  </div>
                </div>

                <div className={styles.rowRight}>
                  <div className={styles.priceCol}>
                    <div className={styles.priceValue}>{formatPriceRs(order.totalPaise)}</div>
                    <div className={styles.ageText}>{formatAge(order.createdAt)}</div>
                  </div>
                  <Link href={`/admin/orders/${order.id}`} className={styles.actionBtn}>
                    Open Order
                    <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Sticky Footer */}
        <div className={styles.footer}>
          <span className={styles.footerNote}>
            Showing {shownCount} of {totalCount} items
          </span>
          <Link href={meta.footerHref} className={styles.footerLink}>
            {meta.footerLabel}
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    </div>
  );
}
