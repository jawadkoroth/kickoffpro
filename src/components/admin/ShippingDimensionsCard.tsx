'use client';

import {
  APPAREL_DIMENSION_PRESETS,
  computeVolumetricWeightGrams,
} from '@/lib/shipping/packageMetrics';
import styles from './productEditor.module.css';

interface ShippingDimensionsCardProps {
  weightGrams: string;
  lengthCm: string;
  breadthCm: string;
  heightCm: string;
  onChange: (patch: {
    weightGrams?: string;
    lengthCm?: string;
    breadthCm?: string;
    heightCm?: string;
  }) => void;
}

export default function ShippingDimensionsCard({
  weightGrams,
  lengthCm,
  breadthCm,
  heightCm,
  onChange,
}: ShippingDimensionsCardProps) {
  const wNum = Number(weightGrams) || 0;
  const lNum = Number(lengthCm) || 0;
  const bNum = Number(breadthCm) || 0;
  const hNum = Number(heightCm) || 0;
  const volGrams =
    lNum > 0 && bNum > 0 && hNum > 0 ? computeVolumetricWeightGrams(lNum, bNum, hNum) : 0;
  const chargeableGrams = Math.max(wNum, volGrams);

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div>
          <h2 className={styles.cardTitle}>Shipping Package Specs</h2>
          <p className={styles.cardDesc}>
            Used to calculate multi-item package weight and live courier rates.
          </p>
        </div>
      </div>

      <div className={styles.fieldStack}>
        <div className={styles.chipRow}>
          <span className={styles.labelHint}>Presets:</span>
          {APPAREL_DIMENSION_PRESETS.map((preset) => {
            const isMatch =
              Number(weightGrams) === preset.weight_grams &&
              Number(lengthCm) === preset.length_cm &&
              Number(breadthCm) === preset.breadth_cm &&
              Number(heightCm) === preset.height_cm;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  onChange({
                    weightGrams: String(preset.weight_grams),
                    lengthCm: String(preset.length_cm),
                    breadthCm: String(preset.breadth_cm),
                    heightCm: String(preset.height_cm),
                  })
                }
                className={`${styles.chipBtn} ${isMatch ? styles.chipBtnActive : ''}`}
                title={`${preset.weight_grams}g · ${preset.length_cm} × ${preset.breadth_cm} × ${preset.height_cm} cm`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className={styles.fieldRow4}>
          <div>
            <label className={styles.label}>Weight (g)</label>
            <input
              type="number"
              min="1"
              step="1"
              required
              className={`${styles.input} ${styles.inputNum}`}
              value={weightGrams}
              onChange={(e) => onChange({ weightGrams: e.target.value })}
              placeholder="300"
            />
          </div>
          <div>
            <label className={styles.label}>Length (cm)</label>
            <input
              type="number"
              min="0.1"
              step="0.1"
              required
              className={`${styles.input} ${styles.inputNum}`}
              value={lengthCm}
              onChange={(e) => onChange({ lengthCm: e.target.value })}
              placeholder="26"
            />
          </div>
          <div>
            <label className={styles.label}>Breadth (cm)</label>
            <input
              type="number"
              min="0.1"
              step="0.1"
              required
              className={`${styles.input} ${styles.inputNum}`}
              value={breadthCm}
              onChange={(e) => onChange({ breadthCm: e.target.value })}
              placeholder="20"
            />
          </div>
          <div>
            <label className={styles.label}>Height (cm)</label>
            <input
              type="number"
              min="0.1"
              step="0.1"
              required
              className={`${styles.input} ${styles.inputNum}`}
              value={heightCm}
              onChange={(e) => onChange({ heightCm: e.target.value })}
              placeholder="3"
            />
          </div>
        </div>

        <div className={styles.readoutBar}>
          <span>
            Actual: <strong>{wNum > 0 ? `${wNum}g` : '—'}</strong>
          </span>
          <span>
            Volumetric (L×B×H÷5000): <strong>{volGrams > 0 ? `${volGrams}g` : '—'}</strong>
          </span>
          <span>
            Chargeable:{' '}
            <strong style={{ color: '#0f172a' }}>
              {chargeableGrams > 0
                ? `${chargeableGrams}g (${(chargeableGrams / 1000).toFixed(2)} kg)`
                : '—'}
            </strong>
          </span>
        </div>
      </div>
    </section>
  );
}
