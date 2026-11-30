'use client';

import { ArrowDown, ArrowUp, Plus, Trash2, Zap } from 'lucide-react';
import MediaUploader from '@/components/admin/MediaUploader';
import {
  QUALITY_PRESET_TEMPLATES,
  type QualityHighlightRow,
  type QualityPresetTemplate,
} from '@/lib/catalog/qualityTemplates';
import styles from './productEditor.module.css';

interface QualityHighlightsEditorProps {
  gsm: string;
  fabric: string;
  fit: string;
  modelInfo: string;
  onSpecsChange: (patch: {
    gsm?: string;
    fabric?: string;
    fit?: string;
    modelInfo?: string;
  }) => void;
  rows: QualityHighlightRow[];
  onRowsChange: (rows: QualityHighlightRow[]) => void;
}

export default function QualityHighlightsEditor({
  gsm,
  fabric,
  fit,
  modelInfo,
  onSpecsChange,
  rows,
  onRowsChange,
}: QualityHighlightsEditorProps) {
  function applyPreset(preset: QualityPresetTemplate) {
    onSpecsChange({
      gsm: preset.gsm,
      fabric: preset.fabric,
      fit: preset.fit,
      modelInfo: preset.modelInfo,
    });
    onRowsChange(preset.rows.map((r) => ({ ...r })));
  }

  function addRow() {
    onRowsChange([
      ...rows,
      { badge: 'DETAIL', title: '', subtitle: '', image: null },
    ]);
  }

  function updateRow(idx: number, patch: Partial<QualityHighlightRow>) {
    onRowsChange(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  function removeRow(idx: number) {
    onRowsChange(rows.filter((_, i) => i !== idx));
  }

  function moveRow(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= rows.length) return;
    const copy = [...rows];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    onRowsChange(copy);
  }

  return (
    <div className={styles.fieldStack}>
      <div>
        <div className={styles.fieldHeader}>
          <span className={styles.label}>Fabric &amp; Quality Templates</span>
          {rows.length > 0 && (
            <button
              type="button"
              className={styles.btnGhostDanger}
              onClick={() => onRowsChange([])}
            >
              Clear Rows
            </button>
          )}
        </div>
        <div className={styles.chipRow}>
          {QUALITY_PRESET_TEMPLATES.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={styles.btnSecondary}
              onClick={() => applyPreset(preset)}
            >
              <Zap size={12} />
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.fieldRow2}>
        <div>
          <label className={styles.label}>Fabric Weight (GSM)</label>
          <input
            className={styles.input}
            value={gsm}
            onChange={(e) => onSpecsChange({ gsm: e.target.value })}
            placeholder="e.g. 220 GSM"
          />
        </div>
        <div>
          <label className={styles.label}>Fabric Composition</label>
          <input
            className={styles.input}
            value={fabric}
            onChange={(e) => onSpecsChange({ fabric: e.target.value })}
            placeholder="e.g. 100% Combed Cotton"
          />
        </div>
        <div>
          <label className={styles.label}>Fit Type</label>
          <input
            className={styles.input}
            value={fit}
            onChange={(e) => onSpecsChange({ fit: e.target.value })}
            placeholder="e.g. Regular Everyday Fit"
          />
        </div>
        <div>
          <label className={styles.label}>Model Info</label>
          <input
            className={styles.input}
            value={modelInfo}
            onChange={(e) => onSpecsChange({ modelInfo: e.target.value })}
            placeholder={`e.g. Model is 5'10" wearing L`}
          />
        </div>
      </div>

      <div>
        <div className={styles.fieldHeader}>
          <div>
            <div className={styles.label}>
              Below-the-Fold Quality Showcase Rows ({rows.length})
            </div>
            <div className={styles.labelHint}>
              Displayed cleanly row-by-row on the product page. Leave empty to hide.
            </div>
          </div>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={addRow}
          >
            <Plus size={13} />
            Add Row
          </button>
        </div>

        {rows.length > 0 && (
          <div className={styles.fieldStack} style={{ marginTop: 10 }}>
            {rows.map((row, idx) => (
              <div key={idx} className={styles.highlightRowCard}>
                <div className={styles.highlightRowTop}>
                  <span className={styles.labelHint} style={{ fontWeight: 700 }}>
                    Row #{idx + 1}
                  </span>
                  <div className={styles.chipRow}>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      style={{ padding: '4px 7px' }}
                      disabled={idx === 0}
                      onClick={() => moveRow(idx, -1)}
                      aria-label="Move row up"
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      style={{ padding: '4px 7px' }}
                      disabled={idx === rows.length - 1}
                      onClick={() => moveRow(idx, 1)}
                      aria-label="Move row down"
                    >
                      <ArrowDown size={12} />
                    </button>
                    <button
                      type="button"
                      className={styles.btnGhostDanger}
                      onClick={() => removeRow(idx)}
                    >
                      <Trash2 size={12} />
                      Remove
                    </button>
                  </div>
                </div>

                <div className={styles.highlightBadgeInputGrid}>
                  <div>
                    <label className={styles.label}>Badge Label</label>
                    <input
                      className={styles.input}
                      value={row.badge}
                      onChange={(e) => updateRow(idx, { badge: e.target.value })}
                      placeholder="FABRIC"
                    />
                  </div>
                  <div>
                    <label className={styles.label}>Row Headline</label>
                    <input
                      className={styles.input}
                      value={row.title}
                      onChange={(e) => updateRow(idx, { title: e.target.value })}
                      placeholder="100% Super Combed Bio-Washed Cotton"
                    />
                  </div>
                </div>

                <div>
                  <label className={styles.label}>Detail Copy</label>
                  <textarea
                    className={styles.textarea}
                    rows={2}
                    value={row.subtitle}
                    onChange={(e) => updateRow(idx, { subtitle: e.target.value })}
                    placeholder="Concise explanation of fabric weight, breathability, shrinkage control, or stitch quality..."
                  />
                </div>

                <div>
                  <label className={styles.label}>Optional Visual / Swatch Photo</label>
                  <MediaUploader
                    value={row.image ? [row.image] : []}
                    onChange={(urls) => updateRow(idx, { image: urls[0] || null })}
                    folder="products"
                    maxFiles={1}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
