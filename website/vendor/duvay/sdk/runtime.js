/* DuVay SDK public runtime.
 *
 * The only DuVay code a custom component may import. It registers no element.
 * `WElement` and `WIcons` are the ones already on the page when the DuVay
 * bundle loaded first, so a page never has two base classes or two icon sets.
 */

import '../src/components/base.js';

const { WElement } = globalThis;

export { WElement };
export { default as WIcons } from '../src/icons.js';
export { WFocusTarget } from '../src/components/focus-target.js';
export { WLiveAnnouncer } from '../src/components/live-announcer.js';
export { WOfflineText } from '../src/components/offline-text.js';
export {
  wBoolAttr,
  wClamp,
  wNumberAttr,
  wNumberList,
  wNumberProperty,
  wParseRecords,
  wPrimitiveBoolAttr,
  wPrimitiveValue,
  wRecordValue,
  wRows,
  wSafeImageUrl,
  wSafeUrl,
  wSetValue,
  wValue,
  wValueList,
} from '../src/components/utils.js';
export {
  wBindActivation,
  wBindCloseOnBack,
  wConnectedStyles,
  wOffsetPair,
  wOriginPercent,
  wOverlayFlag,
  wOverlayLength,
  wOverlayNumber,
  wPushBackState,
  wTargetBox,
  wTransitionClass,
  wTrapFocus,
  wUnbindCloseOnBack,
} from '../src/components/overlay-utils.js';
export { wMobileMode, wWatchMobile } from '../src/components/mobile-utils.js';
export { wFieldClasses, wIconHtml, wSafeColor } from '../src/components/field-utils.js';
export {
  wCalendarAddDays,
  wCalendarAddMonths,
  wCalendarColor,
  wCalendarDate,
  wCalendarDay,
  wCalendarDays,
  wCalendarEndOfWeek,
  wCalendarHasTime,
  wCalendarIso,
  wCalendarJson,
  wCalendarMinutes,
  wCalendarStartOfWeek,
  wCalendarWeekNumber,
} from '../src/components/calendar-utils.js';
