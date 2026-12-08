import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';

/** A user counts as "on the system now" if their last heartbeat is newer than this. */
export const ONLINE_WINDOW_MS = 2 * 60 * 1000;

/** The browser beats once a minute, so the window has to be wider than the interval. */
const BEAT_MS = 60 * 1000;

export function isOnline(lastSeenAt?: string | null): boolean {
  if (!lastSeenAt) return false;
  const seen = new Date(lastSeenAt).getTime();
  return Number.isFinite(seen) && Date.now() - seen < ONLINE_WINDOW_MS;
}

/** "من 3 دقيقة" / "من ساعتين" — short, for the tooltip next to the dot. */
export function lastSeenLabel(
  lastSeenAt: string | null | undefined,
  t: (k: string, v?: Record<string, string | number>) => string,
): string {
  if (!lastSeenAt) return t('Never signed in');
  const mins = Math.max(0, Math.round((Date.now() - new Date(lastSeenAt).getTime()) / 60000));
  if (mins < 1) return t('Just now');
  if (mins < 60) return t('{n} min ago', { n: mins });
  const hours = Math.round(mins / 60);
  if (hours < 24) return t('{n} h ago', { n: hours });
  return t('{n} d ago', { n: Math.round(hours / 24) });
}

/**
 * Tells the server this session is alive, once a minute, while the tab is open.
 * Mount once, high in the tree.
 *
 * The RPC stamps the REAL signed-in user (auth.uid), not the impersonated one,
 * so an admin viewing as someone else never makes that person look online.
 */
export function useHeartbeat(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;

    const beat = () => {
      if (stopped || document.visibilityState === 'hidden') return;
      // ⚠ `supabase.rpc(...)` بيرجّع باني كسول: الطلب مابيتبعتش غير جوه `then`.
      // `void supabase.rpc('heartbeat')` كان **مابيبعتش حاجة خالص** — ولا طلب واحد
      // وصل السيرفر من يوم ما النبضة اتكتبت، فالنقطة الخضرا مكانتش بتشتغل وجدول
      // الحضور فضل فاضي والناس شغالة. الغلطة صامتة تمامًا: مفيش إيرور ولا تحذير،
      // الكود شكله سليم وهو مش بيعمل حاجة. أي نداء Supabase لازم يتعمله await أو
      // يتربط بـ then — مفيش حاجة اسمها «ابعت وانسى» هنا.
      supabase.rpc('heartbeat').then(undefined, () => { /* نبضة ضايعة مش مشكلة */ });
    };

    beat();
    const timer = window.setInterval(beat, BEAT_MS);
    // Beat as soon as the tab comes back, instead of waiting out the interval.
    document.addEventListener('visibilitychange', beat);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', beat);
    };
  }, [enabled]);
}

/** Re-renders every 30s so the dots go grey on their own without a reload. */
export function useOnlineTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick(n => n + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return tick;
}
