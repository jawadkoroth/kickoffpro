import { logEvent } from '@/lib/log';
import { getUnsubscribeUrls } from './unsubscribe';
import {
  applyBroadcastTextTokens,
  renderBroadcastEmail,
  type BroadcastRenderMode,
  type BroadcastRenderOptions,
} from './templates/broadcastEmail';

export { renderBroadcastEmail, type BroadcastRenderMode, type BroadcastRenderOptions };

function siteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://www.kickoffpro.in'
  );
}

/**
 * Dispatch a single broadcast/marketing email via Resend with RFC 8058 List-Unsubscribe headers.
 */
export async function sendSingleBroadcastEmail(opts: {
  to: string;
  subject: string;
  previewText?: string | null;
  bodyHtml: string;
  renderMode?: BroadcastRenderMode | null;
  heroImageUrl?: string | null;
  couponCode?: string | null;
  couponSummary?: string | null;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  recipientFirstName?: string | null;
  isTest?: boolean;
}): Promise<{ id?: string }> {
  const {
    to,
    subject,
    previewText,
    bodyHtml,
    renderMode = 'body_html',
    heroImageUrl,
    couponCode,
    couponSummary,
    ctaLabel,
    ctaUrl,
    recipientFirstName,
    isTest,
  } = opts;

  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) {
    throw new Error('RESEND_API_KEY is not configured in environment variables');
  }

  const { Resend } = await import('resend');
  const resend = new Resend(resendApiKey);
  const from = process.env.EMAIL_FROM || 'KickoffPro Offers <orders@kickoffpro.in>';

  const { webUrl, apiUrl } = getUnsubscribeUrls(to);

  const html = renderBroadcastEmail({
    subject,
    previewText,
    bodyHtml,
    renderMode,
    heroImageUrl,
    couponCode,
    couponSummary,
    ctaLabel,
    ctaUrl,
    unsubscribeUrl: webUrl,
    siteUrl: siteUrl(),
    recipientFirstName,
  });

  const personalizedSubject = applyBroadcastTextTokens(subject, recipientFirstName);
  const finalSubject = isTest ? `[TEST] ${personalizedSubject}` : personalizedSubject;

  const { data, error } = await resend.emails.send({
    from,
    to,
    subject: finalSubject,
    html,
    headers: {
      'List-Unsubscribe': `<${apiUrl}>, <${webUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  });

  if (error) {
    throw new Error(`Resend broadcast error: ${error.message} (${error.name || 'SEND_ERROR'})`);
  }

  return { id: data?.id };
}
