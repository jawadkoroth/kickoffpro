'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Eye,
  ImagePlus,
  Link2,
  Monitor,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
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
import styles from './broadcasts.module.css';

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
    title: 'All Active',
    subtitle: 'Newsletter subscribers + past customers',
  },
  {
    id: 'newsletter',
    title: 'Newsletter',
    subtitle: 'Footer & modal email signups only',
  },
  {
    id: 'customers',
    title: 'Past Customers',
    subtitle: 'Every customer who placed an order',
  },
  {
    id: 'opted_in_buyers',
    title: 'Opted-In Buyers',
    subtitle: 'Checked marketing consent at checkout',
  },
];

const SHORT_TEMPLATE_LABELS: Record<string, string> = {
  new_drop_launch: 'New Drop',
  flash_sale_coupon: 'Flash Sale',
  back_in_stock: 'Restock',
  founder_note: 'Brand Note',
};

const STATUS_META: Record<
  CampaignRecord['status'],
  { label: string; className: string }
> = {
  draft: { label: 'Draft', className: styles.statusDraft },
  scheduled: { label: 'Scheduled', className: styles.statusScheduled },
  queued: { label: 'Queued', className: styles.statusQueued },
  sending: { label: 'Sending', className: styles.statusSending },
  sent: { label: 'Completed', className: styles.statusCompleted },
  cancelled: { label: 'Cancelled', className: styles.statusCancelled },
  failed: { label: 'Failed', className: styles.statusFailed },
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
  const [customNameEdited, setCustomNameEdited] = useState(false);
  const [subject, setSubject] = useState(BROADCAST_TEMPLATES[0].subject);
  const [previewText, setPreviewText] = useState(BROADCAST_TEMPLATES[0].previewText);
  const [bodyHtml, setBodyHtml] = useState(BROADCAST_TEMPLATES[0].body);
  const [heroImageUrl, setHeroImageUrl] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [couponSummary, setCouponSummary] = useState('');
  const [ctaLabel, setCtaLabel] = useState(BROADCAST_TEMPLATES[0].ctaLabel);
  const [ctaUrl, setCtaUrl] = useState(DEFAULT_CTA_URL);

  // Progressive Disclosure Toggles (Collapsed by default)
  const [showHeroSection, setShowHeroSection] = useState(false);
  const [showCouponSection, setShowCouponSection] = useState(false);
  const [showAdvancedSection, setShowAdvancedSection] = useState(false);

  // Scheduling & Test Send State
  const [sendMode, setSendMode] = useState<'now' | 'schedule'>('now');
  const [scheduledIstInput, setScheduledIstInput] = useState<string>(() =>
    getDefaultIstScheduleInput(),
  );
  const [testEmail, setTestEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [queuingCampaign, setQueuingCampaign] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // Preview, Modal, Drawer State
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

  // Auto-poll every 5s while campaigns are queued or sending
  useEffect(() => {
    const hasActive = campaigns.some((c) => c.status === 'queued' || c.status === 'sending');
    if (!hasActive) return;
    const timer = setInterval(() => loadData(true), 5000);
    return () => clearInterval(timer);
  }, [campaigns, loadData]);

  const matchedCoupon = useMemo(
    () =>
      activeCoupons.find(
        (c) => c.code.toUpperCase() === couponCode.trim().toUpperCase(),
      ) || null,
    [activeCoupons, couponCode],
  );

  const effectiveCouponSummary = couponSummary.trim() || matchedCoupon?.summary || '';
  const effectiveCampaignName = (name.trim() || subject.trim().slice(0, 80) || 'Campaign').trim();

  const previewHtml = useMemo(() => {
    return renderBroadcastEmail({
      subject: subject || 'Your KickoffPro Update',
      previewText: previewText || null,
      bodyHtml: bodyHtml || 'Write your broadcast message...',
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
    setCustomNameEdited(false);
    setSubject(preset.subject);
    setPreviewText(preset.previewText);
    setBodyHtml(preset.body);
    setCtaLabel(preset.ctaLabel);
    setCtaUrl(preset.ctaUrl || DEFAULT_CTA_URL);
    if (preset.id === 'flash_sale_coupon') {
      setShowCouponSection(true);
    }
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
    setCustomNameEdited(true);
    setSubject(c.subject);
    setPreviewText(c.preview_text || '');
    setBodyHtml(c.body_html || '');
    setHeroImageUrl(c.hero_image_url || '');
    setCouponCode(c.coupon_code || '');
    setCouponSummary('');
    setCtaLabel(c.cta_label || '');
    setCtaUrl(c.cta_url || DEFAULT_CTA_URL);
    setSendMode('now');

    setShowHeroSection(Boolean(c.hero_image_url));
    setShowCouponSection(Boolean(c.coupon_code));
    setShowAdvancedSection(mode !== 'simple' || Boolean(c.preview_text));

    setFeedback({ type: 'ok', text: `Cloned "${c.name}" into composer.` });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function insertIntoBody(snippet: string, wrapTag?: { open: string; close: string }) {
    const el = bodyTextareaRef.current;
    if (!el) {
      setBodyHtml((prev) =>
        `${prev}${wrapTag ? `${wrapTag.open}${snippet}${wrapTag.close}` : snippet}`,
      );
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
      const next = subject ? `${subject} ${token}` : token;
      setSubject(next);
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
    if (!subject.trim() || !bodyHtml.trim()) {
      setFeedback({
        type: 'err',
        text: 'Subject Line and Message Body are required.',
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
          name: effectiveCampaignName,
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
      <div className={styles.page}>
        <div className={styles.loadingBox}>
          Loading broadcast studio &amp; audience counts...
        </div>
      </div>
    );
  }

  const audienceTitle =
    AUDIENCE_SEGMENTS.find((s) => s.id === audienceMode)?.title || audienceMode;

  return (
    <div className={styles.page}>
      {/* Page Header */}
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>KickoffPro · Marketing Console</p>
          <h1 className={styles.title}>Offers &amp; Broadcasts</h1>
          <p className={styles.subtitle}>
            Pick an audience, write your update or custom HTML campaign, preview live, and send or schedule in IST.
          </p>
        </div>

        {adminEmail && (
          <div className={styles.headerMeta}>
            <div className={styles.senderPill}>
              Sending as <strong>{adminEmail}</strong>
            </div>
          </div>
        )}
      </header>

      {/* Error & Feedback Banners */}
      {loadError && (
        <div className={`${styles.banner} ${styles.bannerError}`}>
          <span>
            <strong>Unable to load audience counts:</strong> {loadError}
          </span>
          <button type="button" onClick={() => loadData()} className={styles.btnSecondary}>
            <RefreshCw size={13} />
            Retry
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`${styles.banner} ${
            feedback.type === 'ok' ? styles.bannerSuccess : styles.bannerError
          }`}
        >
          <div className={styles.bannerLeft}>
            {feedback.type === 'ok' ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className={styles.bannerDismiss}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className={styles.mainGrid}>
        {/* LEFT COLUMN (~60%): Calm 3-Step Card Stack */}
        <div className={styles.leftStack}>
          {/* STEP 1: Audience */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.stepHeading}>
                <span className={styles.stepBadge}>1</span>
                Audience
              </h2>
              <div className={styles.cardActions}>
                <button
                  type="button"
                  onClick={() => setAudienceDrawerOpen(true)}
                  className={styles.btnSecondary}
                >
                  <Users size={14} />
                  Manage Audience
                </button>
                <a
                  href="/api/admin/broadcast/audience?segment=all&format=csv"
                  className={styles.btnSecondary}
                >
                  <Download size={14} />
                  Export CSV
                </a>
              </div>
            </div>

            <p className={styles.mutedNote}>
              {counts.suppressed} unsubscribed / suppressed contacts excluded automatically.
            </p>

            <div className={styles.audienceGrid}>
              {AUDIENCE_SEGMENTS.map((seg) => {
                const active = audienceMode === seg.id;
                const count = counts[seg.id] ?? 0;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => setAudienceMode(seg.id)}
                    className={`${styles.audienceCard} ${
                      active ? styles.audienceCardActive : ''
                    }`}
                  >
                    <div className={styles.audienceTop}>
                      <span className={styles.audienceTitle}>{seg.title}</span>
                      <span className={styles.audienceCount}>{count}</span>
                    </div>
                    <span className={styles.audienceSub}>{seg.subtitle}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* STEP 2: Message */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.stepHeading}>
                <span className={styles.stepBadge}>2</span>
                Message
              </h2>
            </div>

            {/* 4 One-Click Template Pills */}
            <div className={styles.templateRow}>
              {BROADCAST_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className={styles.templatePill}
                >
                  {SHORT_TEMPLATE_LABELS[tpl.id] || tpl.label}
                </button>
              ))}
            </div>

            <div className={styles.fieldStack}>
              {/* Subject Line */}
              <div>
                <div className={styles.fieldHeader}>
                  <label htmlFor="broadcast-subject" className={styles.label}>
                    Subject Line
                  </label>
                  <button
                    type="button"
                    onClick={insertFirstNameInSubject}
                    className={styles.inlineChip}
                  >
                    + First Name
                  </button>
                </div>
                <input
                  id="broadcast-subject"
                  ref={subjectInputRef}
                  type="text"
                  value={subject}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSubject(val);
                    if (!customNameEdited) {
                      setName(val.trim().slice(0, 60));
                    }
                  }}
                  placeholder="Write a clear email subject..."
                  className={styles.input}
                />
              </div>

              {/* Message Body */}
              <div>
                <div className={styles.fieldHeader}>
                  <label htmlFor="broadcast-body" className={styles.label}>
                    {renderMode === 'simple'
                      ? 'Message Body (Simple Mode)'
                      : renderMode === 'body_html'
                        ? 'Message Body (Body HTML)'
                        : 'Full Custom HTML Document'}
                  </label>

                  <div className={styles.toolbarGroup}>
                    {renderMode === 'simple' && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            insertIntoBody('important text', { open: '<strong>', close: '</strong>' })
                          }
                          className={styles.inlineChip}
                          title="Wrap selected text in bold tags"
                        >
                          <Bold size={12} />
                          Bold
                        </button>
                        <button
                          type="button"
                          onClick={handleToolbarLink}
                          className={styles.inlineChip}
                          title="Insert clickable link"
                        >
                          <Link2 size={12} />
                          Link
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => insertIntoBody('{{first_name}}')}
                      className={styles.inlineChip}
                    >
                      + First Name
                    </button>
                    {renderMode === 'full_html' && (
                      <button
                        type="button"
                        onClick={() => insertIntoBody('{{unsubscribe_url}}')}
                        className={styles.inlineChip}
                      >
                        + Unsubscribe URL
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  id="broadcast-body"
                  ref={bodyTextareaRef}
                  rows={renderMode === 'full_html' ? 13 : 8}
                  value={bodyHtml}
                  onChange={(e) => setBodyHtml(e.target.value)}
                  placeholder={
                    renderMode === 'simple'
                      ? 'Write your announcement in plain paragraphs...'
                      : renderMode === 'body_html'
                        ? '<p>Hey {{first_name}}, our capsule is live...</p>'
                        : '<!DOCTYPE html><html>...</html>'
                  }
                  className={`${styles.textarea} ${
                    renderMode !== 'simple' ? styles.textareaCode : ''
                  }`}
                />

                {renderMode === 'full_html' && (
                  <div className={styles.complianceBox} style={{ marginTop: 8 }}>
                    <ShieldCheck size={15} style={{ flexShrink: 0, color: '#047857', marginTop: 1 }} />
                    <span>
                      {fullHtmlHasUnsubToken
                        ? 'Compliance token {{unsubscribe_url}} detected — replaced cleanly per recipient alongside RFC 8058 headers.'
                        : 'Compliance guard active: RFC 8058 headers are always sent and a minimal unsubscribe footer is appended automatically.'}
                    </span>
                  </div>
                )}
              </div>

              {/* CTA Button Text + URL (shown cleanly in Simple & Body HTML modes) */}
              {renderMode !== 'full_html' && (
                <div className={styles.fieldRow2}>
                  <div>
                    <label htmlFor="broadcast-cta-label" className={styles.label}>
                      CTA Button Text
                    </label>
                    <input
                      id="broadcast-cta-label"
                      type="text"
                      value={ctaLabel}
                      onChange={(e) => setCtaLabel(e.target.value)}
                      placeholder="e.g. Shop Collection"
                      className={styles.input}
                    />
                  </div>
                  <div>
                    <label htmlFor="broadcast-cta-url" className={styles.label}>
                      CTA Destination URL
                    </label>
                    <input
                      id="broadcast-cta-url"
                      type="url"
                      value={ctaUrl}
                      onChange={(e) => setCtaUrl(e.target.value)}
                      placeholder={DEFAULT_CTA_URL}
                      className={styles.input}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Progressive Disclosure Optional & Advanced Toggles */}
            <div className={styles.disclosureList}>
              {/* Hero Banner Optional Drawer */}
              {renderMode !== 'full_html' && (
                <div className={styles.disclosureBox}>
                  <button
                    type="button"
                    onClick={() => setShowHeroSection((v) => !v)}
                    className={styles.disclosureToggle}
                  >
                    <span className={styles.disclosureToggleLeft}>
                      {showHeroSection ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      <ImagePlus size={14} />
                      <span>+ Add Hero Banner Image (Optional)</span>
                    </span>
                    {heroImageUrl.trim() && (
                      <span className={styles.disclosureStatus}>Added</span>
                    )}
                  </button>

                  {showHeroSection && (
                    <div className={styles.disclosureContent}>
                      <div className={styles.fieldHeader}>
                        <span className={styles.helperText}>
                          Upload an image or paste an HTTPS banner URL.
                        </span>
                        {heroImageUrl && (
                          <button
                            type="button"
                            onClick={() => setHeroImageUrl('')}
                            className={styles.btnLinkDanger}
                          >
                            Clear Image
                          </button>
                        )}
                      </div>
                      <input
                        type="url"
                        value={heroImageUrl}
                        onChange={(e) => setHeroImageUrl(e.target.value)}
                        placeholder="https://..."
                        className={styles.input}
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
                  )}
                </div>
              )}

              {/* Coupon Block Optional Drawer */}
              {renderMode !== 'full_html' && (
                <div className={styles.disclosureBox}>
                  <button
                    type="button"
                    onClick={() => setShowCouponSection((v) => !v)}
                    className={styles.disclosureToggle}
                  >
                    <span className={styles.disclosureToggleLeft}>
                      {showCouponSection ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      <Tag size={14} />
                      <span>+ Add Coupon Code Block (Optional)</span>
                    </span>
                    {couponCode.trim() && (
                      <span className={styles.disclosureStatus}>{couponCode.trim()}</span>
                    )}
                  </button>

                  {showCouponSection && (
                    <div className={styles.disclosureContent}>
                      <div className={styles.fieldHeader}>
                        <span className={styles.helperText}>
                          Highlight an active promo code box inside the email.
                        </span>
                        {couponCode && (
                          <button
                            type="button"
                            onClick={() => {
                              setCouponCode('');
                              setCouponSummary('');
                            }}
                            className={styles.btnLinkDanger}
                          >
                            Remove Coupon
                          </button>
                        )}
                      </div>

                      <div className={styles.fieldRow2}>
                        <div>
                          <label className={styles.label}>Active Coupon</label>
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
                            className={styles.select}
                          >
                            <option value="">Choose active coupon...</option>
                            {activeCoupons.map((c) => (
                              <option key={c.id} value={c.code}>
                                {c.code} — {c.summary}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className={styles.label}>Coupon Code Text</label>
                          <input
                            type="text"
                            value={couponCode}
                            onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                            placeholder="e.g. DROP20"
                            className={`${styles.input} ${styles.inputMonoUpper}`}
                          />
                        </div>
                      </div>

                      {couponCode.trim() && (
                        <div>
                          <label className={styles.label}>Offer Subtitle Under Code</label>
                          <input
                            type="text"
                            value={couponSummary}
                            onChange={(e) => setCouponSummary(e.target.value)}
                            placeholder={
                              effectiveCouponSummary || 'e.g. Flat 15% OFF on orders above ₹1499'
                            }
                            className={styles.input}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Advanced Mode & Preheader Drawer */}
              <div className={styles.disclosureBox}>
                <button
                  type="button"
                  onClick={() => setShowAdvancedSection((v) => !v)}
                  className={styles.disclosureToggle}
                >
                  <span className={styles.disclosureToggleLeft}>
                    {showAdvancedSection ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                    <Code2 size={14} />
                    <span>Advanced: Switch to Body HTML / Full Custom HTML &amp; Preheader</span>
                  </span>
                  {renderMode !== 'simple' && (
                    <span className={styles.disclosureStatus}>
                      {RENDER_MODE_LABEL[renderMode]}
                    </span>
                  )}
                </button>

                {showAdvancedSection && (
                  <div className={styles.disclosureContent}>
                    <div className={styles.fieldHeader}>
                      <span className={styles.label}>Render Mode</span>
                      {renderMode === 'full_html' && (
                        <button
                          type="button"
                          onClick={() => setBodyHtml(FULL_HTML_STARTER_EXAMPLE)}
                          className={styles.inlineChip}
                        >
                          Load Starter Full HTML
                        </button>
                      )}
                    </div>

                    <div className={styles.segmented}>
                      <button
                        type="button"
                        onClick={() => setRenderMode('simple')}
                        className={`${styles.segmentBtn} ${
                          renderMode === 'simple' ? styles.segmentBtnActive : ''
                        }`}
                      >
                        Simple Mode
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenderMode('body_html')}
                        className={`${styles.segmentBtn} ${
                          renderMode === 'body_html' ? styles.segmentBtnActive : ''
                        }`}
                      >
                        Body HTML
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenderMode('full_html')}
                        className={`${styles.segmentBtn} ${
                          renderMode === 'full_html' ? styles.segmentBtnActive : ''
                        }`}
                      >
                        Full Custom HTML
                      </button>
                    </div>

                    <p className={styles.helperText}>
                      {renderMode === 'simple' &&
                        'Plain paragraphs inside the KickoffPro branded email template.'}
                      {renderMode === 'body_html' &&
                        'Custom HTML block rendered inside the KickoffPro header and unsubscribe footer.'}
                      {renderMode === 'full_html' &&
                        'Standalone full HTML document (bypasses KickoffPro header/footer wrapper). Supports {{first_name}} and {{unsubscribe_url}}.'}
                    </p>

                    <div className={styles.fieldRow2}>
                      <div>
                        <label className={styles.label}>Internal Campaign Name</label>
                        <input
                          type="text"
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value);
                            setCustomNameEdited(true);
                          }}
                          placeholder="Internal tracking title..."
                          className={styles.input}
                        />
                      </div>

                      <div>
                        <label className={styles.label}>Preheader / Inbox Snippet</label>
                        <input
                          type="text"
                          value={previewText}
                          onChange={(e) => setPreviewText(e.target.value)}
                          placeholder="Short teaser shown next to subject..."
                          className={styles.input}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* STEP 3: Send or Schedule */}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.stepHeading}>
                <span className={styles.stepBadge}>3</span>
                Send or Schedule
              </h2>
            </div>

            <div className={styles.fieldStack}>
              {/* Send Now vs Schedule IST */}
              <div className={styles.timingGrid}>
                <button
                  type="button"
                  onClick={() => setSendMode('now')}
                  className={`${styles.timingCard} ${
                    sendMode === 'now' ? styles.timingCardActive : ''
                  }`}
                >
                  <span className={styles.timingTitle}>Send Now</span>
                  <span className={styles.timingSub}>Queues delivery immediately via worker.</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSendMode('schedule')}
                  className={`${styles.timingCard} ${
                    sendMode === 'schedule' ? styles.timingCardActive : ''
                  }`}
                >
                  <span className={styles.timingTitle}>Schedule IST</span>
                  <span className={styles.timingSub}>Dispatch later at a chosen India time.</span>
                </button>
              </div>

              {sendMode === 'schedule' && (
                <div className={styles.subPanel}>
                  <label htmlFor="broadcast-schedule-ist" className={styles.label}>
                    Scheduled Date &amp; Time (IST · Asia/Kolkata)
                  </label>
                  <div className={styles.inlineRow}>
                    <input
                      id="broadcast-schedule-ist"
                      type="datetime-local"
                      value={scheduledIstInput}
                      onChange={(e) => setScheduledIstInput(e.target.value)}
                      className={styles.input}
                      style={{ width: 'auto' }}
                    />
                    <span className={styles.helperText} style={{ fontVariantNumeric: 'tabular-nums' }}>
                      Dispatches at:{' '}
                      <strong style={{ color: '#0f172a' }}>
                        {scheduledUtcIso ? formatIstDateTime(scheduledUtcIso) : 'Pick a valid time'}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Inline Test Email Bar */}
              <div className={styles.subPanel}>
                <label htmlFor="broadcast-test-email" className={styles.label}>
                  Send Test Email First
                </label>
                <div className={styles.inlineRow}>
                  <input
                    id="broadcast-test-email"
                    type="email"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="you@kickoffpro.in"
                    className={`${styles.input} ${styles.inlineRowInput}`}
                  />
                  <button
                    type="button"
                    disabled={sendingTest}
                    onClick={handleTestSend}
                    className={styles.btnSecondary}
                  >
                    <Send size={13} />
                    {sendingTest ? 'Sending...' : 'Send Test'}
                  </button>
                </div>
              </div>

              {/* Primary CTA */}
              <div className={styles.launchRow}>
                <div className={styles.launchSummary}>
                  Target: <strong>{audienceTitle}</strong> ({selectedCount} recipients)
                </div>

                <button
                  type="button"
                  disabled={queuingCampaign || selectedCount === 0}
                  onClick={handleOpenConfirmModal}
                  className={styles.btnPrimary}
                >
                  {sendMode === 'schedule' ? <CalendarClock size={15} /> : <Send size={15} />}
                  {sendMode === 'schedule'
                    ? `Review & Schedule (${selectedCount})`
                    : `Review & Send Broadcast (${selectedCount})`}
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN (~40%, Sticky): Live Email Preview */}
        <div className={styles.rightColumn}>
          <div className={styles.previewCard}>
            <div className={styles.previewHeader}>
              <span className={styles.previewTitle}>
                <Eye size={15} />
                Live Email Preview
              </span>

              <div className={styles.segmented}>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('desktop')}
                  className={`${styles.segmentBtn} ${
                    previewViewport === 'desktop' ? styles.segmentBtnActive : ''
                  }`}
                >
                  <Monitor size={13} />
                  Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('mobile')}
                  className={`${styles.segmentBtn} ${
                    previewViewport === 'mobile' ? styles.segmentBtnActive : ''
                  }`}
                >
                  <Smartphone size={13} />
                  Mobile
                </button>
              </div>
            </div>

            <div className={styles.previewSubbar}>
              <span>
                Mode: <strong style={{ color: '#0f172a' }}>{RENDER_MODE_LABEL[renderMode]}</strong>
              </span>
              <span>
                <code style={{ background: '#f1f5f9', padding: '1px 4px', borderRadius: 3 }}>
                  {'{{first_name}}'}
                </code>{' '}
                → <strong style={{ color: '#0f172a' }}>Alex</strong>
              </span>
            </div>

            <div className={styles.previewStage}>
              <div
                className={
                  previewViewport === 'mobile'
                    ? styles.previewFrameMobile
                    : styles.previewFrameDesktop
                }
              >
                <iframe
                  title="Broadcast Email Live Preview"
                  srcDoc={previewHtml}
                  sandbox="allow-same-origin"
                  className={styles.previewIframe}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Campaign History (Full Width) */}
      <section className={styles.historyCard}>
        <div className={styles.historyHeader}>
          <div>
            <h2 className={styles.historyTitle}>Campaign History</h2>
            <p className={styles.historySub}>
              Scheduled, active, completed, and cancelled campaigns (all timestamps in IST).
            </p>
          </div>
          <button type="button" onClick={() => loadData(true)} className={styles.btnSecondary}>
            <RefreshCw size={13} />
            Refresh
          </button>
        </div>

        {campaigns.length === 0 ? (
          <div className={styles.loadingBox} style={{ border: 'none' }}>
            No broadcast campaigns created yet.
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Mode / Audience</th>
                  <th>Status</th>
                  <th>Delivery</th>
                  <th>Timing (IST)</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => {
                  const canCancel =
                    c.status === 'scheduled' || c.status === 'queued' || c.status === 'sending';
                  const statusInfo = STATUS_META[c.status] || STATUS_META.draft;
                  const modeKey: BroadcastRenderMode =
                    c.render_mode && ['simple', 'body_html', 'full_html'].includes(c.render_mode)
                      ? c.render_mode
                      : 'body_html';
                  return (
                    <tr key={c.id}>
                      <td>
                        <div className={styles.campaignName}>{c.name}</div>
                        <div className={styles.campaignSubject}>{c.subject}</div>
                        {c.coupon_code && <span className={styles.couponTag}>{c.coupon_code}</span>}
                        {c.last_error && <div className={styles.campaignError}>{c.last_error}</div>}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>
                          {RENDER_MODE_LABEL[modeKey]}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                          {c.audience_mode}
                        </div>
                      </td>
                      <td>
                        <span className={`${styles.statusPill} ${statusInfo.className}`}>
                          {statusInfo.label}
                        </span>
                      </td>
                      <td>
                        <div>
                          <span className={styles.progressNum}>{c.sent_count}</span> /{' '}
                          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {c.total_recipients}
                          </span>{' '}
                          sent
                        </div>
                        {(c.failed_count > 0 || c.suppressed_count > 0) && (
                          <div className={styles.progressSub}>
                            {c.failed_count} failed · {c.suppressed_count} suppressed
                          </div>
                        )}
                      </td>
                      <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        {c.scheduled_for ? (
                          <div>
                            <div style={{ fontWeight: 600, color: '#0f172a' }}>
                              {formatIstDateTime(c.scheduled_for)}
                            </div>
                            <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                              Created: {formatIstDateTime(c.created_at)}
                            </div>
                          </div>
                        ) : (
                          formatIstDateTime(c.created_at)
                        )}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className={styles.historyActions}>
                          <button
                            type="button"
                            onClick={() => handleCloneCampaign(c)}
                            className={styles.btnSecondary}
                          >
                            <Copy size={12} />
                            Clone
                          </button>
                          {canCancel && (
                            <button
                              type="button"
                              disabled={cancellingId === c.id}
                              onClick={() => handleCancelCampaign(c.id, c.name)}
                              className={styles.btnDangerOutline}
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
        <div className={styles.modalBackdrop} onClick={() => !queuingCampaign && setConfirmOpen(false)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <h3 className={styles.modalTitle}>
              {sendMode === 'schedule'
                ? 'Confirm Scheduled Broadcast'
                : 'Confirm Broadcast Dispatch'}
            </h3>
            <p className={styles.modalSub}>
              Review recipient segment, mode, and timing before queuing emails.
            </p>

            <dl className={styles.summaryList}>
              <div className={styles.summaryRow}>
                <dt>Campaign</dt>
                <dd>{effectiveCampaignName}</dd>
              </div>
              <div className={styles.summaryRow}>
                <dt>Subject</dt>
                <dd>{subject}</dd>
              </div>
              <div className={styles.summaryRow}>
                <dt>Audience</dt>
                <dd>
                  {audienceTitle} ({selectedCount})
                </dd>
              </div>
              <div className={styles.summaryRow}>
                <dt>Mode</dt>
                <dd>{RENDER_MODE_LABEL[renderMode]}</dd>
              </div>
              {couponCode.trim() && renderMode !== 'full_html' && (
                <div className={styles.summaryRow}>
                  <dt>Coupon</dt>
                  <dd>{couponCode.trim().toUpperCase()}</dd>
                </div>
              )}
              <div className={`${styles.summaryRow} ${styles.summaryDivider}`}>
                <dt>Delivery Time</dt>
                <dd>
                  {sendMode === 'schedule' && scheduledUtcIso
                    ? formatIstDateTime(scheduledUtcIso)
                    : 'Immediately (Queued Now)'}
                </dd>
              </div>
            </dl>

            <div className={styles.modalActions}>
              <button
                type="button"
                disabled={queuingCampaign}
                onClick={() => setConfirmOpen(false)}
                className={styles.btnSecondary}
              >
                Go Back
              </button>
              <button
                type="button"
                disabled={queuingCampaign}
                onClick={handleConfirmedDispatch}
                className={styles.btnPrimary}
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
