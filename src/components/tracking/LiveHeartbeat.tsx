'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useCart } from '@/lib/cart';

const STORAGE_KEY = 'kp_live_session_id';
const HUMAN_VERIFIED_KEY = 'kp_human_verified';
export const ANALYTICS_EXCLUDE_KEY = 'kp_analytics_ignore';

const CLIENT_BOT_UA_RE =
  /(bot|crawl|spider|slurp|headlesschrome|playwright|puppeteer|phantomjs|selenium|lighthouse|pagespeed|vercel|uptimerobot)/i;

function isAllowedHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (process.env.NEXT_PUBLIC_ENABLE_LOCAL_ANALYTICS === 'true') return true;
  const host = (window.location.hostname || '').toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.endsWith('.vercel.app')
  ) {
    return false;
  }
  return true;
}

function isAutomatedBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
  try {
    if (window.localStorage.getItem(ANALYTICS_EXCLUDE_KEY) === '1') return true;
  } catch {
    // Ignore storage restriction
  }
  if (navigator.webdriver === true) return true;
  if ((document.visibilityState as string) === 'prerender') return true;
  if (window.innerWidth === 0 || window.innerHeight === 0) return true;
  if (CLIENT_BOT_UA_RE.test(navigator.userAgent || '')) return true;
  return false;
}

function detectDeviceType(): 'mobile' | 'tablet' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  if (w < 768) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

function getOrCreateSessionId(): string {
  if (typeof window === 'undefined') return '';
  try {
    let id = window.sessionStorage.getItem(STORAGE_KEY);
    if (!id || id.length < 5) {
      id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : 'sess_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      window.sessionStorage.setItem(STORAGE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

export default function LiveHeartbeat() {
  const pathname = usePathname();
  const { totalItems, totalPaise } = useCart();

  const referrerRef = useRef<string | null>(null);
  const attributionRef = useRef<{
    utmSource: string | null;
    utmMedium: string | null;
    utmCampaign: string | null;
    hasFbclid: boolean;
  }>({
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    hasFbclid: false,
  });

  const isSendingRef = useRef(false);
  const pendingResendRef = useRef(false);
  const prevCartCountRef = useRef<number>(totalItems || 0);
  const humanVerifiedRef = useRef<boolean>(false);

  const latestPayloadRef = useRef({
    path: pathname || '/',
    productCount: totalItems || 0,
    cartTotalPaise: totalPaise || 0,
  });

  latestPayloadRef.current = {
    path: pathname || '/',
    productCount: totalItems || 0,
    cartTotalPaise: totalPaise || 0,
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (document.referrer) {
      referrerRef.current = document.referrer;
    }
    const params = new URLSearchParams(window.location.search);
    attributionRef.current = {
      utmSource: params.get('utm_source'),
      utmMedium: params.get('utm_medium'),
      utmCampaign: params.get('utm_campaign'),
      hasFbclid: params.has('fbclid'),
    };
    try {
      if (window.sessionStorage.getItem(HUMAN_VERIFIED_KEY) === '1') {
        humanVerifiedRef.current = true;
      }
    } catch {}
  }, []);

  const sendHeartbeat = async (explicitEvent?: 'page_view' | 'add_to_cart' | 'checkout' | 'ordered') => {
    if (typeof window === 'undefined') return;
    if (!isAllowedHost() || isAutomatedBrowser()) return;

    const snap = latestPayloadRef.current;
    if (!snap.path || snap.path.startsWith('/admin') || snap.path.startsWith('/api')) {
      return;
    }

    if (!humanVerifiedRef.current) return;

    const sessionId = getOrCreateSessionId();
    if (!sessionId) return;

    if (isSendingRef.current) {
      pendingResendRef.current = true;
      return;
    }
    isSendingRef.current = true;
    pendingResendRef.current = false;

    const resolvedEventType =
      explicitEvent ||
      (snap.path.startsWith('/checkout')
        ? 'checkout'
        : snap.path.startsWith('/order/') || /^\/orders\/[^/]+/.test(snap.path)
          ? 'ordered'
          : 'page_view');

    const payload = {
      sessionId,
      path: snap.path,
      pageTitle: typeof document !== 'undefined' ? document.title.slice(0, 140) : null,
      referrer: referrerRef.current,
      utmSource: attributionRef.current.utmSource,
      utmMedium: attributionRef.current.utmMedium,
      utmCampaign: attributionRef.current.utmCampaign,
      hasFbclid: attributionRef.current.hasFbclid,
      deviceType: detectDeviceType(),
      eventType: resolvedEventType,
      productCount: snap.productCount,
      cartTotalPaise: snap.cartTotalPaise,
    };

    const postHeartbeat = (url: string) =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify(payload),
      });

    try {
      let res = await postHeartbeat('/api/tracking/heartbeat').catch(() => null);
      if (!res || !res.ok) {
        res = await postHeartbeat('/api/session/heartbeat').catch(() => null);
      }
      if (res && !res.ok) {
        console.warn('[Heartbeat warning]', res.status);
      }
    } catch {
      // Non-fatal telemetry failure
    } finally {
      isSendingRef.current = false;
      if (pendingResendRef.current) {
        pendingResendRef.current = false;
        void sendHeartbeat();
      }
    }
  };

  // Human proof gate: wait ~1200ms dwell OR first real user interaction before first ping
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!isAllowedHost() || isAutomatedBrowser()) return;
    const snapPath = pathname || '/';
    if (snapPath.startsWith('/admin') || snapPath.startsWith('/api')) return;

    const nextCount = totalItems || 0;
    const increasedCart = nextCount > prevCartCountRef.current;
    prevCartCountRef.current = nextCount;

    if (humanVerifiedRef.current) {
      void sendHeartbeat(increasedCart ? 'add_to_cart' : undefined);
      return;
    }

    let cancelled = false;
    const verifyAndSend = () => {
      if (cancelled || humanVerifiedRef.current) return;
      if (isAutomatedBrowser() || document.visibilityState !== 'visible') return;
      humanVerifiedRef.current = true;
      try {
        window.sessionStorage.setItem(HUMAN_VERIFIED_KEY, '1');
      } catch {}
      void sendHeartbeat(increasedCart ? 'add_to_cart' : undefined);
    };

    const dwellTimer = window.setTimeout(verifyAndSend, 1200);
    const events: Array<keyof WindowEventMap> = [
      'pointermove',
      'scroll',
      'touchstart',
      'keydown',
    ];
    const onInteract = () => {
      verifyAndSend();
    };
    for (const evt of events) {
      window.addEventListener(evt, onInteract, { once: true, passive: true });
    }

    return () => {
      cancelled = true;
      window.clearTimeout(dwellTimer);
      for (const evt of events) {
        window.removeEventListener(evt, onInteract);
      }
    };
  }, [pathname, totalItems, totalPaise]);

  // Periodic keepalive every 30s while visible and verified human
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && humanVerifiedRef.current) {
        void sendHeartbeat();
      }
    }, 30000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && humanVerifiedRef.current) {
        void sendHeartbeat();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [pathname, totalItems, totalPaise]);

  return null;
}
