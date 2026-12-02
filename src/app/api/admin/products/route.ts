import { NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/admin/auth';
import { apiSuccess, apiError } from '@/lib/api-response';
import { getPublicUrl } from '@/lib/media';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface InventoryRow {
  product_id: string;
  size: string;
  stock: number;
  low_stock_alert?: boolean | null;
}

interface ProductRow {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  category?: string | null;
  variety?: string | null;
  color_name?: string | null;
  color_hex?: string | null;
  color_secondary_hex?: string | null;
  images?: string[] | null;
  price_paise: number;
  sale_price_paise?: number | null;
  is_active: boolean;
  archived_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

/**
 * GET /api/admin/products
 *
 * Products list for Admin App / Web with server-side search, queue filtering,
 * inventory join, and pagination.
 */
export async function GET(req: NextRequest) {
  const auth = await gateAdmin(req);
  if (!auth.ok) {
    return apiError(auth.status, auth.message);
  }

  const { searchParams } = req.nextUrl;
  const q = searchParams.get('q')?.trim() || '';
  const filter = (searchParams.get('filter') || searchParams.get('stock_status') || 'all').toLowerCase();
  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
  const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') || '20', 10)));

  const supabase = auth.supabase;

  let productsQuery = supabase
    .from('products')
    .select('*')
    .order('created_at', { ascending: false });

  if (q) {
    productsQuery = productsQuery.or(
      `name.ilike.%${q}%,slug.ilike.%${q}%,category.ilike.%${q}%,variety.ilike.%${q}%`,
    );
  }

  if (filter === 'active') {
    productsQuery = productsQuery.eq('is_active', true).is('archived_at', null);
  } else if (filter === 'draft' || filter === 'inactive') {
    productsQuery = productsQuery.or('is_active.eq.false,archived_at.not.is.null');
  }

  const { data: rawProducts, error: prodErr } = await productsQuery;

  if (prodErr) {
    console.error('[ADMIN_PRODUCTS_GET_ERROR]', prodErr);
    return apiError(500, `Failed to load products: ${prodErr.message}`);
  }

  const productsList = (rawProducts || []) as ProductRow[];
  if (productsList.length === 0) {
    return apiSuccess({
      products: [],
      total: 0,
      page,
      pageSize,
      hasMore: false,
    });
  }

  const productIds = productsList.map((p) => p.id);
  const { data: rawInventory, error: invErr } = await supabase
    .from('inventory')
    .select('product_id, size, stock, low_stock_alert')
    .in('product_id', productIds);

  if (invErr) {
    console.error('[ADMIN_PRODUCTS_INV_ERROR]', invErr);
  }

  const invByProduct = new Map<string, InventoryRow[]>();
  for (const row of (rawInventory || []) as InventoryRow[]) {
    const list = invByProduct.get(row.product_id) || [];
    list.push(row);
    invByProduct.set(row.product_id, list);
  }

  const sizeOrder = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', 'FREE', 'FREE SIZE'];
  const sortSizes = (rows: InventoryRow[]) => {
    return rows.slice().sort((a, b) => {
      const idxA = sizeOrder.indexOf(a.size.toUpperCase());
      const idxB = sizeOrder.indexOf(b.size.toUpperCase());
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.size.localeCompare(b.size);
    });
  };

  const processedProducts = productsList.map((p) => {
    const invRows = sortSizes(invByProduct.get(p.id) || []);
    const totalStock = invRows.reduce((sum, r) => sum + (Number(r.stock) || 0), 0);
    const zeroSizes = invRows.filter((r) => (Number(r.stock) || 0) === 0).map((r) => r.size);
    const lowSizes = invRows
      .filter((r) => {
        const qty = Number(r.stock) || 0;
        return (qty >= 1 && qty <= 3) || (qty > 0 && Boolean(r.low_stock_alert));
      })
      .map((r) => r.size);

    const formattedImages = (p.images || []).map((img) => getPublicUrl(img)).filter(Boolean);

    return {
      ...p,
      images: formattedImages,
      total_stock: totalStock,
      zero_sizes: zeroSizes,
      low_sizes: lowSizes,
      inventory: invRows.map((r) => ({
        size: r.size,
        stock: Number(r.stock) || 0,
        low_stock_alert: Boolean(r.low_stock_alert),
      })),
    };
  });

  let filtered = processedProducts;
  if (filter === 'out_of_stock') {
    filtered = processedProducts.filter(
      (p) => p.total_stock === 0 || p.zero_sizes.length > 0,
    );
  } else if (filter === 'low_stock') {
    filtered = processedProducts.filter(
      (p) => p.low_sizes.length > 0 || (p.total_stock > 0 && p.total_stock <= 5),
    );
  }

  const total = filtered.length;
  const startIndex = (page - 1) * pageSize;
  const paginated = filtered.slice(startIndex, startIndex + pageSize);
  const hasMore = startIndex + pageSize < total;

  return apiSuccess({
    products: paginated,
    total,
    page,
    pageSize,
    hasMore,
  });
}
