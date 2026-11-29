import { createAdminClient } from '@/lib/supabase/admin';

export type AudienceMode = 'all' | 'newsletter' | 'customers' | 'opted_in_buyers';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || !EMAIL_RE.test(cleaned)) return null;
  return cleaned;
}

export function extractFirstName(fullName: unknown): string | null {
  if (typeof fullName !== 'string') return null;
  const trimmed = fullName.trim();
  if (!trimmed) return null;
  const first = trimmed.split(/\s+/)[0] || '';
  return first.length > 0 ? first : null;
}

/**
 * Fetch all suppressed email addresses (marketing_suppressions + unsubscribed newsletter rows).
 * Explicitly surfaces database errors instead of silently returning empty sets.
 */
export async function getSuppressedEmailsSet(
  supabase = createAdminClient(),
): Promise<Set<string>> {
  const suppressed = new Set<string>();

  const [suppRes, unsubRes] = await Promise.all([
    supabase.from('marketing_suppressions').select('email').limit(10000),
    supabase
      .from('newsletter_subscribers')
      .select('email')
      .not('unsubscribed_at', 'is', null)
      .limit(10000),
  ]);

  if (suppRes.error) {
    throw new Error(`marketing_suppressions query failed: ${suppRes.error.message}`);
  }
  if (unsubRes.error) {
    throw new Error(`newsletter_subscribers unsubscribed query failed: ${unsubRes.error.message}`);
  }

  for (const row of suppRes.data ?? []) {
    const e = normalizeEmail((row as { email?: string }).email);
    if (e) suppressed.add(e);
  }

  for (const row of unsubRes.data ?? []) {
    const e = normalizeEmail((row as { email?: string }).email);
    if (e) suppressed.add(e);
  }

  return suppressed;
}

/**
 * Active newsletter subscriber emails, already filtered against marketing suppressions.
 */
export async function getNewsletterEmails(
  supabase = createAdminClient(),
  suppressedSet?: Set<string>,
): Promise<string[]> {
  const suppressed = suppressedSet ?? (await getSuppressedEmailsSet(supabase));
  const { data, error } = await supabase
    .from('newsletter_subscribers')
    .select('email')
    .is('unsubscribed_at', null)
    .limit(10000);

  if (error) {
    throw new Error(`newsletter_subscribers query failed: ${error.message}`);
  }

  const unique = new Set<string>();
  for (const row of data ?? []) {
    const email = normalizeEmail((row as { email?: string }).email);
    if (email && !suppressed.has(email)) {
      unique.add(email);
    }
  }

  return Array.from(unique);
}

/**
 * Past buyer records (email + best first name) from valid non-cancelled, non-failed orders.
 */
export async function getCustomerRecipientMap(
  supabase = createAdminClient(),
  opts?: { optedInOnly?: boolean; suppressedSet?: Set<string> },
): Promise<Map<string, string | null>> {
  const suppressed = opts?.suppressedSet ?? (await getSuppressedEmailsSet(supabase));

  let query = supabase
    .from('orders')
    .select('customer, order_status, payment_status, accepts_marketing, created_at')
    .order('created_at', { ascending: false })
    .limit(10000);

  if (opts?.optedInOnly) {
    query = query.eq('accepts_marketing', true);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`orders audience query failed: ${error.message}`);
  }

  const recipients = new Map<string, string | null>();

  for (const raw of data ?? []) {
    const row = raw as {
      customer?: { email?: string; name?: string } | null;
      order_status?: string | null;
      payment_status?: string | null;
    };

    if (row.order_status === 'cancelled' || row.payment_status === 'failed') {
      continue;
    }

    const email = normalizeEmail(row.customer?.email);
    if (!email || suppressed.has(email)) continue;

    if (!recipients.has(email)) {
      recipients.set(email, extractFirstName(row.customer?.name));
    } else if (!recipients.get(email)) {
      recipients.set(email, extractFirstName(row.customer?.name));
    }
  }

  return recipients;
}

export async function getCustomerEmails(
  supabase = createAdminClient(),
  opts?: { optedInOnly?: boolean; suppressedSet?: Set<string> },
): Promise<string[]> {
  const map = await getCustomerRecipientMap(supabase, opts);
  return Array.from(map.keys());
}

/**
 * Resolves the deduplicated recipient list + optional first names (`{{first_name}}` personalization).
 */
export async function resolveAudienceWithNames(
  mode: AudienceMode,
): Promise<Array<{ email: string; firstName: string | null }>> {
  const supabase = createAdminClient();
  const suppressed = await getSuppressedEmailsSet(supabase);

  if (mode === 'newsletter') {
    const [newsletter, customerMap] = await Promise.all([
      getNewsletterEmails(supabase, suppressed),
      getCustomerRecipientMap(supabase, { optedInOnly: false, suppressedSet: suppressed }),
    ]);
    return newsletter.sort().map((email) => ({
      email,
      firstName: customerMap.get(email) ?? null,
    }));
  }

  if (mode === 'customers') {
    const map = await getCustomerRecipientMap(supabase, { optedInOnly: false, suppressedSet: suppressed });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([email, firstName]) => ({ email, firstName }));
  }

  if (mode === 'opted_in_buyers') {
    const map = await getCustomerRecipientMap(supabase, { optedInOnly: true, suppressedSet: suppressed });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([email, firstName]) => ({ email, firstName }));
  }

  const [newsletter, customerMap] = await Promise.all([
    getNewsletterEmails(supabase, suppressed),
    getCustomerRecipientMap(supabase, { optedInOnly: false, suppressedSet: suppressed }),
  ]);

  const combined = new Map<string, string | null>(customerMap);
  for (const email of newsletter) {
    if (!combined.has(email)) {
      combined.set(email, null);
    }
  }

  return Array.from(combined.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([email, firstName]) => ({ email, firstName }));
}

/**
 * Resolve the deduplicated recipient email list for a broadcast audience mode.
 */
export async function resolveAudience(mode: AudienceMode): Promise<string[]> {
  const rows = await resolveAudienceWithNames(mode);
  return rows.map((r) => r.email);
}

/**
 * Return exact deduplicated recipient counts per audience segment plus suppression count.
 */
export async function getAudienceCounts(): Promise<{
  all: number;
  newsletter: number;
  customers: number;
  opted_in_buyers: number;
  suppressed: number;
}> {
  const supabase = createAdminClient();
  const suppressed = await getSuppressedEmailsSet(supabase);

  const [newsletter, customers, optedInBuyers] = await Promise.all([
    getNewsletterEmails(supabase, suppressed),
    getCustomerEmails(supabase, { optedInOnly: false, suppressedSet: suppressed }),
    getCustomerEmails(supabase, { optedInOnly: true, suppressedSet: suppressed }),
  ]);

  const combined = new Set<string>([...newsletter, ...customers]);

  return {
    all: combined.size,
    newsletter: newsletter.length,
    customers: customers.length,
    opted_in_buyers: optedInBuyers.length,
    suppressed: suppressed.size,
  };
}
