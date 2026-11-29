-- Migration 057: Product shipping weight & dimensions, multi-provider enablement, and booked package/rate audit

-- 1. Product-level shipping dimensions
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS weight_grams INTEGER NOT NULL DEFAULT 300 CHECK (weight_grams > 0),
  ADD COLUMN IF NOT EXISTS length_cm NUMERIC(6,2) NOT NULL DEFAULT 26 CHECK (length_cm > 0),
  ADD COLUMN IF NOT EXISTS breadth_cm NUMERIC(6,2) NOT NULL DEFAULT 20 CHECK (breadth_cm > 0),
  ADD COLUMN IF NOT EXISTS height_cm NUMERIC(6,2) NOT NULL DEFAULT 3 CHECK (height_cm > 0);

-- 2. Allow multiple shipping providers to be enabled simultaneously for rate comparison & booking
--    while keeping `is_active` (partial unique index) as the single Storefront Pincode ETA default.
ALTER TABLE public.shipping_providers
  ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.shipping_providers
   SET is_enabled = TRUE
 WHERE is_active = TRUE
    OR COALESCE(NULLIF(TRIM(api_key), ''), NULLIF(TRIM(auth_email), '')) IS NOT NULL;

-- 3. Storefront Pincode ETA default provider on singleton settings
ALTER TABLE public.shipping_settings
  ADD COLUMN IF NOT EXISTS eta_provider TEXT;

UPDATE public.shipping_settings
   SET eta_provider = COALESCE(NULLIF(TRIM(eta_provider), ''), provider_name, 'shiprocket')
 WHERE eta_provider IS NULL;

-- 4. Persisted package specs & booked courier/rate on orders and shipments
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS package_weight_grams INTEGER,
  ADD COLUMN IF NOT EXISTS package_length_cm NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS package_breadth_cm NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS package_height_cm NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS booked_courier_name TEXT,
  ADD COLUMN IF NOT EXISTS booked_courier_id TEXT,
  ADD COLUMN IF NOT EXISTS booked_shipping_mode TEXT,
  ADD COLUMN IF NOT EXISTS booked_rate_inr NUMERIC(10,2);

ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS length_cm NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS breadth_cm NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS height_cm NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS booked_courier_name TEXT,
  ADD COLUMN IF NOT EXISTS booked_courier_id TEXT,
  ADD COLUMN IF NOT EXISTS booked_shipping_mode TEXT,
  ADD COLUMN IF NOT EXISTS booked_rate_inr NUMERIC(10,2);
