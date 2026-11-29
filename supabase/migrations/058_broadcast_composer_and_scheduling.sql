-- Migration 058: Broadcast composer modes (simple, body_html, full_html), scheduling, hero image & coupon block

ALTER TABLE public.email_campaigns
  ADD COLUMN IF NOT EXISTS render_mode TEXT NOT NULL DEFAULT 'body_html',
  ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS hero_image_url TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS coupon_code TEXT DEFAULT NULL;

ALTER TABLE public.email_campaigns
  DROP CONSTRAINT IF EXISTS email_campaigns_render_mode_check;

ALTER TABLE public.email_campaigns
  ADD CONSTRAINT email_campaigns_render_mode_check
  CHECK (render_mode IN ('simple', 'body_html', 'full_html'));

ALTER TABLE public.email_campaigns
  DROP CONSTRAINT IF EXISTS email_campaigns_status_check;

ALTER TABLE public.email_campaigns
  ADD CONSTRAINT email_campaigns_status_check
  CHECK (status IN ('draft', 'scheduled', 'queued', 'sending', 'sent', 'failed', 'cancelled'));

CREATE INDEX IF NOT EXISTS idx_email_campaigns_scheduled_for
  ON public.email_campaigns (scheduled_for)
  WHERE status = 'scheduled';
