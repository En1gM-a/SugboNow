// Small browser-state hooks: a clock for "x min ago" labels, media queries and online status.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Re-renders every `everyMs`, so relative times stay current. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs]);
  return now;
}

/**
 * Re-renders at the start of every minute, so a clock turns over with the device's clock instead of up to a minute late.
 * It also catches up the moment the page is shown again: after a phone or laptop sleeps, the timer can fire late.
 */
export function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setTimeout(() => setNow(Date.now()), 60_000 - (now % 60_000) + 50);
    return () => window.clearTimeout(id);
  }, [now]);
  useEffect(() => {
    const catchUp = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    document.addEventListener('visibilitychange', catchUp);
    return () => document.removeEventListener('visibilitychange', catchUp);
  }, []);
  return now;
}

/** True while the media query matches; used where phones and desktop show different things, not just different sizes. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', listener);
      return () => list.removeEventListener('change', listener);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine);
}

/** A button's success state: true for about 1.2 s after flash() (handoff <motion>, Buttons). */
export function useDoneFlash(): [boolean, () => void] {
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flash = useCallback(() => {
    setDone(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(false), 1200);
  }, []);
  return [done, flash];
}
