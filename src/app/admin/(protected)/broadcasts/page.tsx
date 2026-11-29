'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  CalendarClock,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  Link2,
  Monitor,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tag,
  Users,
  XCircle,
} from 'lucide-react';
import {
  renderBroadcastEmail,
  type BroadcastRenderMode,
} from '@/lib/email/templates/broadcastEmail';
import {
  BROADCAST_TEMPLATES,
  FULL_HTML_STARTER_EXAMPLE,
  formatIstDateTime,
  getDefaultIstScheduleInput,
  istDateTimeInputToUtcIso,
  type BroadcastTemplatePreset,
} from '@/lib/broadcast/templates';
import MediaUploader from '@/components/admin/MediaUploader';
import { getPublicUrl } from '@/lib/media';
import BroadcastAudienceDrawer from '@/components/admin/BroadcastAudienceDrawer';

type AudienceMode = 'all' | 'newsletter' | 'customers' | 'opted_in_buyers';

interface AudienceCounts {
  all: number;
  newsletter: number;
  customers: number;
  opted_in_buyers: number;
  suppressed: number;
}

interface ActiveCouponOption {
  id: string;
  code: string;
  summary: string;
}

interface CampaignRecord {
  id: string;
  name: string;
  subject: string;
  preview_text: string | null;
  body_html: string;
  render_mode?: BroadcastRenderMode | null;
  hero_image_url?: string | null;
  coupon_code?: string | null;
  cta_label: string | null;
  cta_url: string | null;
  audience_mode: AudienceMode;
  status: 'draft' | 'scheduled' | 'queued' | 'sending' | 'sent' | 'cancelled' | 'failed';
  scheduled_for?: string | null;
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  suppressed_count: number;
  last_error?: string | null;
  created_at: string;
  completed_at?: string | null;
}

const AUDIENCE_SEGMENTS: Array<{
  id: AudienceMode;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'all',
    title: 'All Active Audience',
    subtitle: 'Newsletter subscribers + all customer emails',
  },
  {
    id: 'newsletter',
    title: 'Newsletter Subscribers',
    subtitle: 'Footer & modal email signups only',
  },
  {
    id: 'customers',
    title: 'All Customers',
    subtitle: 'Every customer who placed an order',
  },
  {
    id: 'opted_in_buyers',
    title: 'Opted-In Buyers',
    subtitle: 'Customers who checked offers opt-in at checkout',
  },
];

const STATUS_BADGE: Record<CampaignRecord['status'], string> = {
  draft: 'border-slate-200 bg-slate-100 text-slate-700',
  scheduled: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  queued: 'border-amber-200 bg-amber-50 text-amber-700',
  sending: 'border-sky-200 bg-sky-50 text-sky-700',
  sent: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  cancelled: 'border-slate-200 bg-slate-100 text-slate-500',
  failed: 'border-red-200 bg-red-50 text-red-700',
};

const RENDER_MODE_LABEL: Record<BroadcastRenderMode, string> = {
  simple: 'Simple',
  body_html: 'Body HTML',
  full_html: 'Full HTML',
};

const DEFAULT_CTA_URL = 'https://www.kickoffpro.in/products';

