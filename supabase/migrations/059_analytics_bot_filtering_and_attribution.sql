-- ==============================================================================
-- Migration 059: Analytics Bot Filtering, Attribution, Events & Human Funnel
-- ==============================================================================

-- 1. Enrich visitor_sessions with bot guard, attribution, device, and page title
ALTER TABLE public.visitor_sessions
  ADD COLUMN IF NOT EXISTS is_bot BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bot_reason TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS referrer_source TEXT NOT NULL DEFAULT 'Direct',
  ADD COLUMN IF NOT EXISTS utm_source TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS utm_medium TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS utm_campaign TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS device_type TEXT NOT NULL DEFAULT 'desktop',
  ADD COLUMN IF NOT EXISTS page_title TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_visitor_sessions_human_active
  ON public.visitor_sessions(last_active_at DESC)
  WHERE is_bot = false;

CREATE INDEX IF NOT EXISTS idx_visitor_sessions_is_bot
  ON public.visitor_sessions(is_bot);

-- 2. Granular visitor_events table for product views, funnel & live activity feed
CREATE TABLE IF NOT EXISTS public.visitor_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id TEXT NOT NULL REFERENCES public.visitor_sessions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL DEFAULT 'page_view'
    CHECK (event_type IN ('page_view', 'add_to_cart', 'checkout', 'ordered')),
  path TEXT NOT NULL DEFAULT '/',
  page_title TEXT DEFAULT NULL,
  product_slug TEXT DEFAULT NULL,
  country TEXT NOT NULL DEFAULT 'India',
  state TEXT NOT NULL DEFAULT 'Unknown',
  city TEXT NOT NULL DEFAULT 'Unknown',
  device_type TEXT NOT NULL DEFAULT 'desktop',
  referrer_source TEXT NOT NULL DEFAULT 'Direct',
  is_bot BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_visitor_events_human_recent
  ON public.visitor_events(created_at DESC)
  WHERE is_bot = false;

CREATE INDEX IF NOT EXISTS idx_visitor_events_product_slug
  ON public.visitor_events(product_slug, created_at DESC)
  WHERE is_bot = false AND product_slug IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_visitor_events_session
  ON public.visitor_events(session_id, created_at DESC);

ALTER TABLE public.visitor_events ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'visitor_events' AND policyname = 'Service role full access on visitor_events'
  ) THEN
    CREATE POLICY "Service role full access on visitor_events"
      ON public.visitor_events FOR ALL
      USING (auth.role() = 'service_role')
      WITH CHECK (auth.role() = 'service_role');
  END IF;
END $$;

GRANT ALL ON TABLE public.visitor_events TO anon, authenticated, service_role;

-- 3. Mark stale bot/crawler & US datacenter phantom sessions as is_bot = true
UPDATE public.visitor_sessions
SET
  is_bot = true,
  bot_reason = CASE
    WHEN user_agent IS NULL OR btrim(user_agent) = '' THEN 'empty_user_agent'
    WHEN user_agent ~* '(bot|crawl|spider|slurp|mediapartners|facebookexternalhit|meta-externalagent|whatsapp|telegram|discord|slack|twitterbot|linkedinbot|applebot|bingbot|googlebot|duckduckbot|yandex|baidu|semrush|ahrefs|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|claude-user|perplexity|anthropic|ccbot|headlesschrome|playwright|puppeteer|phantomjs|selenium|lighthouse|pagespeed|vercel|uptimerobot|pingdom|statuscake|curl|wget|python|node-fetch|go-http-client|axios|postman|insomnia)'
      THEN 'bot_user_agent'
    ELSE 'stale_datacenter_us'
  END
WHERE is_bot = false
  AND (
    user_agent IS NULL
    OR btrim(user_agent) = ''
    OR user_agent ~* '(bot|crawl|spider|slurp|mediapartners|facebookexternalhit|meta-externalagent|whatsapp|telegram|discord|slack|twitterbot|linkedinbot|applebot|bingbot|googlebot|duckduckbot|yandex|baidu|semrush|ahrefs|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|claude-user|perplexity|anthropic|ccbot|headlesschrome|playwright|puppeteer|phantomjs|selenium|lighthouse|pagespeed|vercel|uptimerobot|pingdom|statuscake|curl|wget|python|node-fetch|go-http-client|axios|postman|insomnia)'
    OR (
      country IN ('US', 'United States')
      AND city IN ('San Jose', 'Newark', 'Ashburn', 'Boardman', 'Mountain View', 'Santa Clara', 'Council Bluffs', 'Boydton')
      AND added_to_cart_at IS NULL
      AND reached_checkout_at IS NULL
    )
  );

