'use client';

import { useState, useEffect } from 'react';
import {
  computeVolumetricWeightGrams,
  type OrderPackageMetrics,
} from '@/lib/shipping/packageMetrics';

export interface RateQuoteRow {
  provider: 'shiprocket' | 'delhivery';
  courier_id: string;
  courier_name: string;
  mode: 'Surface' | 'Air';
  shipping_mode?: 'Surface' | 'Express';
  total_charge: number;
  freight_charge: number;
  cod_charge: number;
  etd: string;
  estimated_days: number | null;
  rating: number | null;
  is_estimate: boolean;
}

export interface BookShipmentPayload {
  provider?: 'shiprocket' | 'delhivery';
  courier_id?: string;
  courier_name?: string;
  shipping_mode?: 'Surface' | 'Express';
  rate_inr?: number;
  weight_grams: number;
  length_cm: number;
  breadth_cm: number;
  height_cm: number;
}

function getRowKey(q: RateQuoteRow): string {
  return `${q.provider}:${q.courier_id}`;
}

export default function AutomatedRateBookingPanel({
  orderId,
  defaultMetrics,
  actionLoading,
  onBookQuote,
}: {
  orderId: string;
  defaultMetrics: OrderPackageMetrics;
  actionLoading: string;
  onBookQuote: (payload: BookShipmentPayload) => Promise<void>;
}) {
  const [weightGrams, setWeightGrams] = useState(String(defaultMetrics.actualWeightGrams));
  const [lengthCm, setLengthCm] = useState(String(defaultMetrics.lengthCm));
  const [breadthCm, setBreadthCm] = useState(String(defaultMetrics.breadthCm));
  const [heightCm, setHeightCm] = useState(String(defaultMetrics.heightCm));

  useEffect(() => {
    setWeightGrams(String(defaultMetrics.actualWeightGrams));
    setLengthCm(String(defaultMetrics.lengthCm));
    setBreadthCm(String(defaultMetrics.breadthCm));
    setHeightCm(String(defaultMetrics.heightCm));
  }, [
    defaultMetrics.actualWeightGrams,
    defaultMetrics.lengthCm,
    defaultMetrics.breadthCm,
    defaultMetrics.heightCm,
  ]);

  const [comparing, setComparing] = useState(false);
  const [quotes, setQuotes] = useState<RateQuoteRow[] | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [staleQuotes, setStaleQuotes] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [compareError, setCompareError] = useState('');

  const wVal = Math.max(1, Math.round(Number(weightGrams) || defaultMetrics.actualWeightGrams));
  const lVal = Math.max(0.1, Number(lengthCm) || defaultMetrics.lengthCm);
  const bVal = Math.max(0.1, Number(breadthCm) || defaultMetrics.breadthCm);
  const hVal = Math.max(0.1, Number(heightCm) || defaultMetrics.heightCm);
  const volGrams = computeVolumetricWeightGrams(lVal, bVal, hVal);
  const chargeableGrams = Math.max(wVal, volGrams);

  function handleDimensionEdit(setter: (val: string) => void, val: string) {
    setter(val);
    setSelectedKey(null);
    if (quotes !== null) {
      setStaleQuotes(true);
    }
  }

  async function handleCompareRates() {
    if (comparing) return;
    setComparing(true);
    setCompareError('');
    setWarnings([]);
    setSelectedKey(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/compare-rates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          weight_grams: wVal,
          length_cm: lVal,
          breadth_cm: bVal,
          height_cm: hVal,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setCompareError(data.error || 'Failed to fetch live courier rates');
        setQuotes([]);
      } else {
        setQuotes((data.quotes ?? []) as RateQuoteRow[]);
        setWarnings(Array.isArray(data.warnings) ? data.warnings : []);
        setStaleQuotes(false);
      }
    } catch {
      setCompareError('Network error while comparing rates');
    } finally {
      setComparing(false);
    }
  }

  // Compute exactly one CHEAPEST and one FASTEST row key
  const cheapestRow =
    quotes && quotes.length > 0
      ? quotes.reduce<RateQuoteRow>((best, q) => {
          if (q.total_charge < best.total_charge) return q;
          if (
            q.total_charge === best.total_charge &&
            (q.estimated_days ?? 99) < (best.estimated_days ?? 99)
          ) {
            return q;
          }
          return best;
        }, quotes[0])
      : null;
  const cheapestKey = cheapestRow ? getRowKey(cheapestRow) : null;

  const fastestRow =
    quotes
      ?.filter((q) => typeof q.estimated_days === 'number' && q.estimated_days > 0)
      .reduce<RateQuoteRow | null>((best, q) => {
        if (!best) return q;
        if ((q.estimated_days ?? 99) < (best.estimated_days ?? 99)) return q;
        if (q.estimated_days === best.estimated_days && q.total_charge < best.total_charge) {
          return q;
        }
        return best;
      }, null) ?? null;
  const fastestKey = fastestRow ? getRowKey(fastestRow) : null;

  const selectedQuote =
    !staleQuotes && selectedKey && quotes
      ? quotes.find((q) => getRowKey(q) === selectedKey) ?? null
      : null;

  const isBooking = actionLoading.startsWith('ship');
  const canBook = Boolean(selectedQuote) && !staleQuotes && !comparing && !isBooking;

  const bookButtonLabel = selectedQuote
    ? `Create Automated Shipment · ${selectedQuote.courier_name} (₹${selectedQuote.total_charge.toFixed(0)}${selectedQuote.is_estimate ? ' Est.' : ''})`
    : 'Create Automated Shipment';

  return (
    <div>
      <p className="text-xs text-muted" style={{ marginBottom: 'var(--space-3)' }}>
        1. Verify package specs &nbsp;→&nbsp; 2. Compare live rates &nbsp;→&nbsp; 3. Select a courier and book.
      </p>

      {/* Editable Package Specs */}
      <div
        style={{
          padding: '12px',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--bg-input)',
          border: '1px solid var(--border-color)',
          marginBottom: 'var(--space-3)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 10,
          }}
        >
          <span
            style={{
              fontSize: '0.6875rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: 'var(--text-muted)',
            }}
          >
            Package Specs
          </span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: '0.6875rem' }}>
            <span
              style={{
                padding: '2px 7px',
                borderRadius: 4,
                background: 'var(--bg-tertiary)',
                color: 'var(--text-secondary)',
              }}
            >
              Actual: {wVal}g
            </span>
            <span
              style={{
                padding: '2px 7px',
                borderRadius: 4,
                background: 'var(--bg-tertiary)',
                color: 'var(--text-secondary)',
              }}
            >
              Volumetric: {volGrams}g
            </span>
            <span
              style={{
                padding: '2px 7px',
                borderRadius: 4,
                background: 'rgba(212,175,55,0.14)',
                border: '1px solid rgba(212,175,55,0.35)',
                color: 'var(--gold, #D4AF37)',
                fontWeight: 700,
              }}
            >
              Chargeable: {chargeableGrams}g ({(chargeableGrams / 1000).toFixed(2)} kg)
            </span>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(95px, 1fr))', gap: 8 }}>
          <div>
            <label className="text-xs text-muted" style={{ display: 'block', marginBottom: 4 }}>
              Weight (g)
            </label>
            <input
              type="number"
              min="1"
              className="input-field"
              value={weightGrams}
              onChange={(e) => handleDimensionEdit(setWeightGrams, e.target.value)}
              style={{ padding: '6px 8px', fontSize: '0.8125rem' }}
            />
          </div>
          <div>
            <label className="text-xs text-muted" style={{ display: 'block', marginBottom: 4 }}>
              Length (cm)
            </label>
            <input
              type="number"
              min="0.1"
              step="0.1"
              className="input-field"
              value={lengthCm}
              onChange={(e) => handleDimensionEdit(setLengthCm, e.target.value)}
              style={{ padding: '6px 8px', fontSize: '0.8125rem' }}
            />
          </div>
          <div>
            <label className="text-xs text-muted" style={{ display: 'block', marginBottom: 4 }}>
              Breadth (cm)
            </label>
            <input
              type="number"
              min="0.1"
              step="0.1"
              className="input-field"
              value={breadthCm}
              onChange={(e) => handleDimensionEdit(setBreadthCm, e.target.value)}
              style={{ padding: '6px 8px', fontSize: '0.8125rem' }}
            />
          </div>
          <div>
            <label className="text-xs text-muted" style={{ display: 'block', marginBottom: 4 }}>
              Height (cm)
            </label>
            <input
              type="number"
              min="0.1"
              step="0.1"
              className="input-field"
              value={heightCm}
              onChange={(e) => handleDimensionEdit(setHeightCm, e.target.value)}
              style={{ padding: '6px 8px', fontSize: '0.8125rem' }}
            />
          </div>
        </div>
      </div>

      {/* Compare Rates Button */}
      <button
        type="button"
        className={`btn btn-secondary ${comparing ? 'btn-loading' : ''}`}
        onClick={handleCompareRates}
        disabled={comparing || isBooking}
        style={{ width: '100%' }}
      >
        {comparing ? 'Fetching Live Rates...' : '⚡ Compare Live Rates'}
      </button>

      {compareError && (
        <div
          style={{
            marginTop: 10,
            padding: '8px 10px',
            borderRadius: 4,
            background: 'rgba(239,68,68,0.12)',
            border: '1px solid rgba(239,68,68,0.35)',
            color: '#EF4444',
            fontSize: '0.75rem',
          }}
        >
          {compareError}
        </div>
      )}

      {warnings.length > 0 && (
        <div
          style={{
            marginTop: 10,
            padding: '8px 10px',
            borderRadius: 4,
            background: 'rgba(245,158,11,0.12)',
            border: '1px solid rgba(245,158,11,0.35)',
            color: '#F59E0B',
            fontSize: '0.75rem',
          }}
        >
          {warnings.map((w, i) => (
            <div key={i}>⚠ {w}</div>
          ))}
        </div>
      )}

      {staleQuotes && (
        <div
          style={{
            marginTop: 10,
            padding: '8px 10px',
            borderRadius: 4,
            background: 'rgba(245,158,11,0.12)',
            border: '1px solid rgba(245,158,11,0.35)',
            color: '#F59E0B',
            fontSize: '0.75rem',
            fontWeight: 600,
          }}
        >
          Package specs changed — click <strong>Compare Live Rates</strong> again to refresh quotes before booking.
        </div>
      )}

      {/* Live Rate Comparison Table (Radio-selectable rows) */}
      {quotes !== null && (
        <div style={{ marginTop: 14 }}>
          {quotes.length === 0 ? (
            <div
              style={{
                padding: '12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-input)',
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
                textAlign: 'center',
              }}
            >
              No live courier quotes returned for this destination pincode. Please check pincode or use Option B: Manual.
            </div>
          ) : (
            <div
              style={{
                overflowX: 'auto',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                opacity: staleQuotes ? 0.55 : 1,
                transition: 'opacity 0.15s ease',
              }}
            >
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem' }}>
                <thead>
                  <tr
                    style={{
                      background: 'var(--bg-input)',
                      textAlign: 'left',
                      color: 'var(--text-muted)',
                      fontSize: '0.6875rem',
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                    }}
                  >
                    <th style={{ padding: '8px 10px' }}>Courier</th>
                    <th style={{ padding: '8px 10px' }}>Mode</th>
                    <th style={{ padding: '8px 10px' }}>ETA</th>
                    <th style={{ padding: '8px 10px' }}>Rate</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>Select</th>
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((q) => {
                    const rowKey = getRowKey(q);
                    const isCheapest = rowKey === cheapestKey;
                    const isFastest = rowKey === fastestKey;
                    const isSelected = !staleQuotes && selectedKey === rowKey;
                    return (
                      <tr
                        key={rowKey}
                        onClick={() => {
                          if (!staleQuotes) setSelectedKey(rowKey);
                        }}
                        style={{
                          borderTop: '1px solid var(--border-color)',
                          background: isSelected ? 'rgba(212, 175, 55, 0.12)' : 'transparent',
                          cursor: staleQuotes ? 'not-allowed' : 'pointer',
                          transition: 'background 0.15s ease',
                        }}
                      >
                        <td style={{ padding: '9px 10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span
                              style={{
                                fontSize: '0.625rem',
                                fontWeight: 700,
                                padding: '1px 5px',
                                borderRadius: 3,
                                background:
                                  q.provider === 'shiprocket'
                                    ? 'rgba(99,102,241,0.16)'
                                    : 'rgba(59,130,246,0.16)',
                                color: q.provider === 'shiprocket' ? '#818CF8' : '#60A5FA',
                                textTransform: 'uppercase',
                              }}
                            >
                              {q.provider}
                            </span>
                            <strong style={{ color: 'var(--text-primary)' }}>{q.courier_name}</strong>
                            {isCheapest && (
                              <span
                                style={{
                                  fontSize: '0.625rem',
                                  fontWeight: 800,
                                  padding: '1px 6px',
                                  borderRadius: 999,
                                  background: 'rgba(34,197,94,0.18)',
                                  color: '#4ADE80',
                                }}
                              >
                                CHEAPEST
                              </span>
                            )}
                            {isFastest && (
                              <span
                                style={{
                                  fontSize: '0.625rem',
                                  fontWeight: 800,
                                  padding: '1px 6px',
                                  borderRadius: 999,
                                  background: 'rgba(212,175,55,0.2)',
                                  color: '#D4AF37',
                                }}
                              >
                                FASTEST
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ padding: '9px 10px', color: 'var(--text-secondary)' }}>
                          {q.mode}
                        </td>
                        <td style={{ padding: '9px 10px', color: 'var(--text-secondary)' }}>
                          {q.etd}
                        </td>
                        <td style={{ padding: '9px 10px' }}>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                            ₹{q.total_charge.toFixed(0)}
                            {q.is_estimate && (
                              <span className="text-muted" style={{ fontWeight: 400, marginLeft: 3 }}>
                                Est.
                              </span>
                            )}
                          </div>
                          {q.cod_charge > 0 && (
                            <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                              ₹{q.freight_charge.toFixed(0)} + COD ₹{q.cod_charge.toFixed(0)}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '9px 10px', textAlign: 'right' }}>
                          <input
                            type="radio"
                            name="selected_courier_quote"
                            aria-label={`Select ${q.courier_name}`}
                            checked={isSelected}
                            disabled={staleQuotes}
                            onChange={() => setSelectedKey(rowKey)}
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              width: 16,
                              height: 16,
                              accentColor: 'var(--gold, #D4AF37)',
                              cursor: staleQuotes ? 'not-allowed' : 'pointer',
                            }}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Single Confirmation CTA (disabled until live rates fetched + row selected) */}
      <button
        type="button"
        className={`btn btn-primary ${isBooking ? 'btn-loading' : ''}`}
        disabled={!canBook}
        onClick={() => {
          if (!selectedQuote) return;
          onBookQuote({
            provider: selectedQuote.provider,
            courier_id:
              selectedQuote.provider === 'shiprocket' ? selectedQuote.courier_id : undefined,
            courier_name: selectedQuote.courier_name,
            shipping_mode:
              selectedQuote.shipping_mode ?? (selectedQuote.mode === 'Air' ? 'Express' : 'Surface'),
            rate_inr: selectedQuote.total_charge,
            weight_grams: wVal,
            length_cm: lVal,
            breadth_cm: bVal,
            height_cm: hVal,
          });
        }}
        style={{
          width: '100%',
          marginTop: 14,
          opacity: canBook ? 1 : 0.48,
          cursor: canBook ? 'pointer' : 'not-allowed',
        }}
      >
        {bookButtonLabel}
      </button>
    </div>
  );
}
