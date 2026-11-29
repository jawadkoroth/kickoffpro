'use client';

import {
  APPAREL_DIMENSION_PRESETS,
  computeVolumetricWeightGrams,
} from '@/lib/shipping/packageMetrics';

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
    <div className="card" style={{ marginBottom: 'var(--space-4)' }}>
      <div style={{ marginBottom: 'var(--space-3)' }}>
        <label className="input-label" style={{ margin: 0 }}>
          Shipping Package Specs (Weight &amp; Dimensions)
        </label>
        <p className="text-xs text-muted" style={{ margin: '2px 0 0 0' }}>
          Used to calculate accurate multi-item package weight &amp; live courier rates.
        </p>
      </div>

      {/* 1-click apparel presets */}
      <div
        style={{
          display: 'flex',
          gap: 6,
          flexWrap: 'wrap',
          alignItems: 'center',
          marginBottom: 'var(--space-3)',
        }}
      >
        <span className="text-xs text-muted">Quick presets:</span>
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
              style={{
                fontSize: '0.7rem',
                fontWeight: isMatch ? 700 : 500,
                padding: '4px 10px',
                borderRadius: 999,
                border: isMatch ? '1px solid var(--brand-blue)' : '1px solid var(--border-color)',
                background: isMatch ? 'rgba(47, 169, 245, 0.14)' : 'var(--bg-input)',
                color: isMatch ? 'var(--brand-blue)' : 'var(--text-secondary)',
                cursor: 'pointer',
              }}
              title={`${preset.weight_grams}g · ${preset.length_cm} × ${preset.breadth_cm} × ${preset.height_cm} cm`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
          gap: 'var(--space-3)',
        }}
      >
        <div className="input-group">
          <label className="input-label" style={{ fontSize: '0.7rem' }}>
            Weight (grams)
          </label>
          <input
            type="number"
            min="1"
            step="1"
            required
            className="input-field"
            value={weightGrams}
            onChange={(e) => onChange({ weightGrams: e.target.value })}
            placeholder="300"
          />
        </div>
        <div className="input-group">
          <label className="input-label" style={{ fontSize: '0.7rem' }}>
            Length (cm)
          </label>
          <input
            type="number"
            min="0.1"
            step="0.1"
            required
            className="input-field"
            value={lengthCm}
            onChange={(e) => onChange({ lengthCm: e.target.value })}
            placeholder="26"
          />
        </div>
        <div className="input-group">
          <label className="input-label" style={{ fontSize: '0.7rem' }}>
            Breadth (cm)
          </label>
          <input
            type="number"
            min="0.1"
            step="0.1"
            required
            className="input-field"
            value={breadthCm}
            onChange={(e) => onChange({ breadthCm: e.target.value })}
            placeholder="20"
          />
        </div>
        <div className="input-group">
          <label className="input-label" style={{ fontSize: '0.7rem' }}>
            Height (cm)
          </label>
          <input
            type="number"
            min="0.1"
            step="0.1"
            required
            className="input-field"
            value={heightCm}
            onChange={(e) => onChange({ heightCm: e.target.value })}
            placeholder="3"
          />
        </div>
      </div>

      {/* Live Actual vs Volumetric Weight Readout */}
      <div
        style={{
          marginTop: 'var(--space-3)',
          padding: '8px 12px',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--bg-input)',
          border: '1px solid var(--border-color)',
          display: 'flex',
          gap: 16,
          flexWrap: 'wrap',
          fontSize: '0.75rem',
        }}
      >
        <span>
          Actual: <strong>{wNum > 0 ? `${wNum}g` : '—'}</strong>
        </span>
        <span>
          Volumetric (L×B×H÷5000): <strong>{volGrams > 0 ? `${volGrams}g` : '—'}</strong>
        </span>
        <span style={{ color: 'var(--text-muted)' }}>
          Chargeable Slab: <strong style={{ color: 'var(--text-primary)' }}>{chargeableGrams > 0 ? `${chargeableGrams}g (${(chargeableGrams / 1000).toFixed(2)} kg)` : '—'}</strong>
        </span>
      </div>
    </div>
  );
}