export default function AdminBroadcastsPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignRecord[]>([]);
  const [counts, setCounts] = useState<AudienceCounts>({
    all: 0,
    newsletter: 0,
    customers: 0,
    opted_in_buyers: 0,
    suppressed: 0,
  });
  const [activeCoupons, setActiveCoupons] = useState<ActiveCouponOption[]>([]);
  const [adminEmail, setAdminEmail] = useState('');

  // Composer State
  const [audienceMode, setAudienceMode] = useState<AudienceMode>('all');
  const [renderMode, setRenderMode] = useState<BroadcastRenderMode>('simple');
  const [name, setName] = useState(BROADCAST_TEMPLATES[0].name);
  const [subject, setSubject] = useState(BROADCAST_TEMPLATES[0].subject);
  const [previewText, setPreviewText] = useState(BROADCAST_TEMPLATES[0].previewText);
  const [bodyHtml, setBodyHtml] = useState(BROADCAST_TEMPLATES[0].body);
  const [heroImageUrl, setHeroImageUrl] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [couponSummary, setCouponSummary] = useState('');
  const [ctaLabel, setCtaLabel] = useState(BROADCAST_TEMPLATES[0].ctaLabel);
  const [ctaUrl, setCtaUrl] = useState(DEFAULT_CTA_URL);

  // Scheduling & Test Send State
  const [sendMode, setSendMode] = useState<'now' | 'schedule'>('now');
  const [scheduledIstInput, setScheduledIstInput] = useState<string>(() =>
    getDefaultIstScheduleInput(),
  );
  const [testEmail, setTestEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [queuingCampaign, setQueuingCampaign] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // UI Chrome State
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [audienceDrawerOpen, setAudienceDrawerOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const subjectInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const res = await fetch('/api/admin/broadcast', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setLoadError(data?.error || 'Failed to load broadcast data from server.');
        return;
      }

      setLoadError(null);
      setCampaigns(data.campaigns || []);
      if (data.audienceCounts) setCounts(data.audienceCounts);
      if (Array.isArray(data.activeCoupons)) setActiveCoupons(data.activeCoupons);
      if (data.adminEmail) {
        setAdminEmail(data.adminEmail);
        setTestEmail((prev) => prev || data.adminEmail);
      }
    } catch {
      setLoadError('Network error while connecting to /api/admin/broadcast.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Auto-poll every 5s while campaigns are actively queued or sending
  useEffect(() => {
    const hasActive = campaigns.some((c) => c.status === 'queued' || c.status === 'sending');
    if (!hasActive) return;
    const timer = setInterval(() => loadData(true), 5000);
    return () => clearInterval(timer);
  }, [campaigns, loadData]);

  // Resolve active coupon summary when code changes
  const matchedCoupon = useMemo(
    () =>
      activeCoupons.find(
        (c) => c.code.toUpperCase() === couponCode.trim().toUpperCase(),
      ) || null,
    [activeCoupons, couponCode],
  );

  const effectiveCouponSummary = couponSummary.trim() || matchedCoupon?.summary || '';

  const previewHtml = useMemo(() => {
    return renderBroadcastEmail({
      subject: subject || 'Your KickoffPro Update',
      previewText: previewText || null,
      bodyHtml: bodyHtml || '<p>Start writing your broadcast message...</p>',
      renderMode,
      heroImageUrl: heroImageUrl.trim() || null,
      couponCode: couponCode.trim().toUpperCase() || null,
      couponSummary: effectiveCouponSummary || null,
      ctaLabel: ctaLabel.trim() || null,
      ctaUrl: ctaUrl.trim() || null,
      unsubscribeUrl: 'https://www.kickoffpro.in/unsubscribe?preview=1',
      siteUrl: 'https://www.kickoffpro.in',
      recipientFirstName: 'Alex',
    });
  }, [
    subject,
    previewText,
    bodyHtml,
    renderMode,
    heroImageUrl,
    couponCode,
    effectiveCouponSummary,
    ctaLabel,
    ctaUrl,
  ]);

  const selectedCount = counts[audienceMode] ?? 0;
  const scheduledUtcIso = useMemo(
    () => (sendMode === 'schedule' ? istDateTimeInputToUtcIso(scheduledIstInput) : null),
    [sendMode, scheduledIstInput],
  );

  const fullHtmlHasUnsubToken =
    renderMode === 'full_html' && bodyHtml.includes('{{unsubscribe_url}}');

  function applyTemplate(preset: BroadcastTemplatePreset) {
    setRenderMode(preset.renderMode);
    setName(preset.name);
    setSubject(preset.subject);
    setPreviewText(preset.previewText);
    setBodyHtml(preset.body);
    setCtaLabel(preset.ctaLabel);
    setCtaUrl(preset.ctaUrl || DEFAULT_CTA_URL);
    setFeedback({ type: 'ok', text: `Loaded "${preset.label}" template.` });
  }

  function handleCloneCampaign(c: CampaignRecord) {
    const mode: BroadcastRenderMode =
      c.render_mode && ['simple', 'body_html', 'full_html'].includes(c.render_mode)
        ? c.render_mode
        : 'body_html';
    setRenderMode(mode);
    setAudienceMode(c.audience_mode || 'all');
    setName(`${c.name} (Copy)`);
    setSubject(c.subject);
    setPreviewText(c.preview_text || '');
    setBodyHtml(c.body_html || '');
    setHeroImageUrl(c.hero_image_url || '');
    setCouponCode(c.coupon_code || '');
    setCouponSummary('');
    setCtaLabel(c.cta_label || '');
    setCtaUrl(c.cta_url || DEFAULT_CTA_URL);
    setSendMode('now');
    setFeedback({ type: 'ok', text: `Cloned "${c.name}" into composer.` });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function insertIntoBody(snippet: string, wrapTag?: { open: string; close: string }) {
    const el = bodyTextareaRef.current;
    if (!el) {
      setBodyHtml((prev) => `${prev}${wrapTag ? `${wrapTag.open}${snippet}${wrapTag.close}` : snippet}`);
      return;
    }

    const start = el.selectionStart ?? bodyHtml.length;
    const end = el.selectionEnd ?? bodyHtml.length;
    const selected = bodyHtml.slice(start, end);

    let replacement = snippet;
    if (wrapTag) {
      const inner = selected || snippet;
      replacement = `${wrapTag.open}${inner}${wrapTag.close}`;
    }

    const next = bodyHtml.slice(0, start) + replacement + bodyHtml.slice(end);
    setBodyHtml(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + replacement.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  function insertFirstNameInSubject() {
    const el = subjectInputRef.current;
    const token = '{{first_name}}';
    if (!el) {
      setSubject((prev) => (prev ? `${prev} ${token}` : token));
      return;
    }
    const start = el.selectionStart ?? subject.length;
    const end = el.selectionEnd ?? subject.length;
    const next = subject.slice(0, start) + token + subject.slice(end);
    setSubject(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  function handleToolbarLink() {
    const el = bodyTextareaRef.current;
    const start = el?.selectionStart ?? 0;
    const end = el?.selectionEnd ?? 0;
    const selectedText = el ? bodyHtml.slice(start, end).trim() : '';
    const href = window.prompt('Enter destination HTTPS URL:', DEFAULT_CTA_URL);
    if (!href) return;
    const cleanHref = href.trim();
    const anchorText = selectedText || 'Shop Now';
    insertIntoBody(`<a href="${cleanHref}">${anchorText}</a>`);
  }

  async function handleTestSend() {
    setFeedback(null);
    if (!subject.trim() || !bodyHtml.trim()) {
      setFeedback({ type: 'err', text: 'Subject and message content are required for a test send.' });
      return;
    }
    setSendingTest(true);
    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_send',
          test_email: testEmail || adminEmail,
          subject,
          preview_text: previewText,
          body_html: bodyHtml,
          render_mode: renderMode,
          hero_image_url: heroImageUrl,
          coupon_code: couponCode,
          coupon_summary: effectiveCouponSummary,
          cta_label: ctaLabel,
          cta_url: ctaUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFeedback({ type: 'err', text: data?.error || 'Failed to send test email.' });
      } else {
        setFeedback({ type: 'ok', text: data.message || 'Test email dispatched!' });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error while sending test email.' });
    } finally {
      setSendingTest(false);
    }
  }

  function handleOpenConfirmModal() {
    setFeedback(null);
    if (!name.trim() || !subject.trim() || !bodyHtml.trim()) {
      setFeedback({
        type: 'err',
        text: 'Campaign Name, Email Subject, and Email Content are required.',
      });
      return;
    }
    if (selectedCount === 0) {
      setFeedback({
        type: 'err',
        text: 'Selected audience currently has 0 active recipients.',
      });
      return;
    }
    if (sendMode === 'schedule') {
      if (!scheduledUtcIso) {
        setFeedback({ type: 'err', text: 'Please select a valid scheduled date and time (IST).' });
        return;
      }
      if (new Date(scheduledUtcIso).getTime() <= Date.now() + 30_000) {
        setFeedback({
          type: 'err',
          text: 'Scheduled IST date & time must be at least 1 minute in the future.',
        });
        return;
      }
    }
    setConfirmOpen(true);
  }

  async function handleConfirmedDispatch() {
    setQueuingCampaign(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_campaign',
          audience_mode: audienceMode,
          render_mode: renderMode,
          name,
          subject,
          preview_text: previewText,
          body_html: bodyHtml,
          hero_image_url: heroImageUrl,
          coupon_code: couponCode,
          coupon_summary: effectiveCouponSummary,
          cta_label: ctaLabel,
          cta_url: ctaUrl,
          send_mode: sendMode,
          scheduled_for: sendMode === 'schedule' ? scheduledUtcIso : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFeedback({ type: 'err', text: data?.error || 'Failed to schedule or queue broadcast.' });
        setConfirmOpen(false);
      } else {
        setConfirmOpen(false);
        setFeedback({ type: 'ok', text: data.message || 'Broadcast campaign created.' });
        await loadData(true);
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error while dispatching campaign.' });
      setConfirmOpen(false);
    } finally {
      setQueuingCampaign(false);
    }
  }

  async function handleCancelCampaign(campaignId: string, campaignName: string) {
    if (!window.confirm(`Cancel campaign "${campaignName}"? Unsent queued chunks will stop.`)) {
      return;
    }
    setCancellingId(campaignId);
    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel_campaign', campaign_id: campaignId }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFeedback({ type: 'err', text: data?.error || 'Could not cancel campaign.' });
      } else {
        setFeedback({ type: 'ok', text: data.message || 'Campaign cancelled.' });
        await loadData(true);
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error while cancelling campaign.' });
    } finally {
      setCancellingId(null);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 md:px-8">
        <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading marketing studio &amp; verified audience counts...
        </div>
      </div>
    );
  }

  const audienceTitle =
    AUDIENCE_SEGMENTS.find((s) => s.id === audienceMode)?.title || audienceMode;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
            KickoffPro · Marketing Console
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Offers &amp; Broadcasts
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Compose quick D2C drops or standalone editorial HTML emails, schedule in IST, and audit deliverability.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {adminEmail && (
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
              Sending as <span className="font-medium text-slate-900">{adminEmail}</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setAudienceDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <Users className="h-3.5 w-3.5 text-slate-600" />
            View Audience &amp; Suppressions
          </button>
          <a
            href="/api/admin/broadcast/audience?segment=all&format=csv"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" />
            Download CSV
          </a>
        </div>
      </div>

      {/* Inline Load Error Banner */}
      {loadError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          <div>
            <span className="font-semibold">Unable to fetch audience counts:</span> {loadError}
          </div>
          <button
            type="button"
            onClick={() => loadData()}
            className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}

      {/* Action Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-500 hover:text-slate-800"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Grid: Composer + Live Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN: COMPOSER */}
        <div className="space-y-5 lg:col-span-7">
          {/* 1. Target Audience */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-slate-600" />
                <h2 className="text-sm font-semibold text-slate-900">1. Target Audience</h2>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {counts.suppressed} unsubscribed / suppressed excluded
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {AUDIENCE_SEGMENTS.map((seg) => {
                const active = audienceMode === seg.id;
                const count = counts[seg.id] ?? 0;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => setAudienceMode(seg.id)}
                    className={`rounded-md border p-3 text-left transition ${
                      active
                        ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{seg.title}</span>
                      <span className="text-xs font-semibold text-slate-900 tabular-nums">
                        {count} recipients
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">{seg.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Quick Templates + 3-Mode Composer */}
          <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-slate-600" />
                <h2 className="text-sm font-semibold text-slate-900">2. Compose Broadcast</h2>
              </div>

              {/* 1-click D2C Templates */}
              <div className="flex flex-wrap items-center gap-1.5">
                {BROADCAST_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3-Mode Selector */}
            <div className="rounded-md border border-slate-200 bg-slate-50 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRenderMode('simple')}
                    className={`rounded px-3 py-1.5 text-xs font-medium transition ${
                      renderMode === 'simple'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Simple Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenderMode('body_html')}
                    className={`inline-flex items-center gap-1 rounded px-3 py-1.5 text-xs font-medium transition ${
                      renderMode === 'body_html'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    Body HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenderMode('full_html')}
                    className={`inline-flex items-center gap-1 rounded px-3 py-1.5 text-xs font-medium transition ${
                      renderMode === 'full_html'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    Full Custom HTML
                  </button>
                </div>

                {renderMode === 'full_html' && (
                  <button
                    type="button"
                    onClick={() => setBodyHtml(FULL_HTML_STARTER_EXAMPLE)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Load Starter HTML
                  </button>
                )}
              </div>

              <p className="mt-2 px-1 text-[11px] text-slate-600">
                {renderMode === 'simple' &&
                  'Plain paragraphs with KickoffPro header, hero banner, coupon card, CTA button, and unsubscribe footer.'}
                {renderMode === 'body_html' &&
                  'Custom HTML snippet rendered inside KickoffPro’s branded email header, coupon block, and footer.'}
                {renderMode === 'full_html' &&
                  'Standalone full HTML document (bypasses KickoffPro header/footer wrapper). Supports {{first_name}} and {{unsubscribe_url}}.'}
              </p>
            </div>

            {/* Metadata Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Campaign Name (Internal)
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Heavyweight Capsule Drop"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Preview Text (Inbox Snippet)
                </label>
                <input
                  type="text"
                  value={previewText}
                  onChange={(e) => setPreviewText(e.target.value)}
                  placeholder="Short teaser shown in inbox list..."
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-700">
                  Email Subject Line
                </label>
                <button
                  type="button"
                  onClick={insertFirstNameInSubject}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                >
                  + Insert {'{{first_name}}'}
                </button>
              </div>
              <input
                ref={subjectInputRef}
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Write a clear, high-open subject line..."
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </div>

            {/* Message Editor + Toolbar */}
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-700">
                  {renderMode === 'simple'
                    ? 'Email Message (Simple Mode)'
                    : renderMode === 'body_html'
                      ? 'Body HTML Content'
                      : 'Standalone Full Custom HTML Document'}
                </label>

                <div className="flex flex-wrap items-center gap-1">
                  {renderMode === 'simple' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          insertIntoBody('important text', { open: '<strong>', close: '</strong>' })
                        }
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        title="Wrap selected text in bold tags"
                      >
                        <Bold className="h-3 w-3" />
                        Bold
                      </button>
                      <button
                        type="button"
                        onClick={handleToolbarLink}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        title="Insert clickable link"
                      >
                        <Link2 className="h-3 w-3" />
                        Link
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => insertIntoBody('{{first_name}}')}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    + {'{{first_name}}'}
                  </button>
                  {renderMode === 'full_html' && (
                    <button
                      type="button"
                      onClick={() => insertIntoBody('{{unsubscribe_url}}')}
                      className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      + {'{{unsubscribe_url}}'}
                    </button>
                  )}
                </div>
              </div>

              <textarea
                ref={bodyTextareaRef}
                rows={renderMode === 'full_html' ? 14 : 9}
                value={bodyHtml}
                onChange={(e) => setBodyHtml(e.target.value)}
                placeholder={
                  renderMode === 'simple'
                    ? 'Write your announcement in plain paragraphs...'
                    : renderMode === 'body_html'
                      ? '<p>Hey {{first_name}}, check out our new capsule...</p>'
                      : '<!DOCTYPE html><html>...</html>'
                }
                className={`w-full rounded-md border border-slate-300 bg-white p-3 text-xs text-slate-900 focus:border-slate-500 focus:outline-none ${
                  renderMode === 'simple' ? 'leading-relaxed' : 'font-mono text-[11.5px] leading-relaxed'
                }`}
              />

              {renderMode === 'full_html' && (
                <div className="mt-2 flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                  <span>
                    {fullHtmlHasUnsubToken
                      ? 'Compliance token {{unsubscribe_url}} detected — replaced cleanly per recipient alongside RFC 8058 headers.'
                      : 'Compliance guard active: RFC 8058 headers are always sent and a minimal unsubscribe link footer will be auto-appended.'}
                  </span>
                </div>
              )}
            </div>

            {/* Optional Wrapper Blocks (Simple & Body HTML Modes) */}
            {renderMode !== 'full_html' && (
              <div className="space-y-4 border-t border-slate-100 pt-4">
                {/* Optional Hero Banner */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700">
                      Hero Banner Image (Optional)
                    </label>
                    {heroImageUrl && (
                      <button
                        type="button"
                        onClick={() => setHeroImageUrl('')}
                        className="text-[11px] font-medium text-red-600 hover:underline"
                      >
                        Clear Image
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    <input
                      type="url"
                      value={heroImageUrl}
                      onChange={(e) => setHeroImageUrl(e.target.value)}
                      placeholder="Paste HTTPS banner image URL or upload below..."
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                    />
                    <MediaUploader
                      value={heroImageUrl ? [heroImageUrl] : []}
                      onChange={(urls) =>
                        setHeroImageUrl(urls[0] ? getPublicUrl(urls[0]) : '')
                      }
                      folder="broadcasts"
                      maxFiles={1}
                    />
                  </div>
                </div>

                {/* Highlight Active Coupon */}
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Tag className="h-3.5 w-3.5 text-slate-700" />
                      <span className="text-xs font-semibold text-slate-900">
                        Highlight Coupon Block (Optional)
                      </span>
                    </div>
                    {couponCode && (
                      <button
                        type="button"
                        onClick={() => {
                          setCouponCode('');
                          setCouponSummary('');
                        }}
                        className="text-[11px] font-medium text-red-600 hover:underline"
                      >
                        Remove Coupon
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Pick Active Coupon
                      </label>
                      <select
                        value={
                          activeCoupons.some((c) => c.code === couponCode) ? couponCode : ''
                        }
                        onChange={(e) => {
                          const code = e.target.value;
                          setCouponCode(code);
                          const found = activeCoupons.find((c) => c.code === code);
                          setCouponSummary(found ? found.summary : '');
                        }}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                      >
                        <option value="">None / Choose active coupon...</option>
                        {activeCoupons.map((c) => (
                          <option key={c.id} value={c.code}>
                            {c.code} — {c.summary}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Code Text (editable)
                      </label>
                      <input
                        type="text"
                        value={couponCode}
                        onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                        placeholder="e.g. DROP20"
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs uppercase text-slate-900 focus:border-slate-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  {couponCode.trim() && (
                    <div className="mt-2.5">
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Offer Subtitle Shown Under Code
                      </label>
                      <input
                        type="text"
                        value={couponSummary}
                        onChange={(e) => setCouponSummary(e.target.value)}
                        placeholder={effectiveCouponSummary || 'e.g. Flat 15% OFF on orders above ₹1499'}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {/* CTA Button */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      CTA Button Label (Optional)
                    </label>
                    <input
                      type="text"
                      value={ctaLabel}
                      onChange={(e) => setCtaLabel(e.target.value)}
                      placeholder="e.g. Shop Collection"
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      CTA Destination URL
                    </label>
                    <input
                      type="url"
                      value={ctaUrl}
                      onChange={(e) => setCtaUrl(e.target.value)}
                      placeholder={DEFAULT_CTA_URL}
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 3. Test, Schedule & Send */}
          <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-slate-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                3. Schedule &amp; Dispatch
              </h2>
            </div>

            {/* Timing Toggle */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setSendMode('now')}
                className={`rounded-md border p-3 text-left transition ${
                  sendMode === 'now'
                    ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900">Send Immediately</div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Queues chunks right away via the OCI worker.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setSendMode('schedule')}
                className={`rounded-md border p-3 text-left transition ${
                  sendMode === 'schedule'
                    ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900">
                  Schedule for Later (IST)
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Held cleanly in queue until your chosen India time.
                </p>
              </button>
            </div>

            {sendMode === 'schedule' && (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Delivery Date &amp; Time (IST · Asia/Kolkata)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="datetime-local"
                    value={scheduledIstInput}
                    onChange={(e) => setScheduledIstInput(e.target.value)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 tabular-nums focus:border-slate-500 focus:outline-none"
                  />
                  <span className="text-xs text-slate-600 tabular-nums">
                    Will dispatch at:{' '}
                    <strong className="text-slate-900">
                      {scheduledUtcIso ? formatIstDateTime(scheduledUtcIso) : 'Select a valid time'}
                    </strong>
                  </span>
                </div>
              </div>
            )}

            {/* Test Send Strip */}
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Send Instant Test Email Before Launching
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="you@kickoffpro.in"
                  className="min-w-[220px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={sendingTest}
                  onClick={handleTestSend}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingTest ? 'Sending Test...' : 'Send Test'}
                </button>
              </div>
            </div>

            {/* Launch Button */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <div className="text-xs text-slate-600">
                Audience: <strong className="text-slate-900">{audienceTitle}</strong>{' '}
                <span className="tabular-nums">({selectedCount} recipients)</span>
              </div>

              <button
                type="button"
                disabled={queuingCampaign || selectedCount === 0}
                onClick={handleOpenConfirmModal}
                className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                {sendMode === 'schedule' ? (
                  <CalendarClock className="h-3.5 w-3.5" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {sendMode === 'schedule'
                  ? `Review & Schedule (${selectedCount})`
                  : `Review & Send Broadcast (${selectedCount})`}
              </button>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: STICKY LIVE PREVIEW */}
        <div className="lg:col-span-5">
          <div className="sticky top-6 overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 text-slate-600" />
                <span className="text-xs font-semibold text-slate-900">
                  Live Customer Email Preview
                </span>
              </div>

              <div className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewViewport('desktop')}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium ${
                    previewViewport === 'desktop'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Monitor className="h-3 w-3" />
                  Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('mobile')}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium ${
                    previewViewport === 'mobile'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Smartphone className="h-3 w-3" />
                  Mobile 375px
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2 text-[11px] text-slate-500">
              <span>
                Mode: <strong className="text-slate-800">{RENDER_MODE_LABEL[renderMode]}</strong>
              </span>
              <span>
                Previewing <code className="rounded bg-slate-100 px-1">{'{{first_name}}'}</code> as{' '}
                <strong className="text-slate-800">Alex</strong>
              </span>
            </div>

            <div className="bg-slate-100 p-3">
              <div
                className={`mx-auto overflow-hidden rounded border border-slate-200 bg-white transition-all ${
                  previewViewport === 'mobile' ? 'w-[375px] max-w-full' : 'w-full'
                }`}
              >
                <iframe
                  title="Broadcast Email Live Preview"
                  srcDoc={previewHtml}
                  sandbox="allow-same-origin"
                  className="h-[680px] w-full bg-white"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Section: Campaign & Delivery History */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Recent Campaigns &amp; Delivery History
            </h2>
            <p className="text-xs text-slate-500">
              Scheduled, queued, in-progress, and sent email campaigns (all timestamps in IST).
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadData(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        {campaigns.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No broadcast campaigns created yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-2.5">Campaign</th>
                  <th className="px-4 py-2.5">Mode / Audience</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Progress</th>
                  <th className="px-4 py-2.5">Timing (IST)</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {campaigns.map((c) => {
                  const canCancel =
                    c.status === 'scheduled' ||
                    c.status === 'queued' ||
                    c.status === 'sending';
                  const modeKey: BroadcastRenderMode =
                    c.render_mode && ['simple', 'body_html', 'full_html'].includes(c.render_mode)
                      ? c.render_mode
                      : 'body_html';
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900">{c.name}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{c.subject}</div>
                        {c.coupon_code && (
                          <span className="mt-1 inline-block rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                            {c.coupon_code}
                          </span>
                        )}
                        {c.last_error && (
                          <div className="mt-1 text-[11px] text-red-600">{c.last_error}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <div className="font-medium text-slate-800">
                          {RENDER_MODE_LABEL[modeKey]}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{c.audience_mode}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded border px-2 py-0.5 text-[11px] font-medium uppercase ${
                            STATUS_BADGE[c.status]
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700 tabular-nums">
                        <div>
                          <span className="font-semibold text-emerald-700">{c.sent_count}</span> /{' '}
                          {c.total_recipients} sent
                        </div>
                        {(c.failed_count > 0 || c.suppressed_count > 0) && (
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {c.failed_count} failed · {c.suppressed_count} suppressed
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 tabular-nums">
                        {c.scheduled_for ? (
                          <div>
                            <div className="text-[11px] font-medium text-slate-800">
                              Sched: {formatIstDateTime(c.scheduled_for)}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Created: {formatIstDateTime(c.created_at)}
                            </div>
                          </div>
                        ) : (
                          <div>{formatIstDateTime(c.created_at)}</div>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCloneCampaign(c)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Copy className="h-3 w-3" />
                            Clone
                          </button>
                          {canCancel && (
                            <button
                              type="button"
                              disabled={cancellingId === c.id}
                              onClick={() => handleCancelCampaign(c.id, c.name)}
                              className="rounded border border-red-200 bg-white px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                            >
                              {cancellingId === c.id ? 'Cancelling...' : 'Cancel'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Pre-Send Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">
              {sendMode === 'schedule'
                ? 'Confirm Scheduled Broadcast'
                : 'Confirm Broadcast Dispatch'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Double-check your audience, mode, and timing before queuing emails to customer inboxes.
            </p>

            <dl className="mt-4 space-y-2.5 rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Campaign</dt>
                <dd className="text-right font-medium text-slate-900">{name}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Subject</dt>
                <dd className="text-right font-medium text-slate-900">{subject}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Audience</dt>
                <dd className="text-right font-semibold text-slate-900 tabular-nums">
                  {audienceTitle} ({selectedCount})
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Mode</dt>
                <dd className="text-right font-medium text-slate-900">
                  {RENDER_MODE_LABEL[renderMode]}
                </dd>
              </div>
              {couponCode.trim() && renderMode !== 'full_html' && (
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Coupon</dt>
                  <dd className="text-right font-mono font-semibold text-slate-900">
                    {couponCode.trim().toUpperCase()}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-3 border-t border-slate-200 pt-2">
                <dt className="text-slate-500">Delivery Time</dt>
                <dd className="text-right font-semibold text-slate-900 tabular-nums">
                  {sendMode === 'schedule' && scheduledUtcIso
                    ? formatIstDateTime(scheduledUtcIso)
                    : 'Immediately (Queued Now)'}
                </dd>
              </div>
            </dl>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={queuingCampaign}
                onClick={() => setConfirmOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Go Back
              </button>
              <button
                type="button"
                disabled={queuingCampaign}
                onClick={handleConfirmedDispatch}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {queuingCampaign
                  ? 'Queuing...'
                  : sendMode === 'schedule'
                    ? 'Confirm & Schedule'
                    : 'Confirm & Send Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Audience & Suppressions Inspector Drawer */}
      <BroadcastAudienceDrawer
        open={audienceDrawerOpen}
        onClose={() => setAudienceDrawerOpen(false)}
        onDirectoryChanged={() => loadData(true)}
      />
    </div>
  );
}
