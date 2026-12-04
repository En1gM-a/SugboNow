import type { UseQueryResult } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertRow } from '@/components/alerts/AlertRow';
import { Icon } from '@/components/icons/Icon';
import { CardError } from '@/components/today/Card';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { useMediaQuery, useNow } from '@/hooks/useBrowser';
import { useUnreadAlerts } from '@/hooks/useUnreadAlerts';
import { getDisplay, useDisplay } from '@/lib/display';
import type { Alert } from '@/types/api';
import { ago } from '@/utils/format';

const RING = [0, 18, -16, 11, -8, 4, 0].map((deg) => ({ transform: `rotate(${deg}deg)` }));
const TITLE = 'Alerts near your places';

// Rings once per sign-in for alerts that were already waiting.
const bell = { rangSinceSignIn: false };
export function resetBell() {
  bell.rangSinceSignIn = false;
}

/** The alerts near the user's places, newest first. Each opens on the Traffic map; the unread ones say "New". */
function BellList({ alerts, unreadIds }: { alerts: UseQueryResult<Alert[]>; unreadIds: Set<string> }) {
  const now = useNow(60_000);
  const sorted = useMemo(() => [...(alerts.data ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [alerts.data]);

  let body;
  if (alerts.isPending) {
    body = (
      <div className="rows-skel" aria-hidden="true">
        {[0, 1, 2].map((k) => (
          <Skeleton key={k} className="skel-row" />
        ))}
      </div>
    );
  } else if (alerts.isError) {
    body = <CardError what="your alerts" onRetry={() => void alerts.refetch()} />;
  } else if (sorted.length === 0) {
    body = <p className="bell-empty muted">No alerts near your places right now. Ingat sa dalan!</p>;
  } else {
    body = (
      <ul className="rows bell-list">
        {sorted.map((alert, j) => (
          <AlertRow
            key={alert.id}
            alert={alert}
            j={Math.min(j, 5)}
            to={`/traffic?view=all&alert=${encodeURIComponent(alert.id)}`}
            detail={
              <>
                {unreadIds.has(alert.id) && <b className="bell-new">New</b>}
                {alert.areaName ?? 'All of Metro Cebu'} · {ago(alert.createdAt, now)}
              </>
            }
          />
        ))}
      </ul>
    );
  }

  return (
    <>
      {body}
      <Link to="/traffic" className="btn btn-quiet see-all">
        See all on the traffic map
      </Link>
    </>
  );
}

/**
 * The bell (handoff <icons>): a control icon that stays still until a new alert arrives, then rings once. It rings
 * 1.1 s after sign-in if anything is unread, and whenever a refetch brings a new unread alert, never on a timer.
 * Tapping it lists the alerts near the user's places: a pop-up under the bell, or a bottom sheet on phones. Tapping
 * an alert opens it on the Traffic map. The alerts count as seen once the list closes, so the badge doesn't empty
 * before the list has been read.
 */
export function Bell() {
  const { alerts, count, unreadIds, loaded, markAllSeen } = useUnreadAlerts();
  const wide = useMediaQuery('(min-width: 720px)');
  const { still } = useDisplay();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const icon = useRef<HTMLSpanElement>(null);
  const badge = useRef<HTMLElement>(null);
  const before = useRef<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const panelId = useId();
  const titleId = useId();

  useEffect(() => {
    if (!loaded) return;
    const ring = () => {
      if (getDisplay().still) return;
      icon.current?.animate(RING, { duration: 1000, easing: 'ease-in-out' });
      badge.current?.animate([{ transform: 'scale(.4)' }, { transform: 'scale(1)' }], { duration: 400, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
    };
    const prev = before.current;
    before.current = count;
    let timer: number | undefined;
    if (prev === null) {
      if (count > 0 && !bell.rangSinceSignIn) {
        timer = window.setTimeout(() => {
          bell.rangSinceSignIn = true;
          ring();
        }, 1100);
      }
    } else if (count > prev) {
      ring();
      const added = count - prev;
      setAnnouncement(added === 1 ? '1 new alert near your places' : `${added} new alerts near your places`);
    }
    return () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        before.current = prev;
      }
    };
  }, [count, loaded]);

  const close = useCallback(
    (refocus: boolean) => {
      setOpen(false);
      markAllSeen();
      if (refocus) button.current?.focus();
    },
    [markAllSeen],
  );

  // The pop-up: focus moves to its title, and Esc, a tap outside or tabbing out of it closes it.
  const popup = open && wide;
  useEffect(() => {
    if (!popup) return;
    heading.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(true);
    };
    const onPointer = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) close(false);
    };
    const onFocus = (e: FocusEvent) => {
      if (!wrap.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('focusin', onFocus);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('focusin', onFocus);
    };
  }, [popup, close]);

  // Following a link in the list (an alert or "See all") closes it, even when the link is the page already open.
  const onPick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('a')) close(false);
  };

  const list = <BellList alerts={alerts} unreadIds={unreadIds} />;

  return (
    <span className="bell-wrap" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="btn btn-icon bell"
        aria-label={count ? `Alerts, ${count} new` : 'Alerts'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popup ? panelId : undefined}
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        <span className="bell-i" ref={icon}>
          <Icon name="bell" />
        </span>
        {count > 0 && (
          <b className="badge tabular-nums" ref={badge} aria-hidden="true">
            {count}
          </b>
        )}
      </button>
      <span className="sr-only" role="status" aria-atomic="true">
        {announcement}
      </span>
      <AnimatePresence>
        {popup && (
          <m.div
            key="bell-pop"
            id={panelId}
            className="bell-pop"
            role="dialog"
            aria-labelledby={titleId}
            onClick={onPick}
            initial={still ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={still ? { duration: 0.12 } : { type: 'spring', visualDuration: 0.22, bounce: 0 }}
          >
            <div className="bell-head">
              <h2 id={titleId} ref={heading} tabIndex={-1} className="bell-title">
                {TITLE}
              </h2>
              {count > 0 && <span className="muted small tabular-nums">{count} new</span>}
            </div>
            {list}
          </m.div>
        )}
      </AnimatePresence>
      <Sheet open={open && !wide} onClose={() => close(false)} title={TITLE}>
        <div className="bell-sheet" onClick={onPick}>
          {list}
        </div>
      </Sheet>
    </span>
  );
}
