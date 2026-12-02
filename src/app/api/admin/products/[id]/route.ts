import { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { apiSuccess, apiError } from '@/lib/api-response';
import { gateAdmin } from '@/lib/admin/auth';
import { logAdminAction } from '@/lib/audit/logAdminAction';
import { getPublicUrl } from '@/lib/media';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface InventoryItemInput {
  size: string;
  stock: number;
  low_stock_alert?: boolean;
}

interface PatchProductBody {
  is_active?: boolean;
  price_paise?: number;
  sale_price_paise?: number | null;
  inventory?: InventoryItemInput[];
}

function isUuid(value: string): boolean {
  return /^[0-9a-f-]{8,}$/i.test(value);
}

/**
 * GET /api/admin/products/:id
 *
 * Single product details with full size inventory array.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await gateAdmin(req);
  if (!auth.ok) return apiError(auth.status, auth.message);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError(400, 'Invalid product id');

  const supabase = auth.supabase;
  const { data: product, error: prodErr } = await supabase
    .from('products')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (prodErr) {
    console.error('[ADMIN_GET_PRODUCT_ERROR]', prodErr);
    return apiError(500, `Failed to load product: ${prodErr.message}`);
  }

  if (!product) {
    return apiError(404, 'Product not found');
  }

  const { data: inventory } = await supabase
    .from('inventory')
    .select('size, stock, low_stock_alert')
    .eq('product_id', id);

  const sizeOrder = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', 'FREE', 'FREE SIZE'];
  const sortedInventory = (inventory || []).slice().sort((a, b) => {
    const idxA = sizeOrder.indexOf(a.size.toUpperCase());
    const idxB = sizeOrder.indexOf(b.size.toUpperCase());
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.size.localeCompare(b.size);
  });

  const totalStock = sortedInventory.reduce((sum, r) => sum + (Number(r.stock) || 0), 0);
  const formattedImages = (product.images || []).map((img: string) => getPublicUrl(img)).filter(Boolean);

  return apiSuccess({
    product: {
      ...product,
      images: formattedImages,
      total_stock: totalStock,
      inventory: sortedInventory.map((r) => ({
        size: r.size,
        stock: Number(r.stock) || 0,
        low_stock_alert: Boolean(r.low_stock_alert),
      })),
    },
  });
}

/**
 * PATCH /api/admin/products/:id
 *
 * Quick price, stock & published status update for a product.
 * - Validates stock quantities >= 0.
 * - Allows sale_price_paise to be null (clearing sale) or a positive number.
 * - Revalidates storefront product/catalogue paths immediately.
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await gateAdmin(req);
  if (!auth.ok) return apiError(auth.status, auth.message);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError(400, 'Invalid product id');

  const supabase = auth.supabase;
  const { data: existingProduct, error: fetchErr } = await supabase
    .from('products')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr || !existingProduct) {
    return apiError(404, 'Product not found');
  }

  const body = (await req.json().catch(() => ({}))) as PatchProductBody;

  // 1. Guardrail 1: Validate stock quantities >= 0
  if (Array.isArray(body.inventory)) {
    for (const item of body.inventory) {
      if (typeof item.stock !== 'number' || item.stock < 0 || !Number.isInteger(item.stock)) {
        return apiError(400, `Invalid stock count for size ${item.size}: must be a non-negative integer.`);
      }
    }
  }

  // 2. Build product updates
  const productUpdates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (typeof body.is_active === 'boolean') {
    productUpdates.is_active = body.is_active;
  }

  if (typeof body.price_paise === 'number' && body.price_paise >= 0) {
    productUpdates.price_paise = Math.round(body.price_paise);
  }

  // Guardrail 1: Allow sale_price_paise to be null (clearing sale) or positive number
  if (body.sale_price_paise === null) {
    productUpdates.sale_price_paise = null;
  } else if (typeof body.sale_price_paise === 'number' && body.sale_price_paise >= 0) {
    productUpdates.sale_price_paise = Math.round(body.sale_price_paise);
  }

  if (Object.keys(productUpdates).length > 1) {
    const { error: updateErr } = await supabase
      .from('products')
      .update(productUpdates)
      .eq('id', id);

    if (updateErr) {
      console.error('[ADMIN_PRODUCT_PATCH_ERROR]', updateErr);
      return apiError(500, `Failed to update product: ${updateErr.message}`);
    }
  }

  // 3. Upsert per-size inventory items
  if (Array.isArray(body.inventory) && body.inventory.length > 0) {
    for (const inv of body.inventory) {
      const cleanSize = (inv.size || '').trim();
      if (!cleanSize) continue;

      const stockQty = Math.max(0, Math.floor(inv.stock));
      const isLowAlert = typeof inv.low_stock_alert === 'boolean'
        ? inv.low_stock_alert
        : (stockQty > 0 && stockQty <= 3);

      const { error: invUpsertErr } = await supabase
        .from('inventory')
        .upsert(
          {
            product_id: id,
            size: cleanSize,
            stock: stockQty,
            low_stock_alert: isLowAlert,
          },
          { onConflict: 'product_id,size' },
        );

      if (invUpsertErr) {
        console.error('[ADMIN_INVENTORY_UPSERT_ERROR]', invUpsertErr);
      }
    }
  }

  // Guardrail 1: Call revalidatePath for storefront paths
  try {
    revalidatePath('/products');
    revalidatePath(`/product/${existingProduct.slug}`);
    revalidatePath('/api/products');
    revalidatePath('/');
  } catch (err) {
    console.warn('[REVALIDATE_PATH_WARN]', err);
  }

  await logAdminAction(supabase, {
    adminId: auth.userId,
    action: 'product.update',
    entityType: 'product',
    entityId: id,
    metadata: {
      name: existingProduct.name,
      slug: existingProduct.slug,
      updates: body,
    },
  });

  // Fetch updated product & inventory
  const { data: updatedProduct } = await supabase
    .from('products')
    .select('*')
    .eq('id', id)
    .single();

  const { data: updatedInventory } = await supabase
    .from('inventory')
    .select('size, stock, low_stock_alert')
    .eq('product_id', id);

  const formattedImages = ((updatedProduct || existingProduct).images || [])
    .map((img: string) => getPublicUrl(img))
    .filter(Boolean);

  const totalStock = (updatedInventory || []).reduce((sum, r) => sum + (Number(r.stock) || 0), 0);

  return apiSuccess({
    product: {
      ...(updatedProduct || existingProduct),
      images: formattedImages,
      total_stock: totalStock,
      inventory: (updatedInventory || []).map((r) => ({
        size: r.size,
        stock: Number(r.stock) || 0,
        low_stock_alert: Boolean(r.low_stock_alert),
      })),
    },
  });
}

/**
 * DELETE /api/admin/products/:id
 * Soft-archive a product.
 */
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await gateAdmin(req);
  if (!auth.ok) return apiError(auth.status, auth.message);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError(400, 'Invalid product id');

  const supabase = auth.supabase;
  const { data: existing } = await supabase
    .from('products')
    .select('id, name, slug, archived_at')
    .eq('id', id)
    .maybeSingle();

  if (!existing) return apiError(404, 'Product not found');
  if (existing.archived_at) {
    return apiSuccess({ archived: true, id, already: true });
  }

  const { error } = await supabase
    .from('products')
    .update({ archived_at: new Date().toISOString(), is_active: false })
    .eq('id', id);

  if (error) {
    console.error('[ADMIN_PRODUCT_ARCHIVE]', error);
    return apiError(500, 'Failed to archive product');
  }

  try {
    revalidatePath('/products');
    revalidatePath(`/product/${existing.slug}`);
    revalidatePath('/');
  } catch (err) {
    console.warn('[REVALIDATE_PATH_WARN]', err);
  }

  await logAdminAction(supabase, {
    adminId: auth.userId,
    action: 'product.archive',
    entityType: 'product',
    entityId: id,
    metadata: { name: existing.name, slug: existing.slug },
  });

  return apiSuccess({ archived: true, id });
}

