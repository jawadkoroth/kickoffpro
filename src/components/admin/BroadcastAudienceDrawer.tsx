'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { formatIstDateTime } from '@/lib/broadcast/templates';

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
  { id: 'customers', label: 'All Customers' },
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Audience Directory &amp; Suppressions
            </h2>
            <p className="text-xs text-slate-500">
              Inspect verified subscribers, customers, opted-in buyers, and marketing opt-outs.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`/api/admin/broadcast/audience?${csvParams.toString()}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV ({segment})
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label="Close audience directory"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Segment Tabs */}
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-white px-5 py-2.5">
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
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {counts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search + Manual Add Bar */}
        <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50/60 px-5 py-3 md:grid-cols-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by email, first name, or source..."
              className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
            />
          </div>

          <form onSubmit={handleAddSubscriber} className="flex items-center gap-2">
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Manually add subscriber email..."
              className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={addingSubscriber || !newEmail.trim()}
              className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {addingSubscriber ? 'Adding...' : 'Add Subscriber'}
            </button>
          </form>
        </div>

        {/* Feedback / Errors */}
        {(errorMsg || feedback) && (
          <div className="border-b border-slate-200 px-5 py-2">
            {errorMsg && <p className="text-xs font-medium text-red-700">{errorMsg}</p>}
            {feedback && <p className="text-xs font-medium text-emerald-700">{feedback}</p>}
          </div>
        )}

        {/* Directory Table */}
        <div className="flex-1 overflow-auto">
          {loading ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Loading directory...
            </div>
          ) : items.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No contacts found in this segment.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-2.5">Email</th>
                  <th className="px-4 py-2.5">First Name</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Last Activity</th>
                  <th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => {
                  const isBusy = mutatingEmail === item.email;
                  return (
                    <tr key={item.email} className="hover:bg-slate-50">
                      <td className="px-5 py-2.5 font-mono text-[12px] text-slate-900">
                        {item.email}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {item.firstName || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {item.sourceLabel}
                      </td>
                      <td className="px-4 py-2.5">
                        {item.suppressed ? (
                          <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">
                            <ShieldAlert className="h-3 w-3" />
                            {item.suppressionReason || 'suppressed'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            <ShieldCheck className="h-3 w-3" />
                            Active
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 tabular-nums">
                        {formatIstDateTime(item.lastSeenAt)}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        {item.suppressed ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleSuppression(item.email, false)}
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {isBusy ? 'Working...' : 'Unsuppress'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleSuppression(item.email, true)}
                            className="rounded border border-red-200 bg-white px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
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

        {/* Footer Pagination */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-2.5 text-xs text-slate-600">
          <span className="tabular-nums">
            Showing {items.length} of {total} contacts
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Prev
            </button>
            <span className="tabular-nums text-slate-700">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
