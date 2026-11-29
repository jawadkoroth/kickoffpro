import { NextRequest } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { apiSuccess, apiError } from '@/lib/api-response';
import {
  resolveAudienceWithNames,
  getAudienceCounts,
  extractFirstName,
  type AudienceMode,
} from '@/lib/broadcast/audience';
import { sendSingleBroadcastEmail } from '@/lib/email/sendBroadcastEmail';
import type { BroadcastRenderMode } from '@/lib/email/templates/broadcastEmail';
import { enqueue, triggerImmediateQueueProcessing } from '@/lib/jobs/queue';
import { logEvent } from '@/lib/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_MODES: AudienceMode[] = ['all', 'newsletter', 'customers', 'opted_in_buyers'];
const VALID_RENDER_MODES: BroadcastRenderMode[] = ['simple', 'body_html', 'full_html'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface CouponRow {
  id: string;
  code: string;
  discount_type: string | null;
  discount_percent: number | null;
  discount_paise: number | null;
  min_cart_paise: number | null;
  is_active: boolean | null;
  starts_at: string | null;
  expires_at: string | null;
}

function formatCouponSummary(coupon: Pick<CouponRow, 'discount_type' | 'discount_percent' | 'discount_paise' | 'min_cart_paise'>): string {
  const headline =
    coupon.discount_type === 'flat' && typeof coupon.discount_paise === 'number' && coupon.discount_paise > 0
      ? `Flat ₹${Math.round(coupon.discount_paise / 100)} OFF`
      : typeof coupon.discount_percent === 'number' && coupon.discount_percent > 0
        ? `${coupon.discount_percent}% OFF`
        : 'Special Offer';

  if (typeof coupon.min_cart_paise === 'number' && coupon.min_cart_paise > 0) {
    return `${headline} on orders above ₹${Math.round(coupon.min_cart_paise / 100)}`;
  }
  return `${headline} sitewide`;
}

async function gateAdmin() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return {
      ok: false as const,
      status: 500,
      message: 'Server misconfiguration: SUPABASE_SERVICE_ROLE_KEY is missing.',
      user: null,
    };
  }

  const ssr = await createServerSupabaseClient();
  const {
    data: { user },
  } = await ssr.auth.getUser();

  if (!user) return { ok: false as const, status: 401, message: 'Unauthorized', user: null };

  const admin = createAdminClient();
  const { data: adminUser } = await admin
    .from('admin_users')
    .select('id, role')
    .eq('id', user.id)
    .maybeSingle();

  if (!adminUser) return { ok: false as const, status: 403, message: 'Not admin', user: null };

  return { ok: true as const, admin, user };
}

