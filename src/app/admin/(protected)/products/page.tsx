'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Package,
  Palette,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/hooks/useToast';
import { getPublicUrl } from '@/lib/media';
import {
  APPAREL_CATEGORIES,
  resolveCategoryLabel,
} from '@/lib/catalog/categories';
import {
  getSwatchBackground,
  normalizeHexColor,
} from '@/lib/catalog/colorSwatches';
import styles from './products.module.css';

interface InventoryRow {
  size: string;
  stock: number;
  low_stock_alert?: boolean;
}

interface ProductRow {
  id: string;
  name: string;
  slug: string;
  price_paise: number;
  sale_price_paise: number | null;
  is_active: boolean;
  archived_at: string | null;
  category: string | null;
  variety: string | null;
  style_group: string | null;
  color_name: string | null;
  color_hex: string | null;
  color_secondary_hex: string | null;
  is_cart_upsell: boolean;
  images: string[] | null;
  created_at: string;
  inventory: InventoryRow[];
}

type StatusFilter = 'all' | 'active' | 'draft' | 'archived';
type StockFilter = 'all' | 'low' | 'out';

const LOW_STOCK_THRESHOLD = 5;

function getTotalUnits(inv: InventoryRow[]): number {
  return inv.reduce((sum, i) => sum + (Number(i.stock) || 0), 0);
}

function isProductOutOfStock(p: ProductRow): boolean {
  if (p.inventory.length === 0) return false;
  return getTotalUnits(p.inventory) === 0;
}

function isProductLowStock(p: ProductRow): boolean {
  const total = getTotalUnits(p.inventory);
  if (total === 0) return false;
  if (total <= 10) return true;
  return p.inventory.some((i) => i.stock <= LOW_STOCK_THRESHOLD || Boolean(i.low_stock_alert));
}

function formatPriceRs(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
}

