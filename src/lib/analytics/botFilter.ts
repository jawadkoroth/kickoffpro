export type ReferrerSourceBucket =
  | 'Direct'
  | 'Instagram'
  | 'Meta Ads'
  | 'Google'
  | 'WhatsApp'
  | 'Other';

export type DeviceTypeBucket = 'mobile' | 'desktop' | 'tablet';

const BOT_USER_AGENT_REGEX =
  /(bot|crawl|spider|slurp|mediapartners|facebookexternalhit|meta-externalagent|whatsapp|telegram|discord|slack|twitterbot|linkedinbot|applebot|bingbot|googlebot|duckduckbot|yandex|baidu|semrush|ahrefs|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|claude-user|perplexity|anthropic|ccbot|headlesschrome|playwright|puppeteer|phantomjs|selenium|lighthouse|pagespeed|vercel|uptimerobot|pingdom|statuscake|curl|wget|python|node-fetch|go-http-client|axios|postman|insomnia)/i;

export function detectBotRequest(headers: Headers): {
  isBot: boolean;
  reason: string | null;
} {
  const userAgent = (headers.get('user-agent') || '').trim();
  if (!userAgent) {
    return { isBot: true, reason: 'empty_user_agent' };
  }

  if (BOT_USER_AGENT_REGEX.test(userAgent)) {
    return { isBot: true, reason: 'bot_user_agent' };
  }

  const purpose = (headers.get('purpose') || '').toLowerCase();
  const secPurpose = (headers.get('sec-purpose') || '').toLowerCase();
  if (
    purpose.includes('prefetch') ||
    purpose.includes('prerender') ||
    secPurpose.includes('prefetch') ||
    secPurpose.includes('prerender') ||
    headers.has('x-middleware-prefetch') ||
    headers.has('x-nextjs-data')
  ) {
    return { isBot: true, reason: 'prefetch_header' };
  }

  const acceptLang = (headers.get('accept-language') || '').trim();
  if (!acceptLang) {
    return { isBot: true, reason: 'missing_accept_language' };
  }

  return { isBot: false, reason: null };
}

export function classifyReferrerSource(params: {
  referrer?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  hasFbclid?: boolean;
}): ReferrerSourceBucket {
  const utmSource = (params.utmSource || '').trim().toLowerCase();
  const utmMedium = (params.utmMedium || '').trim().toLowerCase();
  const referrer = (params.referrer || '').trim().toLowerCase();
  const hasFbclid = Boolean(params.hasFbclid);

  const isPaidMedium = /(cpc|ppc|paid|ads|meta|fb_ads|ig_ads)/.test(utmMedium);

  if (
    hasFbclid ||
    ((/(fb|facebook|meta)/.test(utmSource) || (/instagram|ig/.test(utmSource) && isPaidMedium)))
  ) {
    return 'Meta Ads';
  }
  if (/instagram|ig/.test(utmSource)) return 'Instagram';
  if (/google|gads/.test(utmSource)) return 'Google';
  if (/whatsapp|wa/.test(utmSource)) return 'WhatsApp';

  if (referrer) {
    try {
      const url = new URL(referrer.startsWith('http') ? referrer : `https://${referrer}`);
      const host = url.hostname.replace(/^www\./, '');

      if (host.includes('kickoffpro.in') || host === 'localhost' || host === '127.0.0.1') {
        return 'Direct';
      }
      if (host.includes('instagram.com')) return 'Instagram';
      if (host.includes('facebook.com') || host === 'fb.me' || host === 'l.facebook.com' || host === 'm.facebook.com') {
        return isPaidMedium ? 'Meta Ads' : 'Meta Ads';
      }
      if (host.includes('google.')) return 'Google';
      if (host.includes('whatsapp.com') || host === 'wa.me') return 'WhatsApp';
      return 'Other';
    } catch {
      return 'Direct';
    }
  }

  return 'Direct';
}

const COUNTRY_NAME_MAP: Record<string, string> = {
  IN: 'India',
  US: 'United States',
  GB: 'United Kingdom',
  UK: 'United Kingdom',
  AE: 'United Arab Emirates',
  CA: 'Canada',
  AU: 'Australia',
  SG: 'Singapore',
  SA: 'Saudi Arabia',
  DE: 'Germany',
  FR: 'France',
  NL: 'Netherlands',
  QA: 'Qatar',
  OM: 'Oman',
  KW: 'Kuwait',
  MY: 'Malaysia',
};

export function normalizeGeoCountry(raw: string | null | undefined): string {
  const cleaned = (raw || '').trim();
  if (!cleaned || cleaned.toLowerCase() === 'unknown') return 'India';
  const upper = cleaned.toUpperCase();
  if (COUNTRY_NAME_MAP[upper]) return COUNTRY_NAME_MAP[upper];
  return cleaned;
}

export function extractProductSlug(path: string): string | null {
  const match = path.match(/^\/product\/([^/?#]+)/i);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]).slice(0, 120);
  } catch {
    return match[1].slice(0, 120);
  }
}

export function normalizeDeviceType(
  explicit: unknown,
  userAgent: string | null,
): DeviceTypeBucket {
  if (explicit === 'mobile' || explicit === 'tablet' || explicit === 'desktop') {
    return explicit;
  }
  const ua = (userAgent || '').toLowerCase();
  if (/ipad|tablet/.test(ua)) return 'tablet';
  if (/mobi|android|iphone|ipod/.test(ua)) return 'mobile';
  return 'desktop';
}
