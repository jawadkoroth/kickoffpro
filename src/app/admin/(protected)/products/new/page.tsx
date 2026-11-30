'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import {
  DEFAULT_CATEGORY_ID,
  getSizesForCategory,
  getVarietiesForCategory,
} from '@/lib/catalog/categories';
import { normalizeQualityHighlights } from '@/lib/catalog/qualityTemplates';
import { normalizeStyleGroup } from '@/lib/catalog/colorSwatches';
import ProductEditorForm, {
  type ProductEditorInitialData,
} from '@/components/admin/ProductEditorForm';
import styles from '@/components/admin/productEditor.module.css';

function buildEmptyInitialData(): ProductEditorInitialData {
  const defaultSizes = getSizesForCategory(DEFAULT_CATEGORY_ID).slice(0, 4);
  return {
    name: '',
    slug: '',
    description: '',
    sellingPrice: '',
    compareAtPrice: '',
    category: DEFAULT_CATEGORY_ID,
    variety: getVarietiesForCategory(DEFAULT_CATEGORY_ID)[0] || '',
    customVariety: '',
    sizes: defaultSizes.length > 0 ? defaultSizes : ['S', 'M', 'L', 'XL'],
    stock: {},
    lowStockAlerts: {},
    images: [],
    videos: [],
    isActive: true,
    isCartUpsell: false,
    homepageFeatureEnabled: false,
    homepageFeatureImage: '',
    gsm: '',
    fabric: '',
    fit: '',
    modelInfo: '',
    qualityHighlights: [],
    styleGroup: '',
    colorName: '',
    colorHex: '',
    colorSecondaryHex: '',
    weightGrams: '300',
    lengthCm: '26',
    breadthCm: '20',
    heightCm: '3',
    tags: '',
    existingAttributes: {},
  };
}

function AdminNewProductContent() {
  const searchParams = useSearchParams();
  const cloneFromId = searchParams.get('cloneFrom')?.trim() || '';

  const [loading, setLoading] = useState(Boolean(cloneFromId));
  const [initialData, setInitialData] = useState<ProductEditorInitialData>(() =>
    buildEmptyInitialData(),
  );
  const [cloneBannerGroup, setCloneBannerGroup] = useState<string | null>(null);
  const [cloneError, setCloneError] = useState('');

  useEffect(() => {
    if (!cloneFromId) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    async function hydrateCloneSource() {
      setLoading(true);
      setCloneError('');
      try {
        const supabase = createClient();
        const { data: src, error } = await supabase
          .from('products')
          .select('*')
          .eq('id', cloneFromId)
          .maybeSingle();

        if (cancelled) return;
        if (error || !src) {
          setCloneError('Source product for colorway clone could not be loaded.');
          setLoading(false);
          return;
        }

        const cat = src.category || DEFAULT_CATEGORY_ID;
        const knownVars = getVarietiesForCategory(cat);
        const rawVar = src.variety || '';
        const isCustomVar = Boolean(rawVar && !knownVars.includes(rawVar));

        const hasSale =
          typeof src.sale_price_paise === 'number' &&
          src.sale_price_paise > 0 &&
          src.sale_price_paise < src.price_paise;
        const sellingPrice = hasSale
          ? (src.sale_price_paise / 100).toString()
          : (src.price_paise / 100).toString();
        const compareAtPrice = hasSale ? (src.price_paise / 100).toString() : '';

        const resolvedGroup =
          normalizeStyleGroup(src.style_group) ||
          normalizeStyleGroup(src.slug || src.name || '');

        const attrs =
          src.attributes && typeof src.attributes === 'object'
            ? (src.attributes as Record<string, unknown>)
            : {};
        const tagsStr = Array.isArray(attrs.tags)
          ? attrs.tags.map(String).join(', ')
          : typeof attrs.tags === 'string'
            ? attrs.tags
            : '';

        const defaultSizes =
          Array.isArray(src.sizes) && src.sizes.length > 0
            ? (src.sizes as string[])
            : getSizesForCategory(cat).slice(0, 4);

        setInitialData({
          ...buildEmptyInitialData(),
          description: src.description || '',
          sellingPrice,
          compareAtPrice,
          category: cat,
          variety: isCustomVar ? '__custom__' : rawVar,
          customVariety: isCustomVar ? rawVar : '',
          sizes: defaultSizes,
          gsm: src.gsm || '',
          fabric: src.fabric || '',
          fit: src.fit || '',
          modelInfo: src.model_info || '',
          qualityHighlights: normalizeQualityHighlights(src.quality_highlights),
          styleGroup: resolvedGroup,
          weightGrams: String(src.weight_grams ?? 300),
          lengthCm: String(src.length_cm ?? 26),
          breadthCm: String(src.breadth_cm ?? 20),
          heightCm: String(src.height_cm ?? 3),
          tags: tagsStr,
          existingAttributes: attrs,
        });
        setCloneBannerGroup(resolvedGroup || null);
      } catch {
        if (!cancelled) {
          setCloneError('Network error while loading source colorway details.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    hydrateCloneSource();
    return () => {
      cancelled = true;
    };
  }, [cloneFromId]);

  if (loading) {
    return (
      <div className={styles.page}>
        <div className={styles.loadingBox}>
          Preparing new colorway from source model...
        </div>
      </div>
    );
  }

  return (
    <>
      {cloneError && (
        <div className={`${styles.banner} ${styles.bannerError}`} style={{ marginBottom: 14 }}>
          <span>{cloneError}</span>
        </div>
      )}
      <ProductEditorForm
        key={cloneFromId ? `clone-${cloneFromId}-${cloneBannerGroup || 'none'}` : 'fresh-new'}
        mode="new"
        cloneBannerGroup={cloneBannerGroup}
        initialData={initialData}
      />
    </>
  );
}

export default function AdminNewProductPage() {
  return (
    <Suspense
      fallback={
        <div className={styles.page}>
          <div className={styles.loadingBox}>Loading product editor...</div>
        </div>
      }
    >
      <AdminNewProductContent />
    </Suspense>
  );
}
