/* <w-overlay> — overlay primitive
 *
 * Attributes:
 *   open, label, disabled            - visibility and the built-in activator
 *   scrim, opacity, z-index          - backdrop
 *   persistent, no-click-animation   - outside/Escape bounce instead of close
 *   contained, absolute, location    - placement inside the viewport
 *   content-class, width, height     - the content surface
 *   transition                       - named enter animation, or false/none
 *   target, origin, offset,
 *   viewport-margin, stick-to-target - connected placement against an element
 *   open-on-click / -hover / -focus  - activator triggers (click defaults on)
 *   open-delay, close-delay          - hover/focus delays in ms
 *   close-on-content-click           - a click inside the content closes it
 *   close-on-back                    - the browser back button dismisses it
 *   retain-focus, capture-focus      - Tab focus trap (both default on)
 *   return-focus                     - id of the element that gets focus on
 *                                      close (default: the control that held
 *                                      focus on open)
 *
 * Events: toggle, close
 *
 * Focus follows `open` however it changes (the activator, show(), close(), the
 * `open` attribute, or the element being inserted open). Opening moves focus
 * to an `autofocus` control in the content, else its first control, else the
 * content itself. Closing, or removing the open element, gives focus back to
 * the control that held it (the re-rendered activator when that was the
 * built-in one), unless the app has already moved focus somewhere else.
 *
 * <w-bottom-sheet> extends this class outright. The shared overlay helpers
 * live in overlay-utils.js, which <w-snackbar> and <w-snackbar-queue> also use,
 * so a prop means the same thing on every surface.
 */

import { WFocusTarget } from './focus-target.js';
import {
  wAutofocusTarget,
  wBindActivation,
  wBindCloseOnBack,
  wConnectedStyles,
  wFocusable,
  wOriginPercent,
  wOverlayFlag,
  wPushBackState,
  wTargetBox,
  wTransitionClass,
  wTrapFocus,
  wUnbindCloseOnBack,
} from './overlay-utils.js';

export * from './overlay-utils.js';

export class WOverlay extends WElement {
  static attrs = [
    'open',
    'label',
    'scrim',
    'persistent',
    'opacity',
    'z-index',
    'contained',
    'absolute',
    'disabled',
    'content-class',
    'location',
    'width',
    'height',
    'min-width',
    'max-width',
    'no-click-animation',
    'transition',
    'close-on-back',
    'target',
    'origin',
    'offset',
    'stick-to-target',
    'viewport-margin',
    'open-on-click',
    'open-on-hover',
    'open-on-focus',
    'close-on-content-click',
    'open-delay',
    'close-delay',
    'retain-focus',
    'capture-focus',
    'return-focus',
  ];

  constructor() {
    super();
    this.__wUid = 'w-overlay-' + Math.random().toString(36).slice(2, 9);
  }

  get open() { return this._bool('open'); }
  get label() { return this._attr('label', 'Open overlay'); }
  get persistent() { return this._bool('persistent'); }
  get disabled() { return this._bool('disabled'); }
  set disabled(value) { this.toggleAttribute('disabled', !!value); }
  get contained() { return this._bool('contained'); }
  get absolute() { return this._bool('absolute'); }
  get location() { return this._attr('location', 'center'); }
  get contentClass() { return this._attr('content-class', ''); }
  get noClickAnimation() { return this._bool('no-click-animation'); }
  get connected() { return !!wTargetBox(this); }
  // Vuetify spells the Tab trap two ways; both default on, either can opt out.
  get retainFocus() {
    return wOverlayFlag(this, 'retain-focus', true) && wOverlayFlag(this, 'capture-focus', true);
  }
  get hasScrim() {
    const scrim = this.getAttribute('scrim');
    return scrim == null || !['false', '0', 'off', 'none'].includes(String(scrim).toLowerCase());
  }

  /* Selector hooks — subclasses keep the shared behaviour with their own
     class names (see <w-bottom-sheet>). */
  _rootSel() { return '.w-overlay'; }
  _contentSel() { return '.w-overlay-content'; }
  _activatorSel() { return '.w-overlay-activator'; }

