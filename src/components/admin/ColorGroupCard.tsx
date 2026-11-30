'use client';

import { useState, useEffect } from 'react';
import { Sparkles } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getPublicUrl } from '@/lib/media';
import { extractProductColors } from '@/lib/catalog/extractProductColors';
import {
  getSwatchBackground,
  normalizeHexColor,
  normalizeStyleGroup,
} from '@/lib/catalog/colorSwatches';
import styles from './productEditor.module.css';

interface ColorGroupCardProps {
  category: string;
  variety: string;
  styleGroup: string;
  colorName: string;
  colorHex: string;
  colorSecondaryHex: string;
  primaryImagePath?: string;
  onChange: (patch: {
    styleGroup?: string;
    colorName?: string;
    colorHex?: string;
    colorSecondaryHex?: string;
  }) => void;
  onManualColorEdit?: () => void;
}

export default function ColorGroupCard({
  category,
  variety,
  styleGroup,
  colorName,
  colorHex,
  colorSecondaryHex,
  primaryImagePath,
  onChange,
  onManualColorEdit,
}: ColorGroupCardProps) {
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [detectNote, setDetectNote] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function fetchGroups() {
      try {
        const supabase = createClient();
        let query = supabase
          .from('products')
          .select('style_group, category, variety')
          .not('style_group', 'is', null)
          .limit(100);
        if (category) {
          query = query.eq('category', category);
        }
        const { data } = await query;
        if (cancelled || !data) return;

        const exact: string[] = [];
        const rest: string[] = [];
        const normVar = variety.trim().toLowerCase();
        for (const r of data as Array<{ style_group: string | null; variety: string | null }>) {
          const g = r.style_group?.trim();
          if (!g) continue;
          if (normVar && (r.variety || '').trim().toLowerCase() === normVar) {
            if (!exact.includes(g)) exact.push(g);
          } else if (!rest.includes(g) && !exact.includes(g)) {
            rest.push(g);
          }
        }
        setSuggestions([...exact, ...rest].slice(0, 10));
      } catch {
        // Non-fatal suggestion lookup
      }
    }
    fetchGroups();
    return () => {
      cancelled = true;
    };
  }, [category, variety]);

  const cleanPrimary = normalizeHexColor(colorHex) ?? '#111827';
  const cleanSecondary = normalizeHexColor(colorSecondaryHex);
  const hasSecondary = Boolean(cleanSecondary || colorSecondaryHex.trim());

  async function handleAutoDetect() {
    if (!primaryImagePath) {
      setDetectNote('Upload a primary product image first.');
      return;
    }
    setDetecting(true);
    setDetectNote('');
    try {
      const url = getPublicUrl(primaryImagePath);
      const res = await extractProductColors(url);
      if (!res) {
        setDetectNote('Could not read pixels from image (try re-uploading).');
      } else {
        onChange({
          colorHex: res.primaryHex,
          colorSecondaryHex: res.secondaryHex ?? '',
        });
        setDetectNote(
          res.secondaryHex
            ? `Detected two-tone: ${res.primaryHex} / ${res.secondaryHex}`
            : `Detected primary: ${res.primaryHex}`,
        );
      }
    } catch {
      setDetectNote('Auto-detection unavailable for this image.');
    } finally {
      setDetecting(false);
    }
  }

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div>
          <h2 className={styles.cardTitle}>Color &amp; Model Grouping</h2>
          <p className={styles.cardDesc}>
            Link different colorways of the same model using one Style Group key.
          </p>
        </div>

        <button
          type="button"
          className={styles.btnSecondary}
          onClick={handleAutoDetect}
          disabled={detecting || !primaryImagePath}
        >
          <Sparkles size={13} />
          {detecting ? 'Detecting...' : 'Auto-detect color'}
        </button>
      </div>

      <div className={styles.fieldStack}>
        {detectNote && <p className={styles.detectNote}>{detectNote}</p>}

        <div>
          <label className={styles.label}>Model / Style Group</label>
          <input
            className={styles.input}
            list="style-group-suggestions"
            value={styleGroup}
            onChange={(e) => onChange({ styleGroup: e.target.value })}
            onBlur={() => {
              if (styleGroup.trim()) {
                onChange({ styleGroup: normalizeStyleGroup(styleGroup) });
              }
            }}
            placeholder="e.g. classic-ringer-tee"
          />
          <datalist id="style-group-suggestions">
            {suggestions.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </div>

        {suggestions.length > 0 && (
          <div className={styles.chipRow}>
            <span className={styles.labelHint}>Existing models:</span>
            {suggestions.map((g) => {
              const active = normalizeStyleGroup(styleGroup) === g;
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => onChange({ styleGroup: g })}
                  className={`${styles.chipBtn} ${active ? styles.chipBtnActive : ''}`}
                >
                  {g}
                </button>
              );
            })}
          </div>
        )}

        <div>
          <label className={styles.label}>Color Name</label>
          <input
            className={styles.input}
            value={colorName}
            onChange={(e) => onChange({ colorName: e.target.value })}
            placeholder="e.g. Off-White & Navy"
          />
        </div>

        <div className={styles.swatchPanel}>
          <div className={styles.swatchPreviewRow}>
            <span
              aria-label="Swatch preview"
              className={styles.swatchDot}
              style={{
                background: colorHex.trim()
                  ? getSwatchBackground(cleanPrimary, cleanSecondary)
                  : '#f1f5f9',
              }}
            />
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a' }}>
                {colorName.trim() || 'Swatch Preview'}
              </div>
              <div className={styles.inputMono} style={{ fontSize: '0.71rem', color: '#64748b' }}>
                {colorHex.trim()
                  ? cleanSecondary
                    ? `${cleanPrimary} / ${cleanSecondary}`
                    : cleanPrimary
                  : 'Not set'}
              </div>
            </div>
          </div>

          <div className={styles.colorControlsRow}>
            <div className={styles.colorPickerPair}>
              <span className={styles.labelHint}>Primary</span>
              <input
                type="color"
                aria-label="Primary swatch color"
                className={styles.colorInputSwatch}
                value={cleanPrimary}
                onChange={(e) => {
                  onManualColorEdit?.();
                  onChange({ colorHex: e.target.value.toUpperCase() });
                }}
              />
              <input
                className={styles.colorHexInput}
                value={colorHex}
                onChange={(e) => {
                  onManualColorEdit?.();
                  onChange({ colorHex: e.target.value.toUpperCase() });
                }}
                placeholder="#F4F1EA"
              />
            </div>

            {hasSecondary ? (
              <div className={styles.colorPickerPair}>
                <span className={styles.labelHint}>Secondary</span>
                <input
                  type="color"
                  aria-label="Secondary swatch color"
                  className={styles.colorInputSwatch}
                  value={cleanSecondary ?? '#1E293B'}
                  onChange={(e) => {
                    onManualColorEdit?.();
                    onChange({ colorSecondaryHex: e.target.value.toUpperCase() });
                  }}
                />
                <input
                  className={styles.colorHexInput}
                  value={colorSecondaryHex}
                  onChange={(e) => {
                    onManualColorEdit?.();
                    onChange({ colorSecondaryHex: e.target.value.toUpperCase() });
                  }}
                  placeholder="#1E293B"
                />
                <button
                  type="button"
                  className={styles.btnGhostDanger}
                  onClick={() => {
                    onManualColorEdit?.();
                    onChange({ colorSecondaryHex: '' });
                  }}
                >
                  Clear
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={styles.chipBtn}
                onClick={() => {
                  onManualColorEdit?.();
                  onChange({ colorSecondaryHex: '#1E293B' });
                }}
              >
                + Two-Tone / Gradient
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