export async function GET() {
  const gate = await gateAdmin();
  if (!gate.ok) return apiError(gate.status, gate.message);

  const supabase = gate.admin;

  try {
    const [campaignsRes, counts, couponsRes] = await Promise.all([
      supabase
        .from('email_campaigns')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50),
      getAudienceCounts(),
      supabase
        .from('coupons')
        .select(
          'id, code, discount_type, discount_percent, discount_paise, min_cart_paise, is_active, starts_at, expires_at',
        )
        .eq('is_active', true)
        .order('created_at', { ascending: false }),
    ]);

    if (campaignsRes.error) {
      logEvent('broadcast.list_error', { error: campaignsRes.error.message });
      return apiError(500, 'Failed to fetch campaigns list');
    }

    if (couponsRes.error) {
      logEvent('broadcast.coupons_error', { error: couponsRes.error.message });
    }

    const nowMs = Date.now();
    const activeCoupons = ((couponsRes.data || []) as CouponRow[])
      .filter((c) => {
        if (c.starts_at && new Date(c.starts_at).getTime() > nowMs) return false;
        if (c.expires_at && new Date(c.expires_at).getTime() < nowMs) return false;
        return true;
      })
      .map((c) => ({
        id: c.id,
        code: c.code,
        summary: formatCouponSummary(c),
        discount_type: c.discount_type || 'percent',
        discount_percent: c.discount_percent,
        discount_paise: c.discount_paise,
        min_cart_paise: c.min_cart_paise,
        expires_at: c.expires_at,
      }));

    return apiSuccess({
      campaigns: campaignsRes.data || [],
      audienceCounts: counts,
      activeCoupons,
      adminEmail: gate.user.email || '',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logEvent('broadcast.get_unhandled', { error: msg });
    return apiError(500, `Failed to load broadcast data: ${msg}`);
  }
}

export async function POST(req: NextRequest) {
  const gate = await gateAdmin();
  if (!gate.ok) return apiError(gate.status, gate.message);

  const supabase = gate.admin;
  const user = gate.user;

  let body: {
    action?: string;
    campaign_id?: string;
    audience_mode?: AudienceMode;
    render_mode?: BroadcastRenderMode;
    name?: string;
    subject?: string;
    preview_text?: string;
    body_html?: string;
    hero_image_url?: string;
    coupon_code?: string;
    coupon_summary?: string;
    cta_label?: string;
    cta_url?: string;
    test_email?: string;
    send_mode?: 'now' | 'schedule';
    scheduled_for?: string;
  };

  try {
    body = await req.json();
  } catch {
    return apiError(400, 'Invalid JSON body');
  }

  const action = body.action || 'preview_count';
  const renderMode: BroadcastRenderMode = VALID_RENDER_MODES.includes(
    body.render_mode as BroadcastRenderMode,
  )
    ? (body.render_mode as BroadcastRenderMode)
    : 'body_html';
  const heroImageUrl = (body.hero_image_url || '').trim() || null;
  const couponCode = (body.coupon_code || '').trim().toUpperCase() || null;

  async function resolveCouponSummary(): Promise<string | null> {
    if (!couponCode) return null;
    const explicit = (body.coupon_summary || '').trim();
    if (explicit) return explicit;
    const { data } = await supabase
      .from('coupons')
      .select('discount_type, discount_percent, discount_paise, min_cart_paise')
      .eq('code', couponCode)
      .maybeSingle();
    return data ? formatCouponSummary(data as CouponRow) : null;
  }

  // 1. Preview recipient count
  if (action === 'preview_count') {
    const mode = VALID_MODES.includes(body.audience_mode as AudienceMode)
      ? (body.audience_mode as AudienceMode)
      : 'all';
    const recipients = await resolveAudienceWithNames(mode);
    return apiSuccess({ count: recipients.length, mode });
  }

  // 2. Send instant test email (custom test_email or logged-in admin email)
  if (action === 'test_send') {
    const targetEmail = (body.test_email || user.email || '').trim().toLowerCase();
    if (!targetEmail || !EMAIL_RE.test(targetEmail)) {
      return apiError(400, 'Valid test recipient email address is required');
    }

    const subject = (body.subject || '').trim();
    const bodyHtml = (body.body_html || '').trim();
    if (!subject || !bodyHtml) {
      return apiError(400, 'Subject and email body are required for test send');
    }

    try {
      const couponSummary = await resolveCouponSummary();
      const firstName = extractFirstName(
        (user.user_metadata?.full_name as string | undefined) ||
          (user.email ? user.email.split('@')[0] : null),
      );

      const res = await sendSingleBroadcastEmail({
        to: targetEmail,
        subject,
        previewText: body.preview_text || null,
        bodyHtml,
        renderMode,
        heroImageUrl,
        couponCode,
        couponSummary,
        ctaLabel: body.cta_label || null,
        ctaUrl: body.cta_url || null,
        recipientFirstName: firstName,
        isTest: true,
      });

      logEvent('broadcast.test_sent', {
        admin: user.email || user.id,
        recipient: targetEmail,
        resend_id: res.id,
        render_mode: renderMode,
      });
      return apiSuccess({
        message: `Test email sent successfully to ${targetEmail}`,
        resendId: res.id,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logEvent('broadcast.test_failed', { recipient: targetEmail, error: msg });
      return apiError(500, `Failed to send test email: ${msg}`);
    }
  }

  // 3. Cancel scheduled / queued / sending campaign
  if (action === 'cancel_campaign') {
    const campaignId = (body.campaign_id || '').trim();
    if (!campaignId) {
      return apiError(400, 'campaign_id is required');
    }

    const { data: cancelled, error: cancelErr } = await supabase
      .from('email_campaigns')
      .update({
        status: 'cancelled',
        cancelled_at: new Date().toISOString(),
      })
      .eq('id', campaignId)
      .in('status', ['scheduled', 'queued', 'sending'])
      .select('id, name')
      .maybeSingle();

    if (cancelErr) {
      return apiError(500, 'Failed to cancel campaign');
    }
    if (!cancelled) {
      return apiError(400, 'Campaign is not in a cancellable state');
    }

    // Retire still-queued chunk jobs for this campaign so worker skips them cleanly
    await supabase
      .from('job_queue')
      .update({ status: 'dead', last_error: 'Campaign cancelled by admin' })
      .eq('kind', 'email.broadcast_chunk')
      .eq('status', 'queued')
      .contains('payload', { campaignId });

    logEvent('broadcast.campaign_cancelled', {
      campaign_id: campaignId,
      admin: user.email || user.id,
    });

    return apiSuccess({
      message: `Campaign "${cancelled.name}" cancelled cleanly.`,
      campaignId,
    });
  }

  // 4. Queue or schedule full broadcast campaign
  if (action === 'send_campaign') {
    const name = (body.name || '').trim();
    const subject = (body.subject || '').trim();
    const bodyHtml = (body.body_html || '').trim();
    const audienceMode = VALID_MODES.includes(body.audience_mode as AudienceMode)
      ? (body.audience_mode as AudienceMode)
      : 'all';

    if (!name || !subject || !bodyHtml) {
      return apiError(400, 'Campaign Name, Subject, and Content body are required');
    }

    const isScheduled = body.send_mode === 'schedule';
    let scheduledDate: Date | null = null;
    if (isScheduled) {
      const parsed = new Date(body.scheduled_for || '');
      if (isNaN(parsed.getTime())) {
        return apiError(400, 'Please pick a valid scheduled date and time (IST).');
      }
      if (parsed.getTime() <= Date.now() + 30_000) {
        return apiError(400, 'Scheduled send time must be at least 1 minute in the future.');
      }
      scheduledDate = parsed;
    }

    const recipients = await resolveAudienceWithNames(audienceMode);
    if (recipients.length === 0) {
      return apiError(400, 'No active, non-suppressed recipients found for this audience.');
    }

    const couponSummary = await resolveCouponSummary();

    const { data: campaign, error: insertError } = await supabase
      .from('email_campaigns')
      .insert({
        name,
        subject,
        preview_text: body.preview_text || null,
        body_html: bodyHtml,
        render_mode: renderMode,
        hero_image_url: heroImageUrl,
        coupon_code: couponCode,
        cta_label: renderMode === 'full_html' ? null : body.cta_label || null,
        cta_url: renderMode === 'full_html' ? null : body.cta_url || null,
        audience_mode: audienceMode,
        status: isScheduled ? 'scheduled' : 'queued',
        scheduled_for: scheduledDate ? scheduledDate.toISOString() : null,
        total_recipients: recipients.length,
        sent_count: 0,
        failed_count: 0,
        suppressed_count: 0,
        created_by: user.id,
      })
      .select('id')
      .single();

    if (insertError || !campaign) {
      logEvent('broadcast.insert_failed', { error: insertError?.message });
      return apiError(500, 'Failed to initialize broadcast campaign');
    }

    const campaignId = campaign.id;
    const baseTimeMs = scheduledDate ? scheduledDate.getTime() : Date.now();

    // Split into rate-safe chunks of 25 emails with deterministic idempotency keys
    const CHUNK_SIZE = 25;
    const totalChunks = Math.ceil(recipients.length / CHUNK_SIZE);

    for (let i = 0; i < totalChunks; i++) {
      const slice = recipients.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      const chunkEmails = slice.map((r) => r.email);
      const recipientNames: Record<string, string> = {};
      for (const r of slice) {
        if (r.firstName) {
          recipientNames[r.email] = r.firstName;
        }
      }

      const isLastChunk = i === totalChunks - 1;
      const runAt = new Date(baseTimeMs + i * 4000);

      await enqueue(
        {
          kind: 'email.broadcast_chunk',
          idempotencyKey: `email.broadcast.${campaignId}.chunk.${i}`,
          payload: {
            campaignId,
            emails: chunkEmails,
            recipientNames,
            subject,
            previewText: body.preview_text || null,
            bodyHtml,
            renderMode,
            heroImageUrl,
            couponCode,
            couponSummary,
            ctaLabel: renderMode === 'full_html' ? null : body.cta_label || null,
            ctaUrl: renderMode === 'full_html' ? null : body.cta_url || null,
            chunkIndex: i,
            totalChunks,
            isLastChunk,
          },
          runAt,
          maxAttempts: 3,
        },
        supabase,
      );
    }

    if (!isScheduled) {
      // Trigger immediate processing for the first chunk while remaining chunks follow via worker
      triggerImmediateQueueProcessing();
    }

    logEvent('broadcast.campaign_queued', {
      campaign_id: campaignId,
      total_recipients: recipients.length,
      total_chunks: totalChunks,
      mode: audienceMode,
      render_mode: renderMode,
      scheduled_for: scheduledDate ? scheduledDate.toISOString() : null,
    });

    return apiSuccess({
      message: isScheduled
        ? `Campaign "${name}" scheduled for ${recipients.length} recipients.`
        : `Broadcast campaign "${name}" enqueued successfully for ${recipients.length} recipients.`,
      campaignId,
      totalRecipients: recipients.length,
      totalChunks,
      status: isScheduled ? 'scheduled' : 'queued',
      scheduledFor: scheduledDate ? scheduledDate.toISOString() : null,
    });
  }

  return apiError(400, `Unknown action: ${action}`);
}
