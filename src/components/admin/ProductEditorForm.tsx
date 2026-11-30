'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Loader2,
  Palette,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getPublicUrl } from '@/lib/media';
import { normalizeSlug, getUniqueSlug } from '@/lib/slug';
import {
  normalizeQualityHighlights,
  type QualityHighlightRow,
} from '@/lib/catalog/qualityTemplates';
import { extractProductColors } from '@/lib/catalog/extractProductColors';
import {
  getSwatchBackground,
  normalizeHexColor,
  normalizeStyleGroup,
} from '@/lib/catalog/colorSwatches';
import {
  APPAREL_CATEGORIES,
  DEFAULT_CATEGORY_ID,
  getSizesForCategory,
  getVarietiesForCategory,
  resolveCategoryLabel,
} from '@/lib/catalog/categories';
import MediaUploader from '@/components/admin/MediaUploader';
import ColorGroupCard from '@/components/admin/ColorGroupCard';
import ShippingDimensionsCard from '@/components/admin/ShippingDimensionsCard';
import QualityHighlightsEditor from '@/components/admin/QualityHighlightsEditor';
import ProductVideoManager from '@/components/admin/ProductVideoManager';
import styles from './productEditor.module.css';

export interface ProductEditorInitialData {
  name: string;
  slug: string;
  description: string;
  sellingPrice: string;
  compareAtPrice: string;
  category: string;
  variety: string;
  customVariety: string;
  sizes: string[];
  stock: Record<string, string>;
  lowStockAlerts: Record<string, boolean>;
  images: string[];
  videos: string[];
  isActive: boolean;
  isCartUpsell: boolean;
  homepageFeatureEnabled: boolean;
  homepageFeatureImage: string;
  gsm: string;
  fabric: string;
  fit: string;
  modelInfo: string;
  qualityHighlights: QualityHighlightRow[];
  styleGroup: string;
  colorName: string;
  colorHex: string;
  colorSecondaryHex: string;
  weightGrams: string;
  lengthCm: string;
  breadthCm: string;
  heightCm: string;
  tags: string;
  existingAttributes?: Record<string, unknown>;
}

interface ProductEditorFormProps {
  mode: 'new' | 'edit';
  productId?: string;
  cloneBannerGroup?: string | null;
  initialData: ProductEditorInitialData;
}

