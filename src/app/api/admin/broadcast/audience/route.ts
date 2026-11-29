import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { apiSuccess, apiError } from '@/lib/api-response';
import { extractFirstName, normalizeEmail } from '@/lib/broadcast/audience';
import { logEvent } from '@/lib/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AudienceSegmentFilter =
  | 'all'
  | 'newsletter'
  | 'customers'
  | 'opted_in_buyers'
  | 'suppressed';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface DirectoryRow {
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
    .select('id')
    .eq('id', user.id)
    .maybeSingle();

  if (!adminUser) return { ok: false as const, status: 403, message: 'Not admin', user: null };

  return { ok: true as const, admin, user };
}

function escapeCsvCell(value: string | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula triggers while preserving normal text/emails
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

async function buildAudienceDirectory(supabase: ReturnType<typeof createAdminClient>) {
  const [subRes, ordRes, supRes] = await Promise.all([
    supabase
      .from('newsletter_subscribers')
      .select('email, source, created_at, unsubscribed_at')
      .order('created_at', { ascending: false })
      .limit(10000),
    supabase
      .from('orders')
      .select('customer, accepts_marketing, order_status, payment_status, created_at')
      .not('customer', 'is', null)
      .order('created_at', { ascending: false })
      .limit(10000),
    supabase
      .from('marketing_suppressions')
      .select('email, reason, source, created_at')
      .order('created_at', { ascending: false })
      .limit(10000),
  ]);

  if (subRes.error) {
    throw new Error(`newsletter_subscribers query failed: ${subRes.error.message}`);
  }
  if (ordRes.error) {
    throw new Error(`orders query failed: ${ordRes.error.message}`);
  }
  if (supRes.error) {
    throw new Error(`marketing_suppressions query failed: ${supRes.error.message}`);
  }

  const map = new Map<string, DirectoryRow>();

  function getOrCreate(email: string): DirectoryRow {
    let row = map.get(email);
    if (!row) {
      row = {
        email,
        firstName: null,
        inNewsletter: false,
        isCustomer: false,
        acceptsMarketing: false,
        suppressed: false,
        suppressionReason: null,
        suppressionSource: null,
        sourceLabel: '',
        lastSeenAt: null,
      };
      map.set(email, row);
    }
    return row;
  }

  function updateLastSeen(row: DirectoryRow, iso: string | null) {
    if (!iso) return;
    if (!row.lastSeenAt || new Date(iso).getTime() > new Date(row.lastSeenAt).getTime()) {
      row.lastSeenAt = iso;
    }
  }

  for (const s of subRes.data || []) {
    const email = normalizeEmail(s.email);
    if (!email) continue;
    const row = getOrCreate(email);
    if (!s.unsubscribed_at) {
      row.inNewsletter = true;
      row.sourceLabel = row.sourceLabel || `Newsletter (${s.source || 'footer'})`;
    } else if (!row.sourceLabel) {
      row.sourceLabel = `Newsletter (unsubscribed)`;
    }
    updateLastSeen(row, s.created_at || null);
  }

  for (const o of ordRes.data || []) {
    if (o.order_status === 'cancelled' || o.payment_status === 'failed') continue;
    const cust = o.customer as { email?: string; name?: string } | null;
    const email = normalizeEmail(cust?.email);
    if (!email) continue;
    const row = getOrCreate(email);
    row.isCustomer = true;
    if (o.accepts_marketing === true) {
      row.acceptsMarketing = true;
    }
    if (!row.firstName) {
      row.firstName = extractFirstName(cust?.name);
    }
    if (row.inNewsletter) {
      row.sourceLabel = 'Newsletter + Customer';
    } else {
      row.sourceLabel = o.accepts_marketing ? 'Customer (Opted-in)' : 'Customer';
    }
    updateLastSeen(row, o.created_at || null);
  }

  for (const sup of supRes.data || []) {
    const email = normalizeEmail(sup.email);
    if (!email) continue;
    const row = getOrCreate(email);
    row.suppressed = true;
    row.suppressionReason = sup.reason || 'unsubscribed';
    row.suppressionSource = sup.source || 'user_action';
    if (!row.sourceLabel) {
      row.sourceLabel = 'Suppressed';
    }
    updateLastSeen(row, sup.created_at || null);
  }

  const allRows = Array.from(map.values()).sort((a, b) => {
    const aMs = a.lastSeenAt ? new Date(a.lastSeenAt).getTime() : 0;
    const bMs = b.lastSeenAt ? new Date(b.lastSeenAt).getTime() : 0;
    return bMs - aMs;
  });

  return allRows;
}

function matchesSegment(row: DirectoryRow, segment: AudienceSegmentFilter): boolean {
  if (segment === 'suppressed') return row.suppressed;
  if (row.suppressed) return false;
  if (segment === 'newsletter') return row.inNewsletter;
  if (segment === 'customers') return row.isCustomer;
  if (segment === 'opted_in_buyers') return row.isCustomer && row.acceptsMarketing;
  // 'all' -> active non-suppressed reachable recipients
  return row.inNewsletter || row.isCustomer;
}

export async function GET(req: NextRequest) {
  const gate = await gateAdmin();
  if (!gate.ok) return apiError(gate.status, gate.message);

  try {
    const { searchParams } = new URL(req.url);
    const segmentParam = (searchParams.get('segment') || 'all') as AudienceSegmentFilter;
    const segment: AudienceSegmentFilter = [
      'all',
      'newsletter',
      'customers',
      'opted_in_buyers',
      'suppressed',
    ].includes(segmentParam)
      ? segmentParam
      : 'all';
    const q = (searchParams.get('q') || '').trim().toLowerCase();
    const format = searchParams.get('format');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(10, parseInt(searchParams.get('limit') || '50', 10) || 50));

    const directory = await buildAudienceDirectory(gate.admin);

    const segmentCounts = {
      all: directory.filter((r) => matchesSegment(r, 'all')).length,
      newsletter: directory.filter((r) => matchesSegment(r, 'newsletter')).length,
      customers: directory.filter((r) => matchesSegment(r, 'customers')).length,
      opted_in_buyers: directory.filter((r) => matchesSegment(r, 'opted_in_buyers')).length,
      suppressed: directory.filter((r) => matchesSegment(r, 'suppressed')).length,
    };

    const filtered = directory.filter((row) => {
      if (!matchesSegment(row, segment)) return false;
      if (!q) return true;
      return (
        row.email.includes(q) ||
        (row.firstName ? row.firstName.toLowerCase().includes(q) : false) ||
        row.sourceLabel.toLowerCase().includes(q)
      );
    });

    if (format === 'csv') {
      const headers = [
        'email',
        'first_name',
        'source',
        'in_newsletter',
        'is_customer',
        'accepts_marketing',
        'suppressed',
        'suppression_reason',
        'last_seen_at',
      ];
      const lines = [
        headers.join(','),
        ...filtered.map((r) =>
          [
            escapeCsvCell(r.email),
            escapeCsvCell(r.firstName || ''),
            escapeCsvCell(r.sourceLabel),
            escapeCsvCell(r.inNewsletter),
            escapeCsvCell(r.isCustomer),
            escapeCsvCell(r.acceptsMarketing),
            escapeCsvCell(r.suppressed),
            escapeCsvCell(r.suppressionReason || ''),
            escapeCsvCell(r.lastSeenAt || ''),
          ].join(','),
        ),
      ];

      const filename = `kickoffpro-audience-${segment}-${new Date().toISOString().slice(0, 10)}.csv`;
      return new NextResponse(lines.join('\r\n'), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;
    const items = filtered.slice(offset, offset + limit);

    return apiSuccess({
      items,
      total,
      page: safePage,
      limit,
      totalPages,
      segment,
      segmentCounts,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logEvent('broadcast.audience_get_error', { error: msg });
    return apiError(500, `Failed to load audience directory: ${msg}`);
  }
}

export async function POST(req: NextRequest) {
  const gate = await gateAdmin();
  if (!gate.ok) return apiError(gate.status, gate.message);

  let body: {
    action?: string;
    email?: string;
    reason?: string;
  };
  try {
    body = await req.json();
  } catch {
    return apiError(400, 'Invalid JSON body');
  }

  const action = body.action || '';
  const email = normalizeEmail(body.email);

  if (!email || !EMAIL_RE.test(email)) {
    return apiError(400, 'Please enter a valid email address.');
  }

  const supabase = gate.admin;

  try {
    if (action === 'add_subscriber') {
      // Remove from suppressions if present since admin explicitly added subscriber
      await supabase.from('marketing_suppressions').delete().eq('email', email);

      const { data: existing, error: lookupErr } = await supabase
        .from('newsletter_subscribers')
        .select('id, unsubscribed_at')
        .eq('email', email)
        .limit(1)
        .maybeSingle();

      if (lookupErr) {
        return apiError(500, `Failed checking subscriber: ${lookupErr.message}`);
      }

      if (existing) {
        if (existing.unsubscribed_at) {
          const { error: reactivateErr } = await supabase
            .from('newsletter_subscribers')
            .update({ unsubscribed_at: null, source: 'admin_manual' })
            .eq('id', existing.id);
          if (reactivateErr) {
            return apiError(500, `Failed reactivating subscriber: ${reactivateErr.message}`);
          }
        }
      } else {
        const { error: insertErr } = await supabase.from('newsletter_subscribers').insert({
          email,
          source: 'admin_manual',
          unsubscribed_at: null,
        });
        if (insertErr && insertErr.code !== '23505') {
          return apiError(500, `Failed adding subscriber: ${insertErr.message}`);
        }
      }

      logEvent('broadcast.subscriber_added', { email, admin: gate.user.email || gate.user.id });
      return apiSuccess({ message: `${email} added to active newsletter subscribers.` });
    }

    if (action === 'suppress') {
      const reason = (body.reason || 'admin_manual').trim().slice(0, 120) || 'admin_manual';
      const { error: supErr } = await supabase.from('marketing_suppressions').upsert(
        {
          email,
          reason,
          source: 'admin_panel',
        },
        { onConflict: 'email' },
      );

      if (supErr) {
        return apiError(500, `Failed suppressing email: ${supErr.message}`);
      }

      await supabase
        .from('newsletter_subscribers')
        .update({ unsubscribed_at: new Date().toISOString() })
        .eq('email', email)
        .is('unsubscribed_at', null);

      logEvent('broadcast.email_suppressed', { email, reason, admin: gate.user.email || gate.user.id });
      return apiSuccess({ message: `${email} suppressed from all future broadcasts.` });
    }

    if (action === 'unsuppress') {
      const { error: delErr } = await supabase
        .from('marketing_suppressions')
        .delete()
        .eq('email', email);

      if (delErr) {
        return apiError(500, `Failed unsuppressing email: ${delErr.message}`);
      }

      await supabase
        .from('newsletter_subscribers')
        .update({ unsubscribed_at: null })
        .eq('email', email);

      logEvent('broadcast.email_unsuppressed', { email, admin: gate.user.email || gate.user.id });
      return apiSuccess({ message: `${email} removed from suppression list.` });
    }

    return apiError(400, `Unknown audience action: ${action}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logEvent('broadcast.audience_post_error', { error: msg });
    return apiError(500, `Audience update failed: ${msg}`);
  }
}