export default function AdminProductsPage() {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');

  const [deletingProduct, setDeletingProduct] = useState<ProductRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const { toast, showToast } = useToast();
  const searchParams = useSearchParams();

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    const supabase = createClient();
    const { data, error } = await supabase
      .from('products')
      .select(
        'id, name, slug, price_paise, sale_price_paise, is_active, archived_at, category, variety, style_group, color_name, color_hex, color_secondary_hex, is_cart_upsell, images, created_at',
      )
      .order('created_at', { ascending: false });

    if (error || !data) {
      showToast('Failed to load products catalog', 'error');
      setLoading(false);
      return;
    }

    const ids = data.map((p) => p.id);
    let invRows: Array<{
      product_id: string;
      size: string;
      stock: number;
      low_stock_alert?: boolean;
    }> = [];
    if (ids.length > 0) {
      const { data: invData } = await supabase
        .from('inventory')
        .select('product_id, size, stock, low_stock_alert')
        .in('product_id', ids);
      invRows = invData ?? [];
    }

    const sizeOrder = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL'];
    const enriched: ProductRow[] = data.map((p) => {
      const inv = invRows
        .filter((i) => i.product_id === p.id)
        .sort((a, b) => {
          const ai = sizeOrder.indexOf(a.size.toUpperCase());
          const bi = sizeOrder.indexOf(b.size.toUpperCase());
          if (ai !== -1 && bi !== -1) return ai - bi;
          if (ai !== -1) return -1;
          if (bi !== -1) return 1;
          return a.size.localeCompare(b.size);
        });
      return {
        ...p,
        is_cart_upsell: Boolean(p.is_cart_upsell),
        images: Array.isArray(p.images) ? (p.images as string[]) : null,
        inventory: inv,
      };
    });

    setProducts(enriched);
    setLoading(false);
  }, [showToast]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    if (searchParams.get('saved') === '1') {
      showToast('Product saved successfully', 'success');
      window.history.replaceState({}, '', '/admin/products');
    }
  }, [searchParams, showToast]);

  const kpis = useMemo(() => {
    const nonArchived = products.filter((p) => p.archived_at === null);
    return {
      total: nonArchived.length,
      active: nonArchived.filter((p) => p.is_active).length,
      lowStock: nonArchived.filter(isProductLowStock).length,
      outOfStock: nonArchived.filter(isProductOutOfStock).length,
    };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (statusFilter === 'active') {
        if (p.archived_at !== null || !p.is_active) return false;
      } else if (statusFilter === 'draft') {
        if (p.archived_at !== null || p.is_active) return false;
      } else if (statusFilter === 'archived') {
        if (p.archived_at === null) return false;
      } else {
        // 'all' non-archived by default
        if (p.archived_at !== null) return false;
      }

      if (categoryFilter !== 'all' && (p.category || '') !== categoryFilter) {
        return false;
      }

      if (stockFilter === 'low' && !isProductLowStock(p)) return false;
      if (stockFilter === 'out' && !isProductOutOfStock(p)) return false;

      if (q) {
        const hay = [
          p.name,
          p.slug,
          p.style_group ?? '',
          p.color_name ?? '',
          p.category ?? '',
          p.variety ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [products, search, categoryFilter, statusFilter, stockFilter]);

  async function toggleActive(product: ProductRow) {
    if (product.archived_at !== null) return;
    const supabase = createClient();
    const nextState = !product.is_active;
    const { error } = await supabase
      .from('products')
      .update({ is_active: nextState })
      .eq('id', product.id);
    if (error) {
      showToast('Failed to update product status', 'error');
      return;
    }
    setProducts((prev) =>
      prev.map((p) => (p.id === product.id ? { ...p, is_active: nextState } : p)),
    );
    showToast(`Product set to ${nextState ? 'Active' : 'Draft'}`, 'success');
  }

  async function confirmArchiveDelete() {
    if (!deletingProduct || deletePending) return;
    setDeletePending(true);
    setDeleteError('');
    try {
      const res = await fetch(`/api/admin/products/${deletingProduct.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!data?.success) {
        setDeleteError(data?.error || 'Failed to delete/archive product');
        setDeletePending(false);
        return;
      }
      setDeletingProduct(null);
      setDeletePending(false);
      showToast('Product archived cleanly', 'success');
      await fetchProducts();
    } catch {
      setDeleteError('Network error while archiving product.');
      setDeletePending(false);
    }
  }

  async function restoreProduct(product: ProductRow) {
    try {
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'restore' }),
      });
      const data = await res.json();
      if (!data?.success) {
        showToast(data?.error || 'Failed to restore product', 'error');
        return;
      }
      showToast('Product restored cleanly', 'success');
      await fetchProducts();
    } catch {
      showToast('Network error while restoring product', 'error');
    }
  }

  return (
    <div className={styles.page}>
      {/* Header Bar */}
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>KickoffPro · Catalog</p>
          <h1 className={styles.title}>Products</h1>
          <p className={styles.subtitle}>
            Manage apparel SKUs, linked colorway groups, pricing, and per-size inventory.
          </p>
        </div>

        <Link href="/admin/products/new" className={styles.btnPrimary}>
          <Plus size={15} />
          Add Product
        </Link>
      </header>

      {/* Compact 4-Card KPI Strip */}
      <section className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Total Products</span>
            <Package size={14} color="#64748b" />
          </div>
          <div className={styles.kpiValue}>{kpis.total}</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Active</span>
            <CheckCircle2 size={14} color="#047857" />
          </div>
          <div className={styles.kpiValue}>{kpis.active}</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Low Stock</span>
            <AlertTriangle size={14} color="#b45309" />
          </div>
          <div className={styles.kpiValue}>{kpis.lowStock}</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabelRow}>
            <span className={styles.kpiLabel}>Out of Stock</span>
            <AlertTriangle size={14} color="#b91c1c" />
          </div>
          <div className={styles.kpiValue}>{kpis.outOfStock}</div>
        </div>
      </section>

      {/* Unified Filter & Search Toolbar */}
      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search size={14} className={styles.searchIcon} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, slug, style_group, or color..."
            className={styles.searchInput}
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className={styles.select}
          aria-label="Filter by category"
        >
          <option value="all">All Categories</option>
          {APPAREL_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>

        <div className={styles.segmented} role="tablist" aria-label="Filter by status">
          {(
            [
              ['all', 'All'],
              ['active', 'Active'],
              ['draft', 'Draft'],
              ['archived', 'Archived'],
            ] as [StatusFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={statusFilter === key}
              onClick={() => setStatusFilter(key)}
              className={`${styles.segmentBtn} ${
                statusFilter === key ? styles.segmentBtnActive : ''
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={stockFilter}
          onChange={(e) => setStockFilter(e.target.value as StockFilter)}
          className={styles.select}
          aria-label="Filter by stock level"
        >
          <option value="all">All Stock</option>
          <option value="low">Low Stock</option>
          <option value="out">Out of Stock</option>
        </select>
      </div>

      {/* Toast Feedback */}
      {toast && (
        <div
          className={`${styles.toast} ${
            toast.type === 'error' ? styles.toastError : styles.toastSuccess
          }`}
        >
          <span>{toast.message}</span>
        </div>
      )}

      {/* Product Table */}
      {loading ? (
        <div className={styles.emptyBox}>
          <p className={styles.emptyTitle}>Loading catalog...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className={styles.emptyBox}>
          <p className={styles.emptyTitle}>
            {search || categoryFilter !== 'all' || stockFilter !== 'all'
              ? 'No matching products found'
              : statusFilter === 'archived'
                ? 'No archived products'
                : 'No products in catalog yet'}
          </p>
          <p className={styles.emptyHint}>
            {search || categoryFilter !== 'all' || stockFilter !== 'all'
              ? 'Try clearing your search or filters.'
              : 'Create your first apparel item to start selling.'}
          </p>
          {statusFilter !== 'archived' && (
            <Link href="/admin/products/new" className={styles.btnPrimary}>
              <Plus size={14} />
              Add Product
            </Link>
          )}
        </div>
      ) : (
        <div className={styles.tableCard}>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Color &amp; Group</th>
                  <th>Price</th>
                  <th>Inventory</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((product) => {
                  const isArchived = product.archived_at !== null;
                  const firstImg =
                    product.images && product.images.length > 0 ? product.images[0] : null;
                  const primaryHex = normalizeHexColor(product.color_hex);
                  const secondaryHex = normalizeHexColor(product.color_secondary_hex);

                  const hasSale =
                    typeof product.sale_price_paise === 'number' &&
                    product.sale_price_paise > 0 &&
                    product.sale_price_paise < product.price_paise;
                  const sellingPaise = hasSale
                    ? product.sale_price_paise!
                    : product.price_paise;
                  const comparePaise = hasSale ? product.price_paise : null;

                  const totalUnits = getTotalUnits(product.inventory);

                  return (
                    <tr
                      key={product.id}
                      className={isArchived ? styles.rowArchived : undefined}
                    >
                      {/* Product Thumbnail + Name + Category */}
                      <td>
                        <div className={styles.productCell}>
                          <div className={styles.thumb}>
                            {firstImg ? (
                              <img
                                src={getPublicUrl(firstImg)}
                                alt={product.name}
                                className={styles.thumbImg}
                                loading="lazy"
                              />
                            ) : (
                              <ImageIcon size={18} />
                            )}
                          </div>
                          <div className={styles.productMeta}>
                            <Link
                              href={`/admin/products/${product.id}/edit`}
                              className={styles.productTitle}
                            >
                              {product.name}
                            </Link>
                            <div className={styles.productSub}>
                              {resolveCategoryLabel(product.category)}
                              {product.variety ? ` · ${product.variety}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Color & Style Group */}
                      <td>
                        <div className={styles.colorCell}>
                          {primaryHex || product.color_name ? (
                            <div className={styles.swatchRow}>
                              <span
                                className={styles.swatchDot}
                                style={{
                                  background: primaryHex
                                    ? getSwatchBackground(primaryHex, secondaryHex)
                                    : '#e2e8f0',
                                }}
                              />
                              <span className={styles.colorName}>
                                {product.color_name || primaryHex}
                              </span>
                            </div>
                          ) : (
                            <span style={{ color: '#94a3b8', fontSize: '0.74rem' }}>—</span>
                          )}
                          {product.style_group && (
                            <span className={styles.styleGroupPill}>
                              {product.style_group}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Price */}
                      <td className={styles.priceCell}>
                        <span className={styles.priceMain}>
                          {formatPriceRs(sellingPaise)}
                        </span>
                        {comparePaise && (
                          <span className={styles.priceCompare}>
                            {formatPriceRs(comparePaise)}
                          </span>
                        )}
                      </td>

                      {/* Inventory */}
                      <td className={styles.inventoryCell}>
                        <div className={styles.inventoryTotal}>
                          {totalUnits} {totalUnits === 1 ? 'unit' : 'units'}
                        </div>
                        {product.inventory.length > 0 && (
                          <div className={styles.sizePillRow}>
                            {product.inventory.map((row) => {
                              const chipClass =
                                row.stock === 0
                                  ? styles.sizeChipOut
                                  : row.stock <= LOW_STOCK_THRESHOLD || row.low_stock_alert
                                    ? styles.sizeChipLow
                                    : styles.sizeChipOk;
                              return (
                                <span
                                  key={row.size}
                                  className={`${styles.sizeChip} ${chipClass}`}
                                >
                                  {row.size}:{row.stock}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </td>

                      {/* Status */}
                      <td>
                        {isArchived ? (
                          <span className={`${styles.statusToggleBtn} ${styles.statusArchived}`}>
                            Archived
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleActive(product)}
                            title={product.is_active ? 'Click to set Draft' : 'Click to set Active'}
                            className={`${styles.statusToggleBtn} ${
                              product.is_active ? styles.statusActive : styles.statusDraft
                            }`}
                          >
                            {product.is_active ? 'Active' : 'Draft'}
                          </button>
                        )}
                      </td>

                      {/* Actions */}
                      <td className={styles.actionsCell}>
                        <div className={styles.actionsRow}>
                          {isArchived ? (
                            <button
                              type="button"
                              onClick={() => restoreProduct(product)}
                              className={styles.btnSecondary}
                            >
                              <ArchiveRestore size={13} />
                              Restore
                            </button>
                          ) : (
                            <>
                              <Link
                                href={`/admin/products/${product.id}/edit`}
                                className={styles.btnSecondary}
                                title="Edit product"
                              >
                                <Pencil size={13} />
                                Edit
                              </Link>
                              <Link
                                href={`/admin/products/new?cloneFrom=${product.id}`}
                                className={styles.btnSecondary}
                                title="Create linked colorway from this model"
                              >
                                <Palette size={13} />
                                + Colorway
                              </Link>
                              <a
                                href={`/product/${product.slug}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.btnSecondary}
                                title="View live product page"
                                aria-label={`View ${product.name} live`}
                              >
                                <ExternalLink size={13} />
                              </a>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError('');
                                  setDeletingProduct(product);
                                }}
                                className={styles.btnDangerOutline}
                                title="Archive / Delete product"
                                aria-label={`Delete ${product.name}`}
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Delete / Archive Confirmation Modal */}
      {deletingProduct && (
        <div
          className={styles.modalBackdrop}
          onClick={() => !deletePending && setDeletingProduct(null)}
        >
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <h3 className={styles.modalTitle}>Archive Product?</h3>
            <p className={styles.modalDesc}>
              Are you sure you want to remove <strong>{deletingProduct.name}</strong> from your
              live catalog? It will be hidden immediately from customers while preserving past
              order history (and can be restored from the Archived tab anytime).
            </p>
            {deleteError && <div className={styles.modalError}>{deleteError}</div>}
            <div className={styles.modalActions}>
              <button
                type="button"
                disabled={deletePending}
                onClick={() => setDeletingProduct(null)}
                className={styles.btnSecondary}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletePending}
                onClick={confirmArchiveDelete}
                className={styles.btnDangerSolid}
              >
                {deletePending ? 'Archiving...' : 'Archive Product'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
