# What a custom component needs from DuVay

This is step S1 of the SDK plan. It lists what one app's 13 custom tags need from
DuVay, plus the two tags they pull in (`w-empty` and `w-skeleton`).

Words used:

- **Tag**: one element name, such as `<w-icon>`.
- **Part**: another custom tag that a component draws, extends or looks up.
- **Base helper**: a method that `WElement` already gives every component.
- **Runtime**: `sdk/runtime.js`. It is the DuVay code a custom component may
  import. `sdk/transition.js` is its one extra entry, for `WTransition`.

## The list

| Tag | Imports from DuVay (today) | Parts | Base helpers it calls | Styles |
|---|---|---|---|---|
| `w-alert` | `WIcons` (`icons.js`) | none | `_attr` `_bool` `_emit` `_esc` `_q` `_render` `_silentSet` `_applyCommonProps` | `components/alerts.css` |
| `w-avatar` | none | none | `_attr` `_bool` `_esc` | `components/avatars.css` |
| `w-badge` | `wTransitionClass` (`overlay.js`) | none | `_attr` `_bool` `_esc` | `components/badges.css` |
| `w-banner` | `WIcons`; `wMobileMode`, `wWatchMobile` (`data-table-row.js`) | none | `_attr` `_bool` `_esc` `_render` | `components/banners.css` |
| `w-bottom-nav-item` | `WIcons`; `wSetValue` (`utils.js`) | none | `_attr` `_bool` `_esc` `_q` | `components/bottom-navigation.css` |
| `w-bottom-navigation` | `wValueList`, `wNumberAttr` (`utils.js`) | `w-bottom-nav-item` (looked up) | `_attr` `_attrs` `_bool` `_emit` `_esc` `_q` `_silentSet` | `components/bottom-navigation.css` |
| `w-empty` | `WIcons` | none | `_attr` `_emit` `_esc` `_q` | `components/empty-states.css` |
| `w-empty-state` | none | `w-empty` (extends it) | none of its own | `components/empty-states.css` |
| `w-icon` | `WIcons` | none | `_attr` `_bool` `_esc` | `typography.css` |
| `w-menu` | `WFocusTarget` (`focus-target.js`) | none | `_attr` `_bool` `_cls` `_emit` `_esc` `_q` `_render` `_silentSet` | `components/menus.css` |
| `w-skeleton` | none | none | `_attr` `_bool` `_q` | `components/skeleton-loaders.css` |
| `w-skeleton-loader` | none | `w-skeleton` (extends it) | none of its own | `components/skeleton-loaders.css` |
| `w-snackbar` | `WIcons`; 9 functions from `overlay.js`: `wBindActivation`, `wBindCloseOnBack`, `wConnectedStyles`, `wOriginPercent`, `wOverlayFlag`, `wOverlayLength`, `wPushBackState`, `wTransitionClass`, `wUnbindCloseOnBack` | none | `_attr` `_bool` `_cls` `_emit` `_esc` `_q` `_silentSet` | `components/snackbars.css` |
| `w-tab` | `WIcons`; `wSetValue` (`utils.js`) | `w-tabs` (looked up) | `_ariaAttrs` `_attachRipple` `_attr` `_attrs` `_bool` `_cls` `_esc` `_q` | `components/tabs.css` |
| `w-tabs` | `wNumberAttr`, `wParseRecords`, `wValueList` (`utils.js`) | `w-tab` (draws it) | `_ariaAttrs` `_attr` `_attrs` `_cls` `_dataAttr` `_emit` `_esc` `_q` `_qAll` `_render` `_setData` | `components/tabs.css` |

All of them also use the global `WElement` (the base class). Their styles come
from `duvay.css`, which keeps the CSS of leaving components (plan question 4),
and their colours and sizes come from the `--w-*` tokens in the same file.

Browser features used (no DuVay code): `w-menu` listens on `window` and
`document` and uses `history.pushState`; `w-tabs` and `w-banner` use
`matchMedia`.

## What this means for step S2

Three DuVay files give functions to other components and also register their own
tags. A copy must not import them. Their shared functions move to helper files:

| Today the functions live in | They move to | Used by (leaving tags) |
|---|---|---|
| `overlay.js` (registers `w-overlay`) | `overlay-utils.js` | `badge`, `snackbar`, `snackbar-queue`, `speed-dial` |
| `data-table-row.js` (registers `w-data-table-row`) | `mobile-utils.js` | `banner` |
| `file-input.js` (registers `w-file-input`) | `field-utils.js` | `field`, `heatmap`, `pie` |

The old files import the functions back and re-export them, so old import lines
keep working. The component files keep their import lines, so a build that picks
single components registers the same tags as before. The one exception came
later: `progress.js` (a core component) now takes `wSafeColor` and `wCssLength`
from `field-utils.js`, so it no longer loads `w-file-input`.

## The whole set the runtime exports

Beyond that app's tags, this covers every one of the 164 leaving tags:

- `WElement` and `WIcons` (the icon registry).
- `WTransition`, from its own entry `sdk/transition.js`, so that only a
  component that uses it puts it in a bundle.
- `WFocusTarget` (focus), `WOfflineText` and `WLiveAnnouncer` (offline states).
- From `utils.js`: `wBoolAttr`, `wClamp`, `wNumberAttr`, `wNumberList`, `wNumberProperty`,
  `wParseRecords`, `wPrimitiveBoolAttr`, `wPrimitiveValue`, `wRecordValue`,
  `wRows`, `wSafeImageUrl`, `wSafeUrl`, `wSetValue`, `wValue`, `wValueList`.
- From `overlay-utils.js`: the 13 shared overlay functions.
- From `mobile-utils.js`: `wMobileMode`, `wWatchMobile`.
- From `field-utils.js`: `wFieldClasses`, `wIconHtml`, `wSafeColor`.
- From `calendar-utils.js`: the 13 `wCalendar…` functions.

`wSafeUrl` and `wSafeImageUrl` are exported on purpose: a custom component must
use them for links and images.

## Not covered

Two leaving tags extend a **core** class, so a copy cannot be made yet:
`w-data-iterator` (extends `WDataTable`) and `w-selection-control-group`
(extends `WSelectionControlBase`). `duvay-sdk copy` says so and stops. Neither is
one of that app's tags.
