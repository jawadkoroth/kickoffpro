import { createAdminClient } from '@/lib/supabase/admin';
import { DelhiveryProvider } from './delhivery';
import { ShiprocketProvider } from './shiprocket';
import type { ProviderConfig, ShippingProvider } from './types';

function mergeSettingsFallback(
  name: 'delhivery' | 'shiprocket',
  settings: Record<string, unknown> | null,
): ProviderConfig | null {
  if (!settings) return null;
  return {
    id: '',
    name,
    is_enabled: Boolean(settings.provider_enabled),
    is_active: settings.provider_name === name,
    environment: 'live',
    api_url:
      (settings.api_url as string | null) ??
      (name === 'shiprocket'
        ? 'https://apiv2.shiprocket.in/v1/external'
        : 'https://track.delhivery.com'),
    api_key: (settings.api_key as string | null) ?? null,
    api_secret: null,
    webhook_secret: (settings.webhook_secret as string | null) ?? null,
    token: null,
    token_expires_at: null,
    auth_email: (settings.auth_email as string | null) ?? null,
    auth_password_encrypted: (settings.auth_password as string | null) ?? null,
    pickup_name: (settings.pickup_name as string | null) ?? null,
    pickup_phone: (settings.pickup_phone as string | null) ?? null,
    pickup_gstin: null,
    pickup_line1: (settings.pickup_address_line1 as string | null) ?? null,
    pickup_line2: (settings.pickup_address_line2 as string | null) ?? null,
    pickup_city: (settings.pickup_city as string | null) ?? null,
    pickup_state: (settings.pickup_state as string | null) ?? null,
    pickup_pincode: (settings.pickup_pincode as string | null) ?? null,
    features_cod: Boolean(settings.cod_enabled ?? true),
    features_reverse: false,
    features_insurance: false,
  };
}

export function instantiateShippingProvider(config: ProviderConfig): ShippingProvider {
  if (config.name === 'shiprocket') {
    return new ShiprocketProvider(config);
  }
  return new DelhiveryProvider(config);
}

export async function getProviderConfigByName(
  providerName: 'delhivery' | 'shiprocket',
): Promise<ProviderConfig | null> {
  const supabase = createAdminClient();
  const { data: row } = await supabase
    .from('shipping_providers')
    .select('*')
    .eq('name', providerName)
    .maybeSingle();

  if (row) {
    return row as ProviderConfig;
  }

  const { data: settings } = await supabase
    .from('shipping_settings')
    .select('*')
    .limit(1)
    .maybeSingle();

  return mergeSettingsFallback(providerName, (settings as Record<string, unknown> | null) ?? null);
}

/**
 * Returns all shipping provider configs enabled for rate comparison & order booking.
 */
export async function listEnabledProviderConfigs(): Promise<ProviderConfig[]> {
  const supabase = createAdminClient();
  const { data: rows } = await supabase
    .from('shipping_providers')
    .select('*')
    .or('is_enabled.eq.true,is_active.eq.true');

  if (rows && rows.length > 0) {
    return (rows as ProviderConfig[]).filter((r) => Boolean(r.is_enabled ?? r.is_active));
  }

  const { data: settings } = await supabase
    .from('shipping_settings')
    .select('*')
    .limit(1)
    .maybeSingle();

  if (settings && settings.provider_enabled) {
    const name = settings.provider_name === 'shiprocket' ? 'shiprocket' : 'delhivery';
    const fallback = mergeSettingsFallback(name, settings as Record<string, unknown>);
    return fallback ? [fallback] : [];
  }

  return [];
}

/**
 * Resolves the single default provider configured for Storefront Pincode ETA checks.
 */
export async function getStorefrontEtaProvider(): Promise<ShippingProvider | null> {
  const supabase = createAdminClient();
  const { data: settings } = await supabase
    .from('shipping_settings')
    .select('eta_provider, provider_name, provider_enabled')
    .limit(1)
    .maybeSingle();

  const preferredName =
    (settings?.eta_provider as string | null) ||
    (settings?.provider_name as string | null) ||
    null;

  if (preferredName === 'shiprocket' || preferredName === 'delhivery') {
    const cfg = await getProviderConfigByName(preferredName);
    if (cfg && (cfg.is_enabled || cfg.is_active || settings?.provider_enabled)) {
      return instantiateShippingProvider(cfg);
    }
  }

  const enabled = await listEnabledProviderConfigs();
  return enabled[0] ? instantiateShippingProvider(enabled[0]) : null;
}
