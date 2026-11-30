'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { formatIstDateTime } from '@/lib/broadcast/templates';
import styles from './BroadcastAudienceDrawer.module.css';

type SegmentKey = 'all' | 'newsletter' | 'customers' | 'opted_in_buyers' | 'suppressed';

interface DirectoryItem {
  email: string;
  firstName: string | null;
  inNewsletter: boolean;
  isCustomer: boolean;
  acceptsMarketing: boolean;
  suppressed: boolean;
  suppressionReason: string | null;
  suppressionSource: string | null;
  sourceLabel: string;
  lastSeenAt: string | null;
}

interface SegmentCounts {
  all: number;
  newsletter: number;
  customers: number;
  opted_in_buyers: number;
  suppressed: number;
}

interface BroadcastAudienceDrawerProps {
  open: boolean;
  onClose: () => void;
  onDirectoryChanged: () => void;
}

const SEGMENT_TABS: Array<{ id: SegmentKey; label: string }> = [
  { id: 'all', label: 'All Active' },
  { id: 'newsletter', label: 'Newsletter' },
  { id: 'customers', label: 'Past Customers' },
  { id: 'opted_in_buyers', label: 'Opted-In Buyers' },
  { id: 'suppressed', label: 'Suppressed' },
];

export default function BroadcastAudienceDrawer({
  open,
  onClose,
  onDirectoryChanged,
}: BroadcastAudienceDrawerProps) {
  const [segment, setSegment] = useState<SegmentKey>('all');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<DirectoryItem[]>([]);
  const [counts, setCounts] = useState<SegmentCounts>({
    all: 0,
    newsletter: 0,
    customers: 0,
    opted_in_buyers: 0,
    suppressed: 0,
  });
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [newEmail, setNewEmail] = useState('');
  const [mutatingEmail, setMutatingEmail] = useState<string | null>(null);
  const [addingSubscriber, setAddingSubscriber] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
    }, 220);
    return () => clearTimeout(timer);
  }, [query]);

  const fetchDirectory = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        segment,
        page: String(page),
        limit: '40',
      });
      if (debouncedQuery) params.set('q', debouncedQuery);

      const res = await fetch(`/api/admin/broadcast/audience?${params.toString()}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'Failed to load audience directory.');
        return;
      }

      setItems(data.items || []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
      if (data.segmentCounts) setCounts(data.segmentCounts);
    } catch {
      setErrorMsg('Network error loading audience directory.');
    } finally {
      setLoading(false);
    }
  }, [open, segment, page, debouncedQuery]);

  useEffect(() => {
    fetchDirectory();
  }, [fetchDirectory]);

  if (!open) return null;

  async function handleAddSubscriber(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newEmail.trim().toLowerCase();
    if (!cleaned) return;
    setAddingSubscriber(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/broadcast/audience', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add_subscriber', email: cleaned }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'Could not add subscriber.');
        return;
      }
      setNewEmail('');
      setFeedback(data.message || `${cleaned} added.`);
      await fetchDirectory();
      onDirectoryChanged();
    } catch {
      setErrorMsg('Network error adding subscriber.');
    } finally {
      setAddingSubscriber(false);
    }
  }

  async function handleToggleSuppression(email: string, suppress: boolean) {
    setMutatingEmail(email);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/broadcast/audience', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: suppress ? 'suppress' : 'unsuppress',
          email,
          reason: suppress ? 'admin_manual' : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'Could not update suppression state.');
        return;
      }
      setFeedback(data.message || 'Audience updated.');
      await fetchDirectory();
      onDirectoryChanged();
    } catch {
      setErrorMsg('Network error updating suppression state.');
    } finally {
      setMutatingEmail(null);
    }
  }

  const csvParams = new URLSearchParams({ segment, format: 'csv' });
  if (debouncedQuery) csvParams.set('q', debouncedQuery);

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div>
            <h2 className={styles.headerTitle}>Audience Directory &amp; Suppressions</h2>
            <p className={styles.headerSubtitle}>
              Inspect verified subscribers, past customers, opted-in buyers, and opt-outs.
            </p>
          </div>
          <div className={styles.headerActions}>
            <a
              href={`/api/admin/broadcast/audience?${csvParams.toString()}`}
              className={styles.btnSecondary}
            >
              <Download size={14} />
              Export CSV ({segment})
            </a>
            <button
              type="button"
              onClick={onClose}
              className={styles.closeButton}
              aria-label="Close audience directory"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className={styles.tabsBar}>
          {SEGMENT_TABS.map((tab) => {
            const active = segment === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSegment(tab.id);
                  setPage(1);
                }}
                className={`${styles.tabBtn} ${active ? styles.tabBtnActive : ''}`}
              >
                <span>{tab.label}</span>
                <span className={`${styles.tabCount} ${active ? styles.tabCountActive : ''}`}>
                  {counts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>

        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Search size={14} className={styles.searchIcon} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search email, first name, or source..."
              className={`${styles.input} ${styles.searchInput}`}
            />
          </div>

          <form onSubmit={handleAddSubscriber} className={styles.addForm}>
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Manually add subscriber email..."
              className={styles.input}
            />
            <button
              type="submit"
              disabled={addingSubscriber || !newEmail.trim()}
              className={styles.btnPrimary}
            >
              <Plus size={14} />
              {addingSubscriber ? 'Adding...' : 'Add Subscriber'}
            </button>
          </form>
        </div>

        {errorMsg && (
          <div className={`${styles.feedbackBar} ${styles.feedbackError}`}>{errorMsg}</div>
        )}
        {feedback && (
          <div className={`${styles.feedbackBar} ${styles.feedbackSuccess}`}>{feedback}</div>
        )}

        <div className={styles.tableScroll}>
          {loading ? (
            <div className={styles.emptyState}>Loading directory...</div>
          ) : items.length === 0 ? (
            <div className={styles.emptyState}>No contacts found in this segment.</div>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>First Name</th>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Last Activity</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const isBusy = mutatingEmail === item.email;
                  return (
                    <tr key={item.email}>
                      <td className={styles.emailCell}>{item.email}</td>
                      <td>{item.firstName || '—'}</td>
                      <td>{item.sourceLabel}</td>
                      <td>
                        {item.suppressed ? (
                          <span className={`${styles.statusBadge} ${styles.statusSuppressed}`}>
                            <ShieldAlert size={12} />
                            {item.suppressionReason || 'suppressed'}
                          </span>
                        ) : (
                          <span className={`${styles.statusBadge} ${styles.statusActive}`}>
                            <ShieldCheck size={12} />
                            Active
                          </span>
                        )}
                      </td>
                      <td className={styles.dateCell}>{formatIstDateTime(item.lastSeenAt)}</td>
                      <td className={styles.actionCell}>
                        {item.suppressed ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleSuppression(item.email, false)}
                            className={styles.btnUnsuppress}
                          >
                            {isBusy ? 'Working...' : 'Unsuppress'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleSuppression(item.email, true)}
                            className={styles.btnSuppress}
                          >
                            {isBusy ? 'Working...' : 'Suppress'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className={styles.footer}>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            Showing {items.length} of {total} contacts
          </span>
          <div className={styles.pagination}>
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className={styles.btnSecondary}
            >
              Prev
            </button>
            <span>
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className={styles.btnSecondary}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
