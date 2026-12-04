import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * The current visit's key when the user got here by following a link (or Back and Forward), or null when the page only
 * replaced its own URL, as filters, tabs and pickers do. Arrival glows use it, so they play once per link followed and
 * never when the user changes something on the page itself.
 */
export function useLinkVisit(): string | null {
  const { key } = useLocation();
  return useNavigationType() === 'REPLACE' ? null : key;
}
