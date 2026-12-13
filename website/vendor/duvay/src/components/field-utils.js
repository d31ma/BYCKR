/* DuVay shared field helpers: field modifier classes, safe token colours, CSS
 * lengths and icon markup. This file registers no element, so a component, or
 * the SDK runtime, can import these functions on their own.
 */

import WIcons from '../icons.js';

const FIELD_FLAGS = [
  'flat', 'reverse', 'center-affix', 'glow', 'single-line', 'active',
  'indent-details', 'hide-spin-buttons', 'persistent-clear',
];

const FIELD_VARIANTS = [
  'outlined', 'filled', 'underlined', 'plain', 'solo', 'solo-filled', 'solo-inverted',
];

// Modifier classes for the surface flags plus `variant`.
export function wFieldClasses(host) {
  const names = FIELD_FLAGS
    .filter((flag) => host.hasAttribute(flag))
    .map((flag) => 'w-field--' + flag);
  const variant = host.getAttribute('variant');
  if (variant && FIELD_VARIANTS.includes(variant)) names.push('w-field--variant-' + variant);
  return names;
}

// A token name resolves to its custom property (falling back to the literal),
// so `icon-color="primary"` and `icon-color="#c00"` both work. Characters that
// could break out of a style attribute are dropped.
export function wSafeColor(value) {
  const text = String(value == null ? '' : value).trim().replace(/[^\w#(),.%\s-]/g, '');
  if (!text) return '';
  return /^[a-z][\w-]*$/i.test(text) ? `var(--w-${text}, ${text})` : text;
}

// Resolve an icon attribute through the registry, honouring `icon-set`.
// A literal glyph works too — the default `text` set renders it as-is.
export function wIconHtml(host, attr, cls) {
  const name = host.getAttribute(attr);
  if (!name || name === 'false') return '';
  const set = host.getAttribute('icon-set');
  return WIcons.resolve(set ? `${set}:${name}` : name, { iconClass: 'w-icon ' + cls });
}

// `length` / `thickness` style values default to pixels, as they do in Vuetify.
export function wCssLength(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return '';
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(text)) return `${text}px`;
  return /^-?(?:\d+\.?\d*|\.\d+)(?:%|ch|cm|dvh|dvw|em|ex|in|lh|lvh|lvw|mm|pc|pt|px|rem|rlh|svh|svw|vh|vmax|vmin|vw)$/i.test(text)
    ? text
    : '';
}