/**
 * POST /api/admin/products/:id
 * Restore soft-archived product with body { op: 'restore' }.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await gateAdmin(req);
  if (!auth.ok) return apiError(auth.status, auth.message);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError(400, 'Invalid product id');

  const body = (await req.json().catch(() => ({}))) as { op?: string };
  if (body.op !== 'restore') {
    return apiError(400, 'Unsupported operation');
  }

  const supabase = auth.supabase;
  const { data: existing } = await supabase
    .from('products')
    .select('id, name, slug, archived_at')
    .eq('id', id)
    .maybeSingle();

  if (!existing) return apiError(404, 'Product not found');
  if (!existing.archived_at) {
    return apiSuccess({ restored: true, id, already: true });
  }

  const { error } = await supabase
    .from('products')
    .update({ archived_at: null, is_active: true })
    .eq('id', id);

  if (error) {
    console.error('[ADMIN_PRODUCT_RESTORE]', error);
    return apiError(500, 'Failed to restore product');
  }

  try {
    revalidatePath('/products');
    revalidatePath(`/product/${existing.slug}`);
    revalidatePath('/');
  } catch (err) {
    console.warn('[REVALIDATE_PATH_WARN]', err);
  }

  await logAdminAction(supabase, {
    adminId: auth.userId,
    action: 'product.restore',
    entityType: 'product',
    entityId: id,
    metadata: { name: existing.name, slug: existing.slug },
  });

  return apiSuccess({ restored: true, id });
}
