-- =============================================
-- KickoffPro — 060 Native Admin FCM Push Tokens
--
-- Stores FCM device tokens registered by the KickoffPro Admin
-- Android native app.
--
-- Schema:
--   id           UUID PRIMARY KEY DEFAULT gen_random_uuid()
--   user_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
--   fcm_token    TEXT NOT NULL UNIQUE
--   device_model TEXT
--   platform     TEXT NOT NULL DEFAULT 'ANDROID'
--   created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
--   updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
-- =============================================

CREATE TABLE IF NOT EXISTS admin_push_tokens (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  fcm_token    TEXT        NOT NULL UNIQUE,
  device_model TEXT,
  platform     TEXT        NOT NULL DEFAULT 'ANDROID',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_push_tokens_user
  ON admin_push_tokens(user_id);

ALTER TABLE admin_push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin manage admin_push_tokens" ON admin_push_tokens;
CREATE POLICY "Admin manage admin_push_tokens"
  ON admin_push_tokens FOR ALL
  USING (auth.uid() IN (SELECT id FROM admin_users));
