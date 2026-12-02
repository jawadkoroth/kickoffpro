import { NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export interface GateAdminSuccess {
  ok: true;
  supabase: ReturnType<typeof createAdminClient>;
  adminName: string;
  userId: string;
  userEmail?: string;
  authMethod: 'bearer' | 'cookie' | 'dev';
}

export interface GateAdminError {
  ok: false;
  status: number;
  message: string;
}

export type GateAdminResult = GateAdminSuccess | GateAdminError;

function extractAdminFirstName(fullName: unknown, email: string | undefined): string {
  if (typeof fullName === 'string' && fullName.trim()) {
    const firstWord = fullName.trim().split(/\s+/)[0];
    if (firstWord) {
      return firstWord.charAt(0).toUpperCase() + firstWord.slice(1);
    }
  }
  if (email && email.includes('@')) {
    const localPart = email.split('@')[0] || '';
    const firstToken = localPart.split(/[._-]/)[0];
    if (firstToken) {
      return firstToken.charAt(0).toUpperCase() + firstToken.slice(1).toLowerCase();
    }
  }
  return 'Admin';
}

/**
 * Dual-Auth Admin Guard for /api/admin/* routes.
 *
 * 1. Checks for `Authorization: Bearer <token>` first (used by native mobile app).
 *    Validates JWT using `adminClient.auth.getUser(token)` and checks `admin_users` table.
 * 2. If no `Bearer` header, falls back to cookie-based session via `createServerSupabaseClient()`.
 * 3. Supports LOCAL_DEV_ADMIN=true on localhost.
 */
export async function gateAdmin(req: NextRequest): Promise<GateAdminResult> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() && !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) {
    return {
      ok: false,
      status: 500,
      message: 'Server misconfiguration: Supabase keys are missing.',
    };
  }

  const host = req.headers.get('host') || '';
  const isLocalhost =
    host.startsWith('localhost:') ||
    host === 'localhost' ||
    host.startsWith('127.0.0.1:') ||
    host === '127.0.0.1';
  const isLocalDevAdmin = process.env.LOCAL_DEV_ADMIN === 'true' && isLocalhost;

  const adminClient = createAdminClient();

  // 1. Check for Bearer token first (Mobile App Auth)
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
  if (authHeader && /^bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^bearer\s+/i, '').trim();
    if (token) {
      try {
        const { data: { user }, error: authErr } = await adminClient.auth.getUser(token);
        if (authErr || !user) {
          return {
            ok: false,
            status: 401,
            message: `Unauthorized: ${authErr?.message || 'Invalid or expired Bearer token'}`,
          };
        }

        // Verify user is an authorized admin in `admin_users` table
        const { data: adminUser, error: adminErr } = await adminClient
          .from('admin_users')
          .select('id')
          .eq('id', user.id)
          .maybeSingle();

        if (adminErr || !adminUser) {
          return {
            ok: false,
            status: 403,
            message: 'Forbidden: User is not an authorized admin.',
          };
        }

        const metaName =
          (user.user_metadata?.full_name as string | undefined) ||
          (user.user_metadata?.name as string | undefined);
        const adminName = extractAdminFirstName(metaName, user.email);

        return {
          ok: true,
          supabase: adminClient,
          adminName,
          userId: user.id,
          userEmail: user.email,
          authMethod: 'bearer',
        };
      } catch (err) {
        return {
          ok: false,
          status: 401,
          message: 'Unauthorized: Bearer token validation failed.',
        };
      }
    }
  }

  // 2. Fall back to cookie-based session check (Web Admin Panel Auth)
  let adminName = 'Admin';
  try {
    const serverSupabase = await createServerSupabaseClient();
    const { data: { user } } = await serverSupabase.auth.getUser();

    if (!isLocalDevAdmin) {
      if (!user) {
        return { ok: false, status: 401, message: 'Unauthorized: No session or token found.' };
      }

      const { data: adminUser, error: adminErr } = await adminClient
        .from('admin_users')
        .select('id')
        .eq('id', user.id)
        .maybeSingle();

      if (adminErr || !adminUser) {
        return { ok: false, status: 403, message: 'Forbidden: User is not an authorized admin.' };
      }

      const metaName =
        (user.user_metadata?.full_name as string | undefined) ||
        (user.user_metadata?.name as string | undefined);
      adminName = extractAdminFirstName(metaName, user.email);

      return {
        ok: true,
        supabase: adminClient,
        adminName,
        userId: user.id,
        userEmail: user.email,
        authMethod: 'cookie',
      };
    } else {
      if (user) {
        const metaName =
          (user.user_metadata?.full_name as string | undefined) ||
          (user.user_metadata?.name as string | undefined);
        adminName = extractAdminFirstName(metaName, user.email);
      }
      return {
        ok: true,
        supabase: adminClient,
        adminName,
        userId: user?.id || 'dev-admin-id',
        userEmail: user?.email,
        authMethod: 'dev',
      };
    }
  } catch {
    if (!isLocalDevAdmin) {
      return { ok: false, status: 401, message: 'Unauthorized' };
    }
    return {
      ok: true,
      supabase: adminClient,
      adminName: 'Admin',
      userId: 'dev-admin-id',
      authMethod: 'dev',
    };
  }
}
