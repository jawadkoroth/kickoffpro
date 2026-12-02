-- Migration 061: Add Push Notification Preference Toggles to admin_push_tokens

ALTER TABLE public.admin_push_tokens
  ADD COLUMN IF NOT EXISTS notify_orders BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_returns BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_rto BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_inventory BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN public.admin_push_tokens.notify_orders IS 'Receive push notifications for new orders';
COMMENT ON COLUMN public.admin_push_tokens.notify_returns IS 'Receive push notifications for return and exchange requests';
COMMENT ON COLUMN public.admin_push_tokens.notify_rto IS 'Receive push notifications for RTO exceptions';
COMMENT ON COLUMN public.admin_push_tokens.notify_inventory IS 'Receive push notifications for low and out of stock alerts';