export default function ProductEditorForm({
  mode,
  productId,
  cloneBannerGroup,
  initialData,
}: ProductEditorFormProps) {
  const router = useRouter();

  const [name, setName] = useState(initialData.name);
  const [slug, setSlug] = useState(initialData.slug);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(
    mode === 'edit' && Boolean(initialData.slug),
  );
  const [description, setDescription] = useState(initialData.description);
  const [sellingPrice, setSellingPrice] = useState(initialData.sellingPrice);
  const [compareAtPrice, setCompareAtPrice] = useState(initialData.compareAtPrice);
  const [category, setCategory] = useState(initialData.category || DEFAULT_CATEGORY_ID);
  const [variety, setVariety] = useState(initialData.variety);
  const [customVariety, setCustomVariety] = useState(initialData.customVariety);
  const [sizes, setSizes] = useState<string[]>(initialData.sizes);
  const [stock, setStock] = useState<Record<string, string>>(initialData.stock);
  const [lowStockAlerts, setLowStockAlerts] = useState<Record<string, boolean>>(
    initialData.lowStockAlerts,
  );
  const [images, setImages] = useState<string[]>(initialData.images);
  const [videos, setVideos] = useState<string[]>(initialData.videos);
  const [isActive, setIsActive] = useState(initialData.isActive);
  const [isCartUpsell, setIsCartUpsell] = useState(initialData.isCartUpsell);
  const [homepageFeatureEnabled, setHomepageFeatureEnabled] = useState(
    initialData.homepageFeatureEnabled,
  );
  const [homepageFeatureImage, setHomepageFeatureImage] = useState(
    initialData.homepageFeatureImage,
  );
  const [gsm, setGsm] = useState(initialData.gsm);
  const [fabric, setFabric] = useState(initialData.fabric);
  const [fit, setFit] = useState(initialData.fit);
  const [modelInfo, setModelInfo] = useState(initialData.modelInfo);
  const [qualityHighlights, setQualityHighlights] = useState<QualityHighlightRow[]>(
    initialData.qualityHighlights,
  );
  const [styleGroup, setStyleGroup] = useState(initialData.styleGroup);
  const [colorName, setColorName] = useState(initialData.colorName);
  const [colorHex, setColorHex] = useState(initialData.colorHex);
  const [colorSecondaryHex, setColorSecondaryHex] = useState(initialData.colorSecondaryHex);
  const [weightGrams, setWeightGrams] = useState(initialData.weightGrams || '300');
  const [lengthCm, setLengthCm] = useState(initialData.lengthCm || '26');
  const [breadthCm, setBreadthCm] = useState(initialData.breadthCm || '20');
  const [heightCm, setHeightCm] = useState(initialData.heightCm || '3');
  const [tags, setTags] = useState(initialData.tags);

  const [bulkStockInput, setBulkStockInput] = useState('');
  const [showSpecsDrawer, setShowSpecsDrawer] = useState(
    Boolean(
      initialData.gsm ||
        initialData.fabric ||
        initialData.fit ||
        initialData.modelInfo ||
        initialData.qualityHighlights.length > 0 ||
        initialData.videos.length > 0,
    ),
  );

  const colorsManuallyEditedRef = useRef(Boolean(initialData.colorHex));
  const [saving, setSaving] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState('');

  const initialFingerprint = useMemo(
    () =>
      JSON.stringify({
        name: initialData.name,
        slug: initialData.slug,
        description: initialData.description,
        sellingPrice: initialData.sellingPrice,
        compareAtPrice: initialData.compareAtPrice,
        category: initialData.category,
        variety: initialData.variety,
        customVariety: initialData.customVariety,
        sizes: initialData.sizes,
        stock: initialData.stock,
        lowStockAlerts: initialData.lowStockAlerts,
        images: initialData.images,
        videos: initialData.videos,
        isActive: initialData.isActive,
        isCartUpsell: initialData.isCartUpsell,
        homepageFeatureEnabled: initialData.homepageFeatureEnabled,
        homepageFeatureImage: initialData.homepageFeatureImage,
        gsm: initialData.gsm,
        fabric: initialData.fabric,
        fit: initialData.fit,
        modelInfo: initialData.modelInfo,
        qualityHighlights: initialData.qualityHighlights,
        styleGroup: initialData.styleGroup,
        colorName: initialData.colorName,
        colorHex: initialData.colorHex,
        colorSecondaryHex: initialData.colorSecondaryHex,
        weightGrams: initialData.weightGrams,
        lengthCm: initialData.lengthCm,
        breadthCm: initialData.breadthCm,
        heightCm: initialData.heightCm,
        tags: initialData.tags,
      }),
    [initialData],
  );

  const currentFingerprint = useMemo(
    () =>
      JSON.stringify({
        name,
        slug,
        description,
        sellingPrice,
        compareAtPrice,
        category,
        variety,
        customVariety,
        sizes,
        stock,
        lowStockAlerts,
        images,
        videos,
        isActive,
        isCartUpsell,
        homepageFeatureEnabled,
        homepageFeatureImage,
        gsm,
        fabric,
        fit,
        modelInfo,
        qualityHighlights,
        styleGroup,
        colorName,
        colorHex,
        colorSecondaryHex,
        weightGrams,
        lengthCm,
        breadthCm,
        heightCm,
        tags,
      }),
    [
      name,
      slug,
      description,
      sellingPrice,
      compareAtPrice,
      category,
      variety,
      customVariety,
      sizes,
      stock,
      lowStockAlerts,
      images,
      videos,
      isActive,
      isCartUpsell,
      homepageFeatureEnabled,
      homepageFeatureImage,
      gsm,
      fabric,
      fit,
      modelInfo,
      qualityHighlights,
      styleGroup,
      colorName,
      colorHex,
      colorSecondaryHex,
      weightGrams,
      lengthCm,
      breadthCm,
      heightCm,
      tags,
    ],
  );

  const isDirty = currentFingerprint !== initialFingerprint;

  const categoryVarieties = getVarietiesForCategory(category);
  const availableSizes = Array.from(new Set([...getSizesForCategory(category), ...sizes]));
  const isLegacyCat = !APPAREL_CATEGORIES.some((c) => c.id === category);

  const sellingNum = parseFloat(sellingPrice) || 0;
  const compareAtNum = parseFloat(compareAtPrice) || 0;
  const hasValidDiscount = sellingNum > 0 && compareAtNum > sellingNum;
  const discountPct = hasValidDiscount
    ? Math.round(((compareAtNum - sellingNum) / compareAtNum) * 100)
    : 0;
  const savingsRs = hasValidDiscount ? Math.round(compareAtNum - sellingNum) : 0;

  const totalInventoryUnits = sizes.reduce(
    (sum, s) => sum + (parseInt(stock[s] || '0', 10) || 0),
    0,
  );

  function handleNameChange(val: string) {
    setName(val);
    if (!slugManuallyEdited) {
      setSlug(normalizeSlug(val));
    }
  }

  function handleCategoryChange(nextCat: string) {
    setCategory(nextCat);
    const nextVarieties = getVarietiesForCategory(nextCat);
    if (variety && variety !== '__custom__' && !nextVarieties.includes(variety)) {
      setVariety(nextVarieties[0] || '');
    }
    if (mode === 'new') {
      const catSizes = getSizesForCategory(nextCat);
      if (catSizes.length > 0) {
        setSizes(catSizes.slice(0, 4));
      }
    }
  }

  function toggleSize(s: string) {
    setSizes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  }

  function handleApplyBulkStock() {
    const val = Math.max(0, parseInt(bulkStockInput || '0', 10) || 0);
    setStock((prev) => {
      const next = { ...prev };
      for (const s of sizes) {
        next[s] = String(val);
      }
      return next;
    });
  }

  function validateForm(): string[] {
    const errs: string[] = [];
    if (!name.trim()) errs.push('Product Title is required.');
    if (!sellingPrice.trim() || sellingNum <= 0) {
      errs.push('Selling Price must be greater than ₹0.');
    }
    if (compareAtPrice.trim() && compareAtNum > 0 && compareAtNum <= sellingNum) {
      errs.push('Compare-at / MRP must be higher than Selling Price to show a discount.');
    }
    if (sizes.length === 0) {
      errs.push('Select at least one size in Size Inventory.');
    }
    if ((Number(weightGrams) || 0) <= 0) {
      errs.push('Shipping weight (grams) must be greater than 0.');
    }
    return errs;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const errs = validateForm();
    if (errs.length > 0) {
      setValidationErrors(errs);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setValidationErrors([]);
    setSubmitError('');
    setSaving(true);

    try {
      const supabase = createClient();

      const sellingPaise = Math.round(sellingNum * 100);
      const compareAtPaise =
        compareAtPrice.trim() && compareAtNum > sellingNum
          ? Math.round(compareAtNum * 100)
          : null;

      // DB contract: price_paise holds higher MRP when discounted, else selling price
      const dbPricePaise = compareAtPaise ?? sellingPaise;
      const dbSalePricePaise = compareAtPaise ? sellingPaise : null;

      const resolvedVariety =
        variety === '__custom__' ? customVariety.trim() || null : variety.trim() || null;

      const parsedTags = tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const nextAttributes: Record<string, unknown> = {
        ...(initialData.existingAttributes || {}),
      };
      if (parsedTags.length > 0) {
        nextAttributes.tags = parsedTags;
      } else {
        delete nextAttributes.tags;
      }

      const baseSlug = slug.trim() || name.trim();
      const finalSlug = await getUniqueSlug(
        baseSlug,
        mode === 'edit' && productId ? productId : null,
        supabase,
      );

      const payload = {
        name: name.trim(),
        slug: finalSlug,
        description: description.trim(),
        price_paise: dbPricePaise,
        sale_price_paise: dbSalePricePaise,
        sizes,
        images,
        videos,
        category,
        variety: resolvedVariety,
        attributes: nextAttributes,
        is_cart_upsell: isCartUpsell,
        gsm: gsm.trim() || null,
        fabric: fabric.trim() || null,
        fit: fit.trim() || null,
        model_info: modelInfo.trim() || null,
        quality_highlights: normalizeQualityHighlights(qualityHighlights),
        is_active: isActive,
        homepage_feature_image: homepageFeatureImage || null,
        homepage_feature_enabled: homepageFeatureEnabled,
        style_group: normalizeStyleGroup(styleGroup) || null,
        color_name: colorName.trim() || null,
        color_hex: normalizeHexColor(colorHex),
        color_secondary_hex: normalizeHexColor(colorSecondaryHex),
        weight_grams: Math.max(1, Math.round(Number(weightGrams) || 300)),
        length_cm: Math.max(0.1, Number(lengthCm) || 26),
        breadth_cm: Math.max(0.1, Number(breadthCm) || 20),
        height_cm: Math.max(0.1, Number(heightCm) || 3),
      };

      if (mode === 'new') {
        const { data: created, error: prodErr } = await supabase
          .from('products')
          .insert(payload)
          .select('id')
          .single();

        if (prodErr || !created) {
          setSubmitError(prodErr?.message || 'Failed to create product.');
          setSaving(false);
          return;
        }

        const inventoryRows = sizes.map((s) => ({
          product_id: created.id,
          size: s,
          stock: Math.max(0, parseInt(stock[s] || '0', 10) || 0),
          low_stock_alert: Boolean(lowStockAlerts[s]),
        }));

        const { error: invErr } = await supabase.from('inventory').insert(inventoryRows);
        if (invErr) {
          setSubmitError('Product created, but inventory setup failed: ' + invErr.message);
          setSaving(false);
          return;
        }
      } else if (productId) {
        const { error: prodErr } = await supabase
          .from('products')
          .update(payload)
          .eq('id', productId);

        if (prodErr) {
          setSubmitError(prodErr.message || 'Failed to update product.');
          setSaving(false);
          return;
        }

        for (const s of sizes) {
          const qty = Math.max(0, parseInt(stock[s] || '0', 10) || 0);
          const alert = Boolean(lowStockAlerts[s]);
          const { data: existing } = await supabase
            .from('inventory')
            .select('id')
            .eq('product_id', productId)
            .eq('size', s)
            .maybeSingle();

          if (existing) {
            await supabase
              .from('inventory')
              .update({ stock: qty, low_stock_alert: alert })
              .eq('product_id', productId)
              .eq('size', s);
          } else {
            await supabase.from('inventory').insert({
              product_id: productId,
              size: s,
              stock: qty,
              low_stock_alert: alert,
            });
          }
        }
      }

      router.push('/admin/products?saved=1');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unexpected save error.');
      setSaving(false);
    }
  }

  function handleDiscard() {
    if (isDirty && !window.confirm('Discard unsaved changes and return to Products?')) {
      return;
    }
    router.push('/admin/products');
  }

  const previewImageUrl = images[0] ? getPublicUrl(images[0]) : '';
  const resolvedVarietyText =
    variety === '__custom__' ? customVariety.trim() : variety.trim();

  return (
    <form onSubmit={handleSave} className={styles.page}>
      {/* Sticky Action Header Bar */}
      <header className={styles.stickyHeader}>
        <div className={styles.headerLeft}>
          <Link href="/admin/products" className={styles.backLink} aria-label="Back to products">
            <ArrowLeft size={16} />
          </Link>
          <div className={styles.titleBlock}>
            <div className={styles.titleRow}>
              <h1 className={styles.title}>
                {mode === 'new' ? 'Add Product' : 'Edit Product'}
              </h1>
              {isDirty ? (
                <span className={styles.dirtyPill}>Unsaved changes</span>
              ) : (
                <span className={styles.savedPill}>
                  {mode === 'edit' ? 'Synced' : 'New draft'}
                </span>
              )}
            </div>
            <p className={styles.subtitle}>
              {mode === 'edit' && name
                ? name
                : 'Configure catalog details, pricing, stock, shipping dimensions, and color group.'}
            </p>
          </div>
        </div>

        <div className={styles.headerActions}>
          {mode === 'edit' && productId && (
            <>
              <Link
                href={`/admin/products/new?cloneFrom=${productId}`}
                className={styles.btnSecondary}
              >
                <Palette size={14} />
                + Add Colorway
              </Link>
              {slug && (
                <a
                  href={`/product/${slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.btnSecondary}
                >
                  <ExternalLink size={14} />
                  View Live
                </a>
              )}
            </>
          )}

          <button type="button" onClick={handleDiscard} className={styles.btnSecondary}>
            Discard
          </button>

          <button type="submit" disabled={saving} className={styles.btnPrimary}>
            {saving && <Loader2 size={14} className={styles.spinIcon} />}
            {saving
              ? 'Saving...'
              : mode === 'new'
                ? isActive
                  ? 'Publish Product'
                  : 'Save Draft'
                : 'Save Product'}
          </button>
        </div>
      </header>

      {/* Clone / Add Colorway Context Banner */}
      {cloneBannerGroup && (
        <div className={`${styles.banner} ${styles.bannerInfo}`}>
          <div className={styles.bannerLeft}>
            <Layers size={16} />
            <span>
              Creating new colorway linked to <strong>{cloneBannerGroup}</strong> — upload
              photos to auto-detect color.
            </span>
          </div>
        </div>
      )}

      {/* Validation & Submit Error Banners */}
      {(validationErrors.length > 0 || submitError) && (
        <div className={`${styles.banner} ${styles.bannerError}`}>
          <div>
            <strong>Please fix the following before saving:</strong>
            {submitError && <div style={{ marginTop: 4 }}>{submitError}</div>}
            {validationErrors.map((errMsg, idx) => (
              <div key={idx} style={{ marginTop: 2 }}>
                • {errMsg}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2-Column Desktop Editor Grid */}
      <div className={styles.editorGrid}>
        {/* LEFT COLUMN: Core Details & Specs */}
        <div className={styles.columnStack}>
          {/* 1. Title & Description */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Title &amp; Description</h2>
            </div>

            <div className={styles.fieldStack}>
              <div>
                <label htmlFor="prod-name" className={styles.label}>
                  Product Title
                </label>
                <input
                  id="prod-name"
                  className={styles.input}
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  required
                  placeholder="e.g. Heavyweight 240 GSM Ringer Tee — Off-White & Navy"
                />
              </div>

              <div>
                <div className={styles.fieldHeader}>
                  <label htmlFor="prod-slug" className={styles.label}>
                    URL Slug
                  </label>
                  <span className={styles.labelHint}>Unique storefront handle</span>
                </div>
                <input
                  id="prod-slug"
                  className={`${styles.input} ${styles.inputMono}`}
                  value={slug}
                  onChange={(e) => {
                    setSlugManuallyEdited(true);
                    setSlug(e.target.value);
                  }}
                  placeholder="auto-generated-from-title"
                />
                <div className={styles.slugPreview}>
                  kickoffpro.in/product/{slug.trim() || 'your-product-slug'}
                </div>
              </div>

              <div>
                <label htmlFor="prod-desc" className={styles.label}>
                  Description
                </label>
                <textarea
                  id="prod-desc"
                  className={styles.textarea}
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Write concise product storytelling, drape details, and key benefits..."
                />
              </div>
            </div>
          </section>

          {/* 2. Media (Photos) — High in flow for auto-color detection */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <div>
                <h2 className={styles.cardTitle}>Media (Product Photos)</h2>
                <p className={styles.cardDesc}>
                  First image is the Primary thumbnail and automatically extracts garment colors.
                </p>
              </div>
            </div>

            <MediaUploader
              value={images}
              onChange={setImages}
              folder="products"
              onFilesSelected={(files) => {
                if (images.length === 0 && !colorsManuallyEditedRef.current && files[0]) {
                  extractProductColors(files[0])
                    .then((res) => {
                      if (!res || colorsManuallyEditedRef.current) return;
                      setColorHex(res.primaryHex);
                      setColorSecondaryHex(res.secondaryHex ?? '');
                    })
                    .catch(() => {});
                }
              }}
            />
          </section>

          {/* 3. Pricing */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Pricing</h2>
            </div>

            <div className={styles.fieldStack}>
              <div className={styles.fieldRow2}>
                <div>
                  <label htmlFor="prod-selling-price" className={styles.label}>
                    Selling Price (₹)
                  </label>
                  <input
                    id="prod-selling-price"
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    className={`${styles.input} ${styles.inputNum}`}
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    placeholder="549"
                  />
                </div>

                <div>
                  <label htmlFor="prod-compare-price" className={styles.label}>
                    Compare-at / MRP (₹, optional)
                  </label>
                  <input
                    id="prod-compare-price"
                    type="number"
                    step="0.01"
                    min="0"
                    className={`${styles.input} ${styles.inputNum}`}
                    value={compareAtPrice}
                    onChange={(e) => setCompareAtPrice(e.target.value)}
                    placeholder="699"
                  />
                </div>
              </div>

              <div className={styles.readoutBar}>
                {hasValidDiscount ? (
                  <>
                    <span className={styles.readoutHighlight}>
                      {discountPct}% OFF · Customer saves ₹{savingsRs.toLocaleString('en-IN')}
                    </span>
                    <span>
                      Strikethrough MRP: ₹{Math.round(compareAtNum).toLocaleString('en-IN')}
                    </span>
                  </>
                ) : (
                  <span>
                    {sellingNum > 0
                      ? `Listed at flat price ₹${Math.round(sellingNum).toLocaleString('en-IN')} (enter higher MRP to display discount)`
                      : 'Enter selling price to calculate customer discount.'}
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* 4. Size Inventory Matrix */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <div>
                <h2 className={styles.cardTitle}>Size Inventory</h2>
                <p className={styles.cardDesc} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  Total available stock: <strong>{totalInventoryUnits} units</strong> across{' '}
                  {sizes.length} selected {sizes.length === 1 ? 'size' : 'sizes'}
                </p>
              </div>

              {sizes.length > 0 && (
                <div className={styles.bulkRow}>
                  <input
                    type="number"
                    min="0"
                    placeholder="Qty"
                    value={bulkStockInput}
                    onChange={(e) => setBulkStockInput(e.target.value)}
                    className={styles.bulkInput}
                    aria-label="Bulk stock quantity"
                  />
                  <button
                    type="button"
                    onClick={handleApplyBulkStock}
                    className={styles.btnSecondary}
                  >
                    Set all sizes
                  </button>
                </div>
              )}
            </div>

            <div className={styles.sizeToggleRow}>
              {availableSizes.map((s) => {
                const selected = sizes.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleSize(s)}
                    className={`${styles.sizePill} ${selected ? styles.sizePillActive : ''}`}
                  >
                    {s}
                  </button>
                );
              })}
            </div>

            <div className={styles.inventoryGrid}>
              {sizes.map((s) => (
                <div key={s} className={styles.inventoryBox}>
                  <div className={styles.inventorySizeHeader}>
                    <span>Size {s}</span>
                    <span className={styles.labelHint}>Stock</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    className={`${styles.input} ${styles.inputNum}`}
                    value={stock[s] ?? '0'}
                    onChange={(e) =>
                      setStock((prev) => ({ ...prev, [s]: e.target.value }))
                    }
                  />
                  <label className={styles.checkboxLabel}>
                    <input
                      type="checkbox"
                      className={styles.checkboxLabelInput}
                      checked={Boolean(lowStockAlerts[s])}
                      onChange={(e) =>
                        setLowStockAlerts((prev) => ({
                          ...prev,
                          [s]: e.target.checked,
                        }))
                      }
                    />
                    Low-stock badge
                  </label>
                </div>
              ))}
            </div>
          </section>

          {/* 5. Shipping Package Specs */}
          <ShippingDimensionsCard
            weightGrams={weightGrams}
            lengthCm={lengthCm}
            breadthCm={breadthCm}
            heightCm={heightCm}
            onChange={(patch) => {
              if (patch.weightGrams !== undefined) setWeightGrams(patch.weightGrams);
              if (patch.lengthCm !== undefined) setLengthCm(patch.lengthCm);
              if (patch.breadthCm !== undefined) setBreadthCm(patch.breadthCm);
              if (patch.heightCm !== undefined) setHeightCm(patch.heightCm);
            }}
          />

          {/* 6. Quality & Fabric Highlights / Product Video (Collapsible Secondary) */}
          <div className={styles.disclosureBox}>
            <button
              type="button"
              onClick={() => setShowSpecsDrawer((v) => !v)}
              className={styles.disclosureBtn}
            >
              <span className={styles.disclosureLeft}>
                {showSpecsDrawer ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <span>Quality Highlights, Fabric Specs &amp; Product Videos</span>
              </span>
              <span className={styles.labelHint}>
                {qualityHighlights.length} rows · {videos.length} clips
              </span>
            </button>

            {showSpecsDrawer && (
              <div className={styles.disclosureBody}>
                <QualityHighlightsEditor
                  gsm={gsm}
                  fabric={fabric}
                  fit={fit}
                  modelInfo={modelInfo}
                  onSpecsChange={(patch) => {
                    if (patch.gsm !== undefined) setGsm(patch.gsm);
                    if (patch.fabric !== undefined) setFabric(patch.fabric);
                    if (patch.fit !== undefined) setFit(patch.fit);
                    if (patch.modelInfo !== undefined) setModelInfo(patch.modelInfo);
                  }}
                  rows={qualityHighlights}
                  onRowsChange={setQualityHighlights}
                />

                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 16 }}>
                  <div className={styles.fieldHeader}>
                    <span className={styles.label}>Product Videos (Optional)</span>
                    <span className={styles.labelHint}>Plays inline muted in PDP gallery</span>
                  </div>
                  <ProductVideoManager value={videos} onChange={setVideos} />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Sticky Merchandising, Organization & Color Grouping */}
        <div className={styles.columnStack}>
          {/* 1. Status & Visibility */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Status &amp; Visibility</h2>
            </div>

            <div className={styles.fieldStack}>
              <div className={styles.segmented}>
                <button
                  type="button"
                  onClick={() => setIsActive(true)}
                  className={`${styles.segmentBtn} ${isActive ? styles.segmentBtnActive : ''}`}
                >
                  Active
                </button>
                <button
                  type="button"
                  onClick={() => setIsActive(false)}
                  className={`${styles.segmentBtn} ${!isActive ? styles.segmentBtnActive : ''}`}
                >
                  Draft
                </button>
              </div>

              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  className={styles.checkboxLabelInput}
                  checked={isCartUpsell}
                  onChange={(e) => setIsCartUpsell(e.target.checked)}
                />
                Show in Magic Cart Upsells (&ldquo;Complete Your Rotation&rdquo;)
              </label>

              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  className={styles.checkboxLabelInput}
                  checked={homepageFeatureEnabled}
                  onChange={(e) => setHomepageFeatureEnabled(e.target.checked)}
                />
                Feature in homepage category showcase
              </label>

              {homepageFeatureEnabled && (
                <div>
                  <label className={styles.label}>Homepage Showcase Image</label>
                  <MediaUploader
                    value={homepageFeatureImage ? [homepageFeatureImage] : []}
                    onChange={(urls) => setHomepageFeatureImage(urls[0] || '')}
                    folder="products"
                    maxFiles={1}
                  />
                </div>
              )}
            </div>
          </section>

          {/* 2. Organization */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Organization</h2>
            </div>

            <div className={styles.fieldStack}>
              <div>
                <label htmlFor="prod-category" className={styles.label}>
                  Category
                </label>
                <select
                  id="prod-category"
                  className={styles.select}
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                >
                  {APPAREL_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                  {isLegacyCat && category && (
                    <option value={category}>{category} (Legacy)</option>
                  )}
                </select>
              </div>

              <div>
                <label htmlFor="prod-variety" className={styles.label}>
                  Variety / Fit Type
                </label>
                <select
                  id="prod-variety"
                  className={styles.select}
                  value={variety}
                  onChange={(e) => setVariety(e.target.value)}
                >
                  <option value="">-- Select Variety --</option>
                  {categoryVarieties.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                  <option value="__custom__">Custom variety...</option>
                </select>
              </div>

              {variety === '__custom__' && (
                <div>
                  <label htmlFor="prod-custom-var" className={styles.label}>
                    Custom Variety Name
                  </label>
                  <input
                    id="prod-custom-var"
                    className={styles.input}
                    value={customVariety}
                    onChange={(e) => setCustomVariety(e.target.value)}
                    placeholder="e.g. Boxy Cropped"
                  />
                </div>
              )}

              <div>
                <label htmlFor="prod-tags" className={styles.label}>
                  Tags (Optional, comma-separated)
                </label>
                <input
                  id="prod-tags"
                  className={styles.input}
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="e.g. 240-gsm, summer-drop, bestseller"
                />
              </div>
            </div>
          </section>

          {/* 3. Color & Model Grouping */}
          <ColorGroupCard
            category={category}
            variety={resolvedVarietyText}
            styleGroup={styleGroup}
            colorName={colorName}
            colorHex={colorHex}
            colorSecondaryHex={colorSecondaryHex}
            primaryImagePath={images[0]}
            onManualColorEdit={() => {
              colorsManuallyEditedRef.current = true;
            }}
            onChange={(patch) => {
              if (patch.styleGroup !== undefined) setStyleGroup(patch.styleGroup);
              if (patch.colorName !== undefined) setColorName(patch.colorName);
              if (patch.colorHex !== undefined) setColorHex(patch.colorHex);
              if (patch.colorSecondaryHex !== undefined) {
                setColorSecondaryHex(patch.colorSecondaryHex);
              }
            }}
          />

          {/* 4. Compact Storefront Card Preview */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Storefront Card Preview</h2>
            </div>

            <div className={styles.previewWrap}>
              <div className={styles.previewThumb}>
                {previewImageUrl ? (
                  <img
                    src={previewImageUrl}
                    alt={name || 'Preview'}
                    className={styles.previewThumbImg}
                  />
                ) : (
                  <ImageIcon size={20} />
                )}
              </div>

              <div className={styles.previewInfo}>
                <div className={styles.previewTitle}>
                  {name.trim() || 'Untitled Product'}
                </div>
                <div className={styles.previewCat}>
                  {resolveCategoryLabel(category)}
                  {resolvedVarietyText ? ` · ${resolvedVarietyText}` : ''}
                </div>
                <div className={styles.previewPriceRow}>
                  <span className={styles.previewPrice}>
                    ₹{sellingNum > 0 ? Math.round(sellingNum).toLocaleString('en-IN') : '0'}
                  </span>
                  {hasValidDiscount && (
                    <span className={styles.previewMrp}>
                      ₹{Math.round(compareAtNum).toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
                {(colorHex.trim() || colorName.trim()) && (
                  <div className={styles.previewSwatchRow}>
                    <span
                      className={styles.previewSwatchMini}
                      style={{
                        background: colorHex.trim()
                          ? getSwatchBackground(
                              normalizeHexColor(colorHex) || '#111827',
                              normalizeHexColor(colorSecondaryHex),
                            )
                          : '#e2e8f0',
                      }}
                    />
                    <span>{colorName.trim() || colorHex}</span>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </form>
  );
}