  _activatorMarkup() {
    const shared = `aria-haspopup="dialog" aria-expanded="${this.open ? 'true' : 'false'}" aria-controls="${this.__wUid}-content"`;
    if (this.querySelector('[slot="activator"]')) {
      return `<span class="w-overlay-activator" role="button" tabindex="${this.disabled ? '-1' : '0'}" ${shared}><slot name="activator"></slot></span>`;
    }
    return `<button class="w-btn w-btn-outlined w-overlay-activator" type="button" ${shared}${this.disabled ? ' disabled' : ''}>${this._esc(this.label)}</button>`;
  }

  _template() {
    const contentClass = ['w-overlay-content', this.contentClass].filter(Boolean).join(' ');

    return `${this._activatorMarkup()}
      <div class="${this._overlayClass()}"${this._overlayStyle()} ${this.open ? '' : 'hidden'} role="presentation">
        ${this.hasScrim ? '<div class="w-overlay-scrim" aria-hidden="true"></div>' : ''}
        <div id="${this.__wUid}-content" class="${this._esc(contentClass)}" role="dialog" aria-modal="${this.contained ? 'false' : 'true'}" tabindex="-1"${this._contentStyle()}>
          <slot></slot>
        </div>
      </div>`;
  }

  _events() {
    const activator = this._q(this._activatorSel());
    if (activator && !this.disabled) wBindActivation(this, activator);

    const overlay = this._q(this._rootSel());
    if (overlay) overlay.addEventListener('click', (event) => this._onRootClick(event, overlay));

    const content = this._q(this._contentSel());
    if (content) this._bindContent(content);

    if (!this.__wOverlayKeydown) {
      this.__wOverlayKeydown = (event) => this._onEscape(event);
      document.addEventListener('keydown', this.__wOverlayKeydown);
    }
    wBindCloseOnBack(this);
    this._syncFocus();
  }

  // Runs after every render, so it sees each change of `open` once.
  _syncFocus() {
    if (this.open === !!this.__wFocusOpen) return;
    this.__wFocusOpen = this.open;
    if (this.open) this._enterFocus();
    else this._leaveFocus();
  }

  _enterFocus() {
    if (!this.__wReturnFocus) this._rememberFocus();
    this._focusContent();
  }

  _bindContent(content) {
    content.addEventListener('keydown', (event) => {
      if (this.retainFocus) wTrapFocus(event, content);
    });
    if (wOverlayFlag(this, 'close-on-content-click', false)) {
      content.addEventListener('click', () => this.close('content'));
    }
  }

  _onRootClick(event, overlay) {
    const target = event.target;
    const outside = target === overlay || (target instanceof Element && target.classList.contains('w-overlay-scrim'));
    if (!outside || this.disabled) return;
    if (this.persistent) this._animateClick();
    else this.close('outside');
  }

  _onEscape(event) {
    if (event.key !== 'Escape' || !this.open || this.disabled) return;
    if (this.persistent) this._animateClick();
    else this.close('escape');
  }

  disconnectedCallback() {
    if (this.open) this._leaveFocus();
    this.__wFocusOpen = false;
    if (this.__wOverlayKeydown) document.removeEventListener('keydown', this.__wOverlayKeydown);
    wUnbindCloseOnBack(this);
    clearTimeout(this.__wActivationTimer);
  }

  show() { this._setOpen(true, 'show'); }
  close(reason = 'programmatic') { this._setOpen(false, reason); }

  // Re-rendering moves focus around (the activator is replaced, the content is
  // focused), so activation triggers are muted for the length of the switch —
  // otherwise open-on-focus would immediately undo itself.
  _setOpen(open, reason) {
    if (open && this.disabled) return;
    if (open === this.open) return;
    this.__wSuppressActivation = true;
    try {
      this._applyOpen(open);
    } finally {
      this.__wSuppressActivation = false;
    }
    this._dispatch('toggle', { open, reason });
    if (!open) this._dispatch('close', { open, reason });
  }

  _applyOpen(open) {
    if (open) this._beforeOpen();
    else this.__wBackPushed = false;
    this._silentSet('open', open || null);
    this._render();
    this._events();
  }

  _beforeOpen() {
    this._rememberFocus();
    wPushBackState(this);
  }

