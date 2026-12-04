import type { UseQueryResult } from '@tanstack/react-query';
import * as m from 'motion/react-m';
import { useLayoutEffect, useRef, useState } from 'react';
import { Card, CardError } from '@/components/today/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { Tag } from '@/components/ui/Tag';
import type { BriefTodayResponse } from '@/types/api';
import { cx } from '@/utils/cx';
import { formatTime } from '@/utils/format';

/**
 * Today's brief (Today, item 5): as many whole lines as the card has room for (at least 3), with "Read the full brief"
 * (a Motion height expander) only when the text doesn't fit, the "AI summary" label, and a note that it's written
 * automatically.
 */
export function BriefCard({ i, brief }: { i: number; brief: UseQueryResult<BriefTodayResponse> }) {
  const [open, setOpen] = useState(false);
  // Closing keeps the expanded layout until the height animation ends, so the card shrinks smoothly.
  const [closing, setClosing] = useState(false);
  const [fit, setFit] = useState<{ height: number; lines: number } | null>(null);
  const [full, setFull] = useState(0);
  const [long, setLong] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const content = brief.data?.brief.content;
  const expanded = open || closing;

  // Closed, the text box fills the card's free height (the row is as tall as the card beside it): measure it in lines.
  // Open, follow the text's own height. Both are numbers, so Motion never has to resolve "auto" mid-layout-change.
  useLayoutEffect(() => {
    const box = wrap.current;
    const el = text.current;
    if (!box || !el) return;
    const measure = () => {
      setFull(el.scrollHeight);
      if (expanded) return;
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24.8;
      setFit({ height: box.clientHeight, lines: Math.max(3, Math.floor((box.clientHeight + 2) / lineHeight)) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(expanded ? el : box);
    return () => observer.disconnect();
  }, [expanded, content]);

  // The link shows only when the clamped text is cut off.
  useLayoutEffect(() => {
    const el = text.current;
    if (el && !expanded && fit) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [fit, content, expanded]);

  function toggle() {
    if (open) setClosing(true);
    setOpen(!open);
  }

  const head = (
    <div className="card-head">
      <h2 id="brief-h" className="card-title">
        Today&apos;s brief
      </h2>
      <Tag tone="quiet" className="e-pop">
        AI summary
      </Tag>
    </div>
  );

  if (brief.isPending) {
    return (
      <Card i={i} span="span-7" className="brief">
        <div className="brief-skel" aria-hidden="true">
          <Skeleton className="skel-line w-32" />
          <Skeleton className="skel-line w-full" />
          <Skeleton className="skel-line w-full" />
          <Skeleton className="skel-line w-3/4" />
        </div>
      </Card>
    );
  }
  if (brief.isError) {
    return (
      <Card i={i} span="span-7" className="brief" labelledBy="brief-h">
        {head}
        <CardError what="today's brief" onRetry={() => void brief.refetch()} />
      </Card>
    );
  }

  const { brief: b } = brief.data;
  return (
    <Card i={i} span="span-7" className="brief" labelledBy="brief-h">
      {head}
      <m.div
        ref={wrap}
        className={cx('brief-wrap', expanded && 'is-open')}
        initial={false}
        animate={{ height: open ? full : (fit?.height ?? 'auto') }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        onAnimationComplete={() => setClosing(false)}
      >
        <div ref={text} id="brief-text" className={cx('brief-text', !expanded && 'is-clamped')} style={!expanded && fit ? { WebkitLineClamp: fit.lines } : undefined}>
          {b.content}
        </div>
      </m.div>
      <div className="brief-foot">
        {(long || expanded) && (
          <button type="button" className="btn btn-quiet" aria-expanded={open} aria-controls="brief-text" onClick={toggle}>
            {open ? 'Show less' : 'Read the full brief'}
          </button>
        )}
        <span className="muted small">Written automatically at {formatTime(b.generatedAt)}</span>
      </div>
    </Card>
  );
}
