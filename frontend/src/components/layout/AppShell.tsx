import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useEffect, useState } from 'react';
import { NavLink, useLocation, useOutlet } from 'react-router-dom';
import { SignOutDialog } from '@/components/auth/SignOutDialog';
import { Icon } from '@/components/icons/Icon';
import { useOnline } from '@/hooks/useBrowser';
import { useBrief } from '@/hooks/useFeeds';
import { useSignOut } from '@/hooks/useSignOut';
import { useStretchyPill } from '@/hooks/useStretchyPill';
import { useDisplay } from '@/lib/display';
import { activeTab, preloadRoute, TABS } from '@/lib/nav';
import { formatTime } from '@/utils/format';
import { Header } from './Header';

/** Keeps the outlet it had when it mounted, so a leaving page keeps showing its own content while it exits. */
function FrozenOutlet() {
  const outlet = useOutlet();
  const [frozen] = useState(outlet);
  return frozen;
}

const preload = (to: string) => ({
  onPointerEnter: () => preloadRoute(to),
  onFocus: () => preloadRoute(to),
  onTouchStart: () => preloadRoute(to),
});

/**
 * Desktop (≥ 1024px): a floating dark glass rail with the logo mark, the five tabs, a divider and Sign out. Each button
 * shows its name in a dark label beside it on hover and on keyboard focus; screen readers get the name from aria-label.
 * Esc hides the labels without moving the pointer or focus (WCAG 1.4.13), until the pointer leaves the rail or focus moves.
 */
function NavRail({ onSignOut }: { onSignOut: () => void }) {
  const { pathname } = useLocation();
  const { box, pill } = useStretchyPill('y', activeTab(pathname), 999);
  const [hushed, setHushed] = useState(false);
  useEffect(() => {
    const hush = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHushed(true);
    };
    document.addEventListener('keydown', hush);
    return () => document.removeEventListener('keydown', hush);
  }, []);
  return (
    <nav className="rail night" aria-label="Main" data-hushed={hushed || undefined} onPointerLeave={() => setHushed(false)} onFocus={() => setHushed(false)}>
      <span className="mark rail-mark" aria-hidden="true" />
      <div className="rail-tabs" ref={box}>
        <span className="rail-pill" ref={pill} aria-hidden="true" />
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.to === '/'} className="rail-btn" data-tab aria-label={tab.label} {...preload(tab.to)}>
            <Icon name={tab.icon} />
            <span className="rail-tip" aria-hidden="true">
              {tab.label}
            </span>
          </NavLink>
        ))}
      </div>
      <span className="rail-sep" aria-hidden="true" />
      <button type="button" className="rail-btn rail-out" aria-label="Sign out" onClick={onSignOut}>
        <Icon name="sign-out" />
        <span className="rail-tip" aria-hidden="true">
          Sign out
        </span>
      </button>
    </nav>
  );
}

/** Phones and tablets (< 1024px): a floating glass tab bar, fixed 10px above the bottom edge. */
function TabBar() {
  const { pathname } = useLocation();
  const { box, pill } = useStretchyPill('x', activeTab(pathname), 18);
  return (
    <nav className="tabbar glass" aria-label="Main">
      <div className="tabbar-tabs" ref={box}>
        <span className="tab-pill" ref={pill} aria-hidden="true" />
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.to === '/'} className="tab" data-tab {...preload(tab.to)}>
            <Icon name={tab.icon} />
            {tab.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

/** Above the cached data when the phone loses its connection (handoff <polish>). */
function OfflineBanner() {
  const online = useOnline();
  const brief = useBrief();
  if (online) return null;
  return (
    <p className="offline glass" role="status">
      You&apos;re offline.{brief.dataUpdatedAt > 0 && ` Showing info from ${formatTime(new Date(brief.dataUpdatedAt))}.`}
    </p>
  );
}

/**
 * The app shell for signed-in pages (handoff <layout>). Everything floats on the sky; the header, tabs and rail stay
 * still. Only the content area moves between pages: the leaving page fades, shrinks slightly and blurs (200 ms),
 * then the new page plays its own entrance.
 */
export function AppShell() {
  const location = useLocation();
  const { lite, still } = useDisplay();
  const signOut = useSignOut();
  const [leaving, setLeaving] = useState(false);

  // Still mode keeps only a short fade (120 ms); Lite mode drops the blur.
  const leave = still ? { opacity: 0 } : { opacity: 0, scale: 0.985, ...(lite ? {} : { filter: 'blur(8px)' }) };

  return (
    <div className="app">
      <NavRail onSignOut={() => setLeaving(true)} />
      <div className="shell">
        <Header />
        <OfflineBanner />
        <main id="main" className="page-host" tabIndex={-1}>
          <AnimatePresence mode="wait" initial={false}>
            <m.div key={location.pathname} className="page-slot" exit={leave} transition={{ duration: still ? 0.12 : 0.2, ease: [0.32, 0, 0.67, 0] }}>
              <FrozenOutlet />
            </m.div>
          </AnimatePresence>
        </main>
      </div>
      <TabBar />
      <SignOutDialog open={leaving} onClose={() => setLeaving(false)} signOut={signOut} />
    </div>
  );
}
