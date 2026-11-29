/**
 * KickoffPro — Product shipping package aggregator & apparel presets.
 */

export const DEFAULT_ITEM_DIMENSIONS = {
  weight_grams: 300,
  length_cm: 26,
  breadth_cm: 20,
  height_cm: 3,
} as const;

export const PACKAGING_TARE_GRAMS = 40;

export interface ApparelDimensionPreset {
  id: string;
  label: string;
  weight_grams: number;
  length_cm: number;
  breadth_cm: number;
  height_cm: number;
}

export const APPAREL_DIMENSION_PRESETS: ApparelDimensionPreset[] = [
  {
    id: 'basic-tee',
    label: 'Basic Tee (220 GSM)',
    weight_grams: 300,
    length_cm: 26,
    breadth_cm: 20,
    height_cm: 3,
  },
  {
    id: 'heavyweight-tee',
    label: 'Heavyweight / Oversize Tee',
    weight_grams: 380,
    length_cm: 28,
    breadth_cm: 22,
    height_cm: 4,
  },
  {
    id: 'track-pants',
    label: 'Track Pants / Shorts',
    weight_grams: 480,
    length_cm: 30,
    breadth_cm: 24,
    height_cm: 5,
  },
  {
    id: 'jeans-shirt',
    label: 'Jeans / Heavy Shirt',
    weight_grams: 650,
    length_cm: 34,
    breadth_cm: 26,
    height_cm: 5,
  },
];

export interface PackageLineItemInput {
  quantity?: number | null;
  weight_grams?: number | null;
  length_cm?: number | null;
  breadth_cm?: number | null;
  height_cm?: number | null;
}

export interface OrderPackageMetrics {
  itemsWeightGrams: number;
  packagingTareGrams: number;
  actualWeightGrams: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  volumetricWeightGrams: number;
  chargeableWeightGrams: number;
  chargeableWeightKg: number;
}

function posNum(val: number | null | undefined, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Computes volumetric weight in grams from L × B × H (cm) using standard
 * Indian domestic divisor `(L * B * H) / 5000` kg.
 */
export function computeVolumetricWeightGrams(
  lengthCm: number,
  breadthCm: number,
  heightCm: number,
): number {
  const l = posNum(lengthCm, DEFAULT_ITEM_DIMENSIONS.length_cm);
  const b = posNum(breadthCm, DEFAULT_ITEM_DIMENSIONS.breadth_cm);
  const h = posNum(heightCm, DEFAULT_ITEM_DIMENSIONS.height_cm);
  return Math.ceil(((l * b * h) / 5000) * 1000);
}

/**
 * Aggregates weight and stacked folded dimensions across all line items of an order.
 */
export function calculateOrderPackageMetrics(
  items: PackageLineItemInput[],
): OrderPackageMetrics {
  if (!Array.isArray(items) || items.length === 0) {
    const actualWeightGrams = DEFAULT_ITEM_DIMENSIONS.weight_grams + PACKAGING_TARE_GRAMS;
    const lengthCm = DEFAULT_ITEM_DIMENSIONS.length_cm;
    const breadthCm = DEFAULT_ITEM_DIMENSIONS.breadth_cm;
    const heightCm = DEFAULT_ITEM_DIMENSIONS.height_cm;
    const volumetricWeightGrams = computeVolumetricWeightGrams(lengthCm, breadthCm, heightCm);
    const chargeableWeightGrams = Math.max(actualWeightGrams, volumetricWeightGrams);
    return {
      itemsWeightGrams: DEFAULT_ITEM_DIMENSIONS.weight_grams,
      packagingTareGrams: PACKAGING_TARE_GRAMS,
      actualWeightGrams,
      lengthCm,
      breadthCm,
      heightCm,
      volumetricWeightGrams,
      chargeableWeightGrams,
      chargeableWeightKg: Number((chargeableWeightGrams / 1000).toFixed(3)),
    };
  }

  let itemsWeightGrams = 0;
  let lengthCm = 0;
  let breadthCm = 0;
  let heightCm = 0;

  for (const item of items) {
    const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
    const w = posNum(item.weight_grams, DEFAULT_ITEM_DIMENSIONS.weight_grams);
    const l = posNum(item.length_cm, DEFAULT_ITEM_DIMENSIONS.length_cm);
    const b = posNum(item.breadth_cm, DEFAULT_ITEM_DIMENSIONS.breadth_cm);
    const h = posNum(item.height_cm, DEFAULT_ITEM_DIMENSIONS.height_cm);

    itemsWeightGrams += Math.round(w * qty);
    lengthCm = Math.max(lengthCm, l);
    breadthCm = Math.max(breadthCm, b);
    heightCm = Number((heightCm + h * qty).toFixed(2));
  }

  const actualWeightGrams = itemsWeightGrams + PACKAGING_TARE_GRAMS;
  const volumetricWeightGrams = computeVolumetricWeightGrams(lengthCm, breadthCm, heightCm);
  const chargeableWeightGrams = Math.max(actualWeightGrams, volumetricWeightGrams);

  return {
    itemsWeightGrams,
    packagingTareGrams: PACKAGING_TARE_GRAMS,
    actualWeightGrams,
    lengthCm: Number(lengthCm.toFixed(2)),
    breadthCm: Number(breadthCm.toFixed(2)),
    heightCm: Number(heightCm.toFixed(2)),
    volumetricWeightGrams,
    chargeableWeightGrams,
    chargeableWeightKg: Number((chargeableWeightGrams / 1000).toFixed(3)),
  };
}

/**
 * Recomputes package metrics when an admin explicitly overrides total package weight
 * and/or box dimensions inside the dispatch screen.
 */
export function applyPackageOverrides(
  base: OrderPackageMetrics,
  overrides?: {
    weight_grams?: number | null;
    length_cm?: number | null;
    breadth_cm?: number | null;
    height_cm?: number | null;
  } | null,
): OrderPackageMetrics {
  const actualWeightGrams = posNum(overrides?.weight_grams, base.actualWeightGrams);
  const lengthCm = posNum(overrides?.length_cm, base.lengthCm);
  const breadthCm = posNum(overrides?.breadth_cm, base.breadthCm);
  const heightCm = posNum(overrides?.height_cm, base.heightCm);
  const volumetricWeightGrams = computeVolumetricWeightGrams(lengthCm, breadthCm, heightCm);
  const chargeableWeightGrams = Math.max(actualWeightGrams, volumetricWeightGrams);

  return {
    ...base,
    actualWeightGrams: Math.round(actualWeightGrams),
    lengthCm: Number(lengthCm.toFixed(2)),
    breadthCm: Number(breadthCm.toFixed(2)),
    heightCm: Number(heightCm.toFixed(2)),
    volumetricWeightGrams,
    chargeableWeightGrams: Math.round(chargeableWeightGrams),
    chargeableWeightKg: Number((chargeableWeightGrams / 1000).toFixed(3)),
  };
}
