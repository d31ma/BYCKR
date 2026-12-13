import { wBoolAttr } from './utils.js';

/* Stacked-layout helpers, shared with <w-data-table-rows> and
   <w-data-table-headers> and matching <w-data-table>'s own breakpoint handling. */
const W_BREAKPOINTS = { xs: 0, sm: 600, md: 960, lg: 1280, xl: 1920, xxl: 2560 };

export function wMobileQuery(host) {
  const raw = host.getAttribute('mobile-breakpoint') || '';
  if (!raw) return '';
  const px = raw in W_BREAKPOINTS ? W_BREAKPOINTS[raw] : Number(raw);
  return Number.isFinite(px) && px > 0 ? `(max-width: ${px - 0.02}px)` : '';
}

/* Forced by `mobile`, or below `mobile-breakpoint`. */
export function wMobileMode(host) {
  if (wBoolAttr(host, 'mobile')) return true;
  const query = wMobileQuery(host);
  return !!query && typeof matchMedia === 'function' && matchMedia(query).matches;
}

/* Re-render when the viewport crosses the breakpoint. Bound once per host. */
export function wWatchMobile(host) {
  const query = wMobileQuery(host);
  if (!query || host._wMobileBound === query || typeof matchMedia !== 'function') return;
  host._wMobileBound = query;
  matchMedia(query).addEventListener('change', () => host._rerender());
}
