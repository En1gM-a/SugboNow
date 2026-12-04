// Arrival (handoff <motion>): when a link lands on one thing (an alert on Traffic, the commute card, a Profile
// section), that thing glows: a mango ring pulses twice and fades, so the eye finds it. Still mode holds the ring
// without pulsing, then fades it. The ring is CSS ([data-arrive]::after in index.css), drawn inside the element so a
// scrolling list can't clip it.

import { getDisplay } from './display';

/** How long the attribute stays on: the CSS delay plus the ring's own length, with room to spare. */
const HOLD_MS = 2600;
const timers = new WeakMap<HTMLElement, number>();

/** Makes `el` glow once. Calling it again on the same element restarts the glow. */
export function arrive(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement)) return;
  window.clearTimeout(timers.get(el));
  delete el.dataset.arrive;
  // Read layout once so the browser sees the attribute come off before it goes back on, and the animation restarts.
  void el.offsetWidth;
  el.dataset.arrive = getDisplay().still ? 'still' : '';
  timers.set(
    el,
    window.setTimeout(() => delete el.dataset.arrive, HOLD_MS),
  );
}