-- 4. Replace record_visitor_heartbeat with bot-aware, attribution & event-logging RPC
DROP FUNCTION IF EXISTS public.record_visitor_heartbeat(
  TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, BIGINT
);

CREATE OR REPLACE FUNCTION public.record_visitor_heartbeat(
  p_session_id TEXT,
  p_user_id UUID DEFAULT NULL,
  p_ip_address TEXT DEFAULT NULL,
  p_country TEXT DEFAULT 'India',
  p_state TEXT DEFAULT 'Unknown',
  p_city TEXT DEFAULT 'Unknown',
  p_current_path TEXT DEFAULT '/',
  p_referrer TEXT DEFAULT NULL,
  p_user_agent TEXT DEFAULT NULL,
  p_product_count INTEGER DEFAULT 0,
  p_cart_total_paise BIGINT DEFAULT 0,
  p_is_bot BOOLEAN DEFAULT false,
  p_bot_reason TEXT DEFAULT NULL,
  p_referrer_source TEXT DEFAULT 'Direct',
  p_utm_source TEXT DEFAULT NULL,
  p_utm_medium TEXT DEFAULT NULL,
  p_utm_campaign TEXT DEFAULT NULL,
  p_device_type TEXT DEFAULT 'desktop',
  p_page_title TEXT DEFAULT NULL,
  p_event_type TEXT DEFAULT 'page_view',
  p_product_slug TEXT DEFAULT NULL
) RETURNS VOID AS $$
DECLARE
  v_prev_path TEXT;
  v_prev_cart_count INTEGER;
  v_clean_path TEXT;
  v_clean_country TEXT;
  v_clean_state TEXT;
  v_clean_city TEXT;
  v_clean_device TEXT;
  v_clean_source TEXT;
  v_resolved_event TEXT;
  v_should_log_event BOOLEAN := false;