  // Taken before the open render, which replaces the built-in activator.
  _rememberFocus() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) this.__wReturnFocus = active;
  }

  _overlayClass() {
    return [
      'w-overlay',
      this.open ? 'open' : '',
      this.hasScrim ? 'w-overlay--scrim' : '',
      this.persistent ? 'w-overlay--persistent' : '',
      this.contained ? 'w-overlay--contained' : '',
      this.absolute ? 'w-overlay--absolute' : '',
      this.connected ? 'w-overlay--connected' : '',
      wTransitionClass(this.getAttribute('transition'), 'w-overlay'),
      'w-overlay--location-' + this._classToken(this.location),
    ].filter(Boolean).join(' ');
  }

  _overlayStyle() {
    const styles = [];
    const scrim = this.getAttribute('scrim');
    const opacity = this.getAttribute('opacity');
    const zIndex = this.getAttribute('z-index');
    if (scrim && !['true', 'false', '0', 'off', 'none'].includes(String(scrim).toLowerCase())) {
      styles.push('--w-overlay-scrim: ' + this._scrimValue(scrim));
    }
    if (opacity) styles.push('--w-overlay-opacity: ' + this._cssPercent(opacity));
    if (zIndex) styles.push('z-index: ' + this._esc(zIndex));
    return styles.length ? ` style="${styles.join('; ')}"` : '';
  }

  _contentStyle() {
    const styles = [];
    ['width', 'height', 'min-width', 'max-width'].forEach((name) => {
      const value = this.getAttribute(name);
      if (value) styles.push(`${name}: ${this._esc(value)}`);
    });
    styles.push(...this._placement());
    return styles.length ? ` style="${styles.join('; ')}"` : '';
  }

  // Connected placement wins; otherwise `origin` still sets transform-origin
  // so the enter animation grows from the right corner.
  _placement() {
    const connected = wConnectedStyles(this);
    if (connected.length) return connected;
    const origin = this.getAttribute('origin');
    return origin ? [`transform-origin: ${wOriginPercent(origin)}`] : [];
  }

  _focusContent() {
    const content = this._q(this._contentSel());
    if (!content) return;
    (wAutofocusTarget(content) || wFocusable(content)[0] || content).focus?.({ preventScroll: true });
  }

  _leaveFocus() {
    const target = this._returnTarget();
    this.__wReturnFocus = null;
    if (this._focusWasLost()) WFocusTarget.focus(target, { preventScroll: true });
  }

  // Lost means on <body>, or still inside this element's old render; focus
  // the app moved somewhere else is left there.
  _focusWasLost() {
    const active = document.activeElement;
    return !(active instanceof HTMLElement) || active === document.body || this.contains(active);
  }

  _returnTarget() {
    const remembered = this.__wReturnFocus;
    const candidates = [this._namedReturnTarget(), remembered, this._renderedActivator(remembered)];
    return candidates.find((element) => element instanceof HTMLElement && element.isConnected) || null;
  }

  _namedReturnTarget() {
    const id = this.getAttribute('return-focus');
    return id ? document.getElementById(id) : null;
  }

  // The built-in activator is re-rendered on every open and close, so the node
  // that had focus is gone; its replacement takes focus instead.
  _renderedActivator(remembered) {
    if (!remembered?.matches?.(this._activatorSel())) return null;
    return this._q(this._activatorSel());
  }

  _animateClick() {
    if (this.noClickAnimation) return;
    const content = this._q(this._contentSel());
    if (!content) return;
    content.classList.remove('w-overlay-content--bounce');
    content.getBoundingClientRect();
    content.classList.add('w-overlay-content--bounce');
    setTimeout(() => content.classList.remove('w-overlay-content--bounce'), 180);
  }

  _dispatch(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  _cssPercent(value) {
    const raw = String(value || '').trim();
    if (/^\d+(\.\d+)?%$/.test(raw)) return raw;
    const number = Number(raw);
    if (Number.isFinite(number)) return (number <= 1 ? number * 100 : number) + '%';
    return '48%';
  }

  _scrimValue(value) {
    const raw = String(value || '').trim();
    if (/^[a-z][a-z0-9-]*$/i.test(raw)) return 'var(--w-' + this._esc(raw.toLowerCase()) + ', ' + this._esc(raw) + ')';
    return this._esc(raw);
  }

  _classToken(value) {
    return String(value).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'center';
  }
}

if (!customElements.get('w-overlay')) customElements.define('w-overlay', WOverlay);
