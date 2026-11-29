import type { BroadcastRenderMode } from '@/lib/email/templates/broadcastEmail';

export interface BroadcastTemplatePreset {
  id: string;
  label: string;
  renderMode: BroadcastRenderMode;
  name: string;
  subject: string;
  previewText: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
}

export const BROADCAST_TEMPLATES: BroadcastTemplatePreset[] = [
  {
    id: 'new_drop_launch',
    label: 'New Drop Launch',
    renderMode: 'simple',
    name: 'New Drop — Heavyweight Capsule',
    subject: 'Just landed: Heavyweight Essentials Drop',
    previewText: 'Fresh colorways in 240 GSM combed cotton. Ready to ship.',
    body: `Hey {{first_name}},

Our latest Heavyweight Essentials capsule is officially live on KickoffPro.

Cut with a structured everyday drape from breathable 240 GSM combed cotton, this drop introduces limited-run ringer tees and relaxed track silhouettes built for daily rotation.

Small-batch stock moves fast—pick your size and colorway before early-batch sizing sells out.`,
    ctaLabel: 'Shop the New Drop',
    ctaUrl: 'https://www.kickoffpro.in/products',
  },
  {
    id: 'flash_sale_coupon',
    label: 'Flash Sale / Coupon Drop',
    renderMode: 'simple',
    name: '48-Hour Member Code Drop',
    subject: '{{first_name}}, your private weekend code is inside',
    previewText: 'Apply your exclusive member code at checkout for instant savings.',
    body: `Hey {{first_name}},

For the next 48 hours, we are unlocking an exclusive member offer across our active tees and everyday bottoms.

Use the code highlighted below at checkout. Every order ships fast from our studio with easy exchanges included.`,
    ctaLabel: 'Claim Offer Now',
    ctaUrl: 'https://www.kickoffpro.in/products',
  },
  {
    id: 'back_in_stock',
    label: 'Back in Stock Alert',
    renderMode: 'simple',
    name: 'Restock Alert — Bestsellers Back',
    subject: 'Restocked: Your most-requested fits are back',
    previewText: 'All core sizes from XS to XXL are available again.',
    body: `Hey {{first_name}},

They moved fast the first time—now our core Heavyweight Tees and Classic Ringers are fully restocked across all sizes.

If you missed your colorway last drop, today is the best window to lock in your fit while full size runs remain available.`,
    ctaLabel: 'Check Your Size',
    ctaUrl: 'https://www.kickoffpro.in/products',
  },
  {
    id: 'founder_note',
    label: 'Founder / Brand Note',
    renderMode: 'simple',
    name: 'Founder Note — Craft & Fabric Update',
    subject: 'A quick note from the KickoffPro studio',
    previewText: 'How we obsess over fabric weight, stitching, and everyday fit.',
    body: `Hey {{first_name}},

Thank you for being part of the KickoffPro community.

When we started KickoffPro, the goal was simple: build everyday athletic and streetwear staples that still feel crisp after fifty washes—zero shortcuts on fabric density, collar ribbing, or dye finish.

We have a few considered releases lined up over the coming weeks. Stay tuned right here for early subscriber access before public launch.`,
    ctaLabel: 'Explore the Collection',
    ctaUrl: 'https://www.kickoffpro.in/products',
  },
];

export const FULL_HTML_STARTER_EXAMPLE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>KickoffPro Studio Drop</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F4F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F4F4F5;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border:1px solid #E5E7EB;">
          <tr>
            <td style="padding:28px 32px;border-bottom:1px solid #E5E7EB;text-align:left;">
              <span style="font-size:12px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#111827;">KICKOFFPRO</span>
            </td>
          </tr>
          <tr>
            <td style="padding:40px 32px;">
              <p style="margin:0 0 12px;font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#6B7280;">LIMITED CAPSULE · NOW LIVE</p>
              <h1 style="margin:0 0 16px;font-size:28px;line-height:1.2;font-weight:700;color:#111827;">Built for Everyday Rotation.</h1>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.65;color:#374151;">Hey {{first_name}}, explore our newest 240 GSM combed-cotton silhouettes in crisp dual-tone finishes.</p>
              <a href="https://www.kickoffpro.in/products" style="display:inline-block;padding:13px 26px;background-color:#111827;color:#FFFFFF;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;text-decoration:none;">Shop Collection</a>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#F9FAFB;border-top:1px solid #E5E7EB;font-size:12px;color:#6B7280;">
              <p style="margin:0;">KickoffPro · India</p>
              <p style="margin:6px 0 0;"><a href="{{unsubscribe_url}}" style="color:#6B7280;text-decoration:underline;">Unsubscribe</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const IST_OFFSET_MS = 330 * 60 * 1000;

export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return `${d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

/**
 * Converts a datetime-local value ('YYYY-MM-DDTHH:mm') representing Asia/Kolkata (UTC+05:30)
 * into a standard UTC ISO-8601 string.
 */
export function istDateTimeInputToUtcIso(localDateTimeStr: string): string | null {
  const trimmed = (localDateTimeStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}:00+05:30`);
  if (isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function utcIsoToIstDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return getDefaultIstScheduleInput();
  const d = new Date(iso);
  if (isNaN(d.getTime())) return getDefaultIstScheduleInput();
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 16);
}

/**
 * Default schedule value: ~1 hour from now in IST, rounded cleanly to next 15-minute mark.
 */
export function getDefaultIstScheduleInput(): string {
  const nowPlusHour = Date.now() + 60 * 60 * 1000;
  const fifteenMins = 15 * 60 * 1000;
  const rounded = Math.ceil(nowPlusHour / fifteenMins) * fifteenMins;
  const ist = new Date(rounded + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 16);
}