BEGIN
  v_clean_path := COALESCE(NULLIF(btrim(p_current_path), ''), '/');
  v_clean_country := COALESCE(NULLIF(btrim(p_country), ''), 'India');
  v_clean_state := COALESCE(NULLIF(btrim(p_state), ''), 'Unknown');
  v_clean_city := COALESCE(NULLIF(btrim(p_city), ''), 'Unknown');
  v_clean_device := CASE
    WHEN p_device_type IN ('mobile', 'desktop', 'tablet') THEN p_device_type
    ELSE 'desktop'
  END;
  v_clean_source := COALESCE(NULLIF(btrim(p_referrer_source), ''), 'Direct');

  SELECT vs.current_path, COALESCE(act.product_count, 0)
  INTO v_prev_path, v_prev_cart_count
  FROM public.visitor_sessions vs
  LEFT JOIN public.active_carts_tracker act ON act.session_id = vs.id
  WHERE vs.id = p_session_id;

  IF p_event_type IN ('page_view', 'add_to_cart', 'checkout', 'ordered') THEN
    v_resolved_event := p_event_type;
  ELSIF v_clean_path LIKE '/checkout%' THEN
    v_resolved_event := 'checkout';
  ELSE
    v_resolved_event := 'page_view';
  END IF;

  INSERT INTO public.visitor_sessions (
    id,
    user_id,
    ip_address,
    country,
    state,
    city,
    current_path,
    referrer,
    user_agent,
    last_active_at,
    created_at,
    added_to_cart_at,
    reached_checkout_at,
    is_bot,
    bot_reason,
    referrer_source,
    utm_source,
    utm_medium,
    utm_campaign,
    device_type,
    page_title
  ) VALUES (
    p_session_id,
    p_user_id,
    p_ip_address,
    v_clean_country,
    v_clean_state,
    v_clean_city,
    v_clean_path,
    p_referrer,
    p_user_agent,
    NOW(),
    NOW(),
    CASE WHEN NOT COALESCE(p_is_bot, false) AND (COALESCE(p_product_count, 0) > 0 OR v_resolved_event = 'add_to_cart') THEN NOW() ELSE NULL END,
    CASE WHEN NOT COALESCE(p_is_bot, false) AND (v_clean_path LIKE '/checkout%' OR v_resolved_event = 'checkout') THEN NOW() ELSE NULL END,
    COALESCE(p_is_bot, false),
    p_bot_reason,
    v_clean_source,
    NULLIF(btrim(p_utm_source), ''),
    NULLIF(btrim(p_utm_medium), ''),
    NULLIF(btrim(p_utm_campaign), ''),
    v_clean_device,
    NULLIF(btrim(p_page_title), '')
  )
  ON CONFLICT (id) DO UPDATE SET
    user_id = COALESCE(EXCLUDED.user_id, visitor_sessions.user_id),
    ip_address = COALESCE(EXCLUDED.ip_address, visitor_sessions.ip_address),
    country = CASE WHEN EXCLUDED.country <> '' AND EXCLUDED.country <> 'Unknown' THEN EXCLUDED.country ELSE visitor_sessions.country END,
    state = CASE WHEN EXCLUDED.state <> '' AND EXCLUDED.state <> 'Unknown' THEN EXCLUDED.state ELSE visitor_sessions.state END,
    city = CASE WHEN EXCLUDED.city <> '' AND EXCLUDED.city <> 'Unknown' THEN EXCLUDED.city ELSE visitor_sessions.city END,
    current_path = EXCLUDED.current_path,
    referrer = COALESCE(visitor_sessions.referrer, EXCLUDED.referrer),
    user_agent = COALESCE(EXCLUDED.user_agent, visitor_sessions.user_agent),
    last_active_at = NOW(),
    added_to_cart_at = CASE
      WHEN NOT EXCLUDED.is_bot AND (COALESCE(p_product_count, 0) > 0 OR v_resolved_event = 'add_to_cart') THEN NOW()
      ELSE visitor_sessions.added_to_cart_at
    END,
    reached_checkout_at = CASE
      WHEN NOT EXCLUDED.is_bot AND (EXCLUDED.current_path LIKE '/checkout%' OR v_resolved_event = 'checkout') THEN NOW()
      ELSE visitor_sessions.reached_checkout_at
    END,
    is_bot = visitor_sessions.is_bot OR EXCLUDED.is_bot,
    bot_reason = COALESCE(EXCLUDED.bot_reason, visitor_sessions.bot_reason),
    referrer_source = CASE
      WHEN visitor_sessions.referrer_source = 'Direct' AND EXCLUDED.referrer_source <> 'Direct' THEN EXCLUDED.referrer_source
      ELSE visitor_sessions.referrer_source
    END,
    utm_source = COALESCE(visitor_sessions.utm_source, EXCLUDED.utm_source),
    utm_medium = COALESCE(visitor_sessions.utm_medium, EXCLUDED.utm_medium),
    utm_campaign = COALESCE(visitor_sessions.utm_campaign, EXCLUDED.utm_campaign),
    device_type = COALESCE(EXCLUDED.device_type, visitor_sessions.device_type),
    page_title = COALESCE(EXCLUDED.page_title, visitor_sessions.page_title);

  IF NOT COALESCE(p_is_bot, false) THEN
    INSERT INTO public.active_carts_tracker (
      session_id, product_count, cart_total_paise, updated_at
    ) VALUES (
      p_session_id,
      GREATEST(0, COALESCE(p_product_count, 0)),
      GREATEST(0, COALESCE(p_cart_total_paise, 0)),
      NOW()
    )
    ON CONFLICT (session_id) DO UPDATE SET
      product_count = GREATEST(0, COALESCE(EXCLUDED.product_count, 0)),
      cart_total_paise = GREATEST(0, COALESCE(EXCLUDED.cart_total_paise, 0)),
      updated_at = NOW();

    -- Only append granular event when session is new, path changed, cart items increased, or explicit conversion event
    IF v_prev_path IS NULL THEN
      v_should_log_event := true;
    ELSIF v_prev_path IS DISTINCT FROM v_clean_path THEN
      v_should_log_event := true;
    ELSIF v_resolved_event IN ('add_to_cart', 'checkout', 'ordered') THEN
      v_should_log_event := true;
    ELSIF COALESCE(p_product_count, 0) > COALESCE(v_prev_cart_count, 0) THEN
      v_should_log_event := true;
      v_resolved_event := 'add_to_cart';
    END IF;

    IF v_should_log_event THEN
      INSERT INTO public.visitor_events (
        session_id,
        event_type,
        path,
        page_title,
        product_slug,
        country,
        state,
        city,
        device_type,
        referrer_source,
        is_bot,
        created_at
      ) VALUES (
        p_session_id,
        v_resolved_event,
        v_clean_path,
        NULLIF(btrim(p_page_title), ''),
        NULLIF(btrim(p_product_slug), ''),
        v_clean_country,
        v_clean_state,
        v_clean_city,
        v_clean_device,
        v_clean_source,
        false,
        NOW()
      );
    END IF;
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

GRANT EXECUTE ON FUNCTION public.record_visitor_heartbeat TO anon, authenticated, service_role;

