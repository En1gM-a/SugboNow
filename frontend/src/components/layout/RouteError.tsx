import { useEffect, useRef, useState } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/Button';
import { useOnline } from '@/hooks/useBrowser';
import { canAutoReload, isChunkLoadError, reloadForNewVersion } from '@/lib/chunkError';
import { PageSkeleton } from './Page';

/** In the app shell's content area (the header and tabs still work), or alone on the sky. */
type Place = 'shell' | 'screen';

function describe(error: unknown): string {
  if (isRouteErrorResponse(error)) return `${error.status} ${error.statusText}`;
  if (error instanceof Error) return error.stack ?? error.message;
  return String(error);
}

const reload = () => window.location.reload();

/**
 * A route that fails to open. When its code fails to download, SugboNow has usually been updated since the tab was
 * opened, so the page reloads by itself once and opens on the new version. A second failure, or one while offline,
 * gets the screen. Any other error says so in plain language with one way out.
 */
export function RouteError({ place }: { place: Place }) {
  const error = useRouteError();
  const online = useOnline();
  const chunk = isChunkLoadError(error);
  const [autoReload] = useState(() => chunk && canAutoReload());
  const [offlineAtFirst] = useState(() => !navigator.onLine);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (autoReload) reloadForNewVersion();
  }, [autoReload]);

  // The page couldn't download while offline: open it as soon as the connection is back.
  useEffect(() => {
    if (chunk && offlineAtFirst && online) reload();
  }, [chunk, offlineAtFirst, online]);

  // Alone on the sky, the error is the page, so it takes focus like a page's h1. In the shell, the header's h1 has it.
  useEffect(() => {
    if (place === 'screen' && !autoReload) heading.current?.focus({ preventScroll: true });
  }, [place, autoReload]);

  if (autoReload) return place === 'shell' ? <PageSkeleton /> : null;

  const copy =
    chunk && !online
      ? { title: 'Waiting for a connection', text: 'This page hasn’t downloaded yet. It opens by itself once you’re back online.', action: 'Try again' }
      : chunk
        ? { title: 'Couldn’t open this page', text: 'Check your connection and try again.', action: 'Try again' }
        : { title: 'Something went wrong', text: 'This page ran into a problem. Reloading usually fixes it.', action: 'Reload' };

  const Title = place === 'screen' ? 'h1' : 'h2';
  const card = (
    <section className={place === 'screen' ? 'card glass welcome-card route-error' : 'card glass route-error'} aria-labelledby="route-error-h">
      {place === 'screen' && (
        <div className="welcome-top">
          <Logo />
        </div>
      )}
      <div className="step-head" role={place === 'shell' ? 'alert' : undefined}>
        <Title id="route-error-h" ref={heading} tabIndex={-1} className="route-error-title">
          {copy.title}
        </Title>
        <p className="muted">{copy.text}</p>
      </div>
      <Button onClick={reload}>{copy.action}</Button>
      {import.meta.env.DEV && (
        <details className="route-error-details">
          <summary>Technical details</summary>
          <pre>{describe(error)}</pre>
        </details>
      )}
    </section>
  );

  if (place === 'shell') return <div className="page">{card}</div>;
  return (
    <main id="main" tabIndex={-1} className="page-host">
      <div className="page welcome-page">{card}</div>
    </main>
  );
}
