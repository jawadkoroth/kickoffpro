'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import {
  DEFAULT_CATEGORY_ID,
  getVarietiesForCategory,
  normalizeVideoList,
} from '@/lib/catalog/categories';
import { normalizeQualityHighlights } from '@/lib/catalog/qualityTemplates';
import ProductEditorForm, {
  type ProductEditorInitialData,
} from '@/components/admin/ProductEditorForm';
import styles from '@/components/admin/productEditor.module.css';

interface InventoryRow {
  size: string;
  stock: number;
  low_stock_alert: boolean;
}

export default function AdminEditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [initialData, setInitialData] = useState<ProductEditorInitialData | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      const supabase = createClient();
      const { data: p, error } = await supabase
        .from('products')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (cancelled) return;
      if (error || !p) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      const { data: invData } = await supabase
        .from('inventory')
        .select('size, stock, low_stock_alert')
        .eq('product_id', id);

      if (cancelled) return;

      const invRows = (invData as InventoryRow[]) || [];
      const stockMap: Record<string, string> = {};
      const lowAlertMap: Record<string, boolean> = {};
      for (const row of invRows) {
        stockMap[row.size] = String(row.stock ?? 0);
        lowAlertMap[row.size] = Boolean(row.low_stock_alert);
      }

      const cat = p.category || DEFAULT_CATEGORY_ID;
      const knownVars = getVarietiesForCategory(cat);
      const rawVar = p.variety || '';
      const isCustomVar = Boolean(rawVar && !knownVars.includes(rawVar));

      const hasSale =
        typeof p.sale_price_paise === 'number' &&
        p.sale_price_paise > 0 &&
        p.sale_price_paise < p.price_paise;
      const sellingPrice = hasSale
        ? (p.sale_price_paise / 100).toString()
        : (p.price_paise / 100).toString();
      const compareAtPrice = hasSale ? (p.price_paise / 100).toString() : '';

      const attrs =
        p.attributes && typeof p.attributes === 'object'
          ? (p.attributes as Record<string, unknown>)
          : {};
      const tagsStr = Array.isArray(attrs.tags)
        ? attrs.tags.map(String).join(', ')
        : typeof attrs.tags === 'string'
          ? attrs.tags
          : '';

      setInitialData({
        name: p.name || '',
        slug: p.slug || '',
        description: p.description || '',
        sellingPrice,
        compareAtPrice,
        category: cat,
        variety: isCustomVar ? '__custom__' : rawVar,
        customVariety: isCustomVar ? rawVar : '',
        sizes: Array.isArray(p.sizes) ? (p.sizes as string[]) : [],
        stock: stockMap,
        lowStockAlerts: lowAlertMap,
        images: Array.isArray(p.images) ? (p.images as string[]) : [],
        videos: normalizeVideoList(p.videos),
        isActive: Boolean(p.is_active),
        isCartUpsell: Boolean(p.is_cart_upsell),
        homepageFeatureEnabled: Boolean(p.homepage_feature_enabled),
        homepageFeatureImage: p.homepage_feature_image || '',
        gsm: p.gsm || '',
        fabric: p.fabric || '',
        fit: p.fit || '',
        modelInfo: p.model_info || '',
        qualityHighlights: normalizeQualityHighlights(p.quality_highlights),
        styleGroup: p.style_group || '',
        colorName: p.color_name || '',
        colorHex: p.color_hex || '',
        colorSecondaryHex: p.color_secondary_hex || '',
        weightGrams: String(p.weight_grams ?? 300),
        lengthCm: String(p.length_cm ?? 26),
        breadthCm: String(p.breadth_cm ?? 20),
        heightCm: String(p.height_cm ?? 3),
        tags: tagsStr,
        existingAttributes: attrs,
      });
      setLoading(false);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className={styles.page}>
        <div className={styles.loadingBox}>Loading product details...</div>
      </div>
    );
  }

  if (notFound || !initialData) {
    return (
      <div className={styles.page}>
        <div className={styles.loadingBox}>
          <p style={{ margin: '0 0 12px', fontWeight: 700, color: '#0f172a' }}>
            Product not found
          </p>
          <Link href="/admin/products" className={styles.btnSecondary}>
            Back to Products
          </Link>
        </div>
      </div>
    );
  }

  return (
    <ProductEditorForm
      key={`edit-${id}`}
      mode="edit"
      productId={id}
      initialData={initialData}
    />
  );
}