-- 5. Update get_live_analytics_snapshot to strictly exclude is_bot = true
CREATE OR REPLACE FUNCTION public.get_live_analytics_snapshot()
RETURNS JSON AS $$
DECLARE
  v_visitors_right_now INT;
  v_visitors_last_15m INT;
  v_sessions_today INT;
  v_sessions_yesterday INT;
  v_active_carts_count INT;
  v_active_carts_total_paise BIGINT;
  v_checking_out_count INT;
  v_funnel_added_to_cart_today INT;
  v_funnel_reached_checkout_today INT;
  v_orders_today_count INT;
  v_orders_today_revenue_paise BIGINT;
  v_today_start_ist TIMESTAMPTZ;
  v_yesterday_start_ist TIMESTAMPTZ;
BEGIN
  v_today_start_ist := ((NOW() AT TIME ZONE 'Asia/Kolkata')::date AT TIME ZONE 'Asia/Kolkata');
  v_yesterday_start_ist := (((NOW() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '1 day') AT TIME ZONE 'Asia/Kolkata');

  SELECT COUNT(*) INTO v_visitors_right_now
  FROM public.visitor_sessions
  WHERE is_bot = false
    AND last_active_at >= (NOW() - INTERVAL '5 minutes');

  SELECT COUNT(*) INTO v_visitors_last_15m
  FROM public.visitor_sessions
  WHERE is_bot = false
    AND last_active_at >= (NOW() - INTERVAL '15 minutes');

  SELECT COUNT(*) INTO v_sessions_today
  FROM public.visitor_sessions
  WHERE is_bot = false
    AND last_active_at >= v_today_start_ist;

  SELECT COUNT(*) INTO v_sessions_yesterday
  FROM public.visitor_sessions
  WHERE is_bot = false
    AND last_active_at >= v_yesterday_start_ist
    AND last_active_at < v_today_start_ist;

  SELECT COUNT(*), COALESCE(SUM(act.cart_total_paise), 0)
  INTO v_active_carts_count, v_active_carts_total_paise
  FROM public.active_carts_tracker act
  INNER JOIN public.visitor_sessions vs ON vs.id = act.session_id
  WHERE vs.is_bot = false
    AND act.product_count > 0
    AND act.updated_at >= (NOW() - INTERVAL '15 minutes');

  SELECT COUNT(*) INTO v_checking_out_count
  FROM public.visitor_sessions
  WHERE is_bot = false
    AND current_path LIKE '/checkout%'
    AND last_active_at >= (NOW() - INTERVAL '5 minutes');

  SELECT COUNT(*) INTO v_funnel_added_to_cart_today
  FROM public.visitor_sessions vs
  WHERE vs.is_bot = false
    AND vs.last_active_at >= v_today_start_ist
    AND (
      vs.added_to_cart_at >= v_today_start_ist
      OR EXISTS (
        SELECT 1 FROM public.active_carts_tracker act
        WHERE act.session_id = vs.id AND act.product_count > 0 AND act.updated_at >= v_today_start_ist
      )
    );

  SELECT COUNT(*) INTO v_funnel_reached_checkout_today
  FROM public.visitor_sessions
  WHERE is_bot = false
    AND (
      reached_checkout_at >= v_today_start_ist
      OR (current_path LIKE '/checkout%' AND last_active_at >= v_today_start_ist)
    );

  SELECT COUNT(*), COALESCE(SUM(total_paise), 0)
  INTO v_orders_today_count, v_orders_today_revenue_paise
  FROM public.orders
  WHERE created_at >= v_today_start_ist
    AND order_status <> 'cancelled'
    AND payment_status NOT IN ('failed', 'refunded')
    AND (payment_status IN ('paid', 'confirmed', 'cod_confirmed') OR payment_method = 'cod');

  RETURN json_build_object(
    'visitors_right_now', COALESCE(v_visitors_right_now, 0),
    'visitors_last_15m', COALESCE(v_visitors_last_15m, 0),
    'sessions_today', COALESCE(v_sessions_today, 0),
    'sessions_yesterday', COALESCE(v_sessions_yesterday, 0),
    'active_carts_count', COALESCE(v_active_carts_count, 0),
    'active_carts_total_paise', COALESCE(v_active_carts_total_paise, 0),
    'checking_out_count', COALESCE(v_checking_out_count, 0),
    'funnel_added_to_cart_today', GREATEST(COALESCE(v_funnel_added_to_cart_today, 0), COALESCE(v_active_carts_count, 0)),
    'funnel_reached_checkout_today', GREATEST(COALESCE(v_funnel_reached_checkout_today, 0), COALESCE(v_checking_out_count, 0), COALESCE(v_orders_today_count, 0)),
    'orders_today_count', COALESCE(v_orders_today_count, 0),
    'orders_today_revenue_paise', COALESCE(v_orders_today_revenue_paise, 0),
    'db_now', NOW()
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

GRANT EXECUTE ON FUNCTION public.get_live_analytics_snapshot TO anon, authenticated, service_role;
