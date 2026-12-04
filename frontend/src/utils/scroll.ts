/**
 * Scrolls a sideways row just enough to show one of its items, centred, and only when the item is out of view.
 * Smooth unless still mode is on (handoff <scrolling>: smooth only for in-page jumps, never in still mode).
 */
export function revealSideways(scroller: HTMLElement | null, item: Element | null, still: boolean) {
  if (!scroller || !item || scroller.scrollWidth <= scroller.clientWidth) return;
  const s = scroller.getBoundingClientRect();
  const r = item.getBoundingClientRect();
  if (r.left >= s.left && r.right <= s.right) return;
  const left = scroller.scrollLeft + (r.left - s.left) - (scroller.clientWidth - r.width) / 2;
  scroller.scrollTo({ left, behavior: still ? 'auto' : 'smooth' });
}

/**
 * The same for a list that scrolls up and down: shows the item, centred, only when it's out of view. topInset is the
 * height of anything pinned at the list's top, which hides the rows under it.
 */
export function revealVertically(scroller: HTMLElement | null, item: Element | null, still: boolean, topInset = 0) {
  if (!scroller || !item || scroller.scrollHeight <= scroller.clientHeight) return;
  const s = scroller.getBoundingClientRect();
  const r = item.getBoundingClientRect();
  if (r.top >= s.top + topInset - 1 && r.bottom <= s.bottom + 1) return;
  const top = scroller.scrollTop + (r.top - s.top) - (scroller.clientHeight - r.height) / 2;
  scroller.scrollTo({ top, behavior: still ? 'auto' : 'smooth' });
}
