/* DuVay — Web Component Base
 *
 * Light-DOM base class for all w-* custom elements.
 * Components render their template into `this.innerHTML` on connect
 * and whenever an observed attribute changes. The existing duvay.css
 * stylesheet handles all visual presentation via class names.
 *
 * Subclasses override:
 *   static attrs        — array of attribute names to observe
 *   static props        — { attrName: propertyName } for camelCase reflection
 *   _template()         — must return an HTML string (use `<slot>` for children)
 *   _events()           — optional, bind event listeners after render
 *
 * A re-render keeps what the user is doing (DUVAY-8). A text attribute
 * (hint, error, label, ...), `disabled` or `readonly` is patched in place by
 * WRenderPatch, keeping the same inner nodes; after `disabled` / `readonly`
 * `_events()` runs again through WListenerLedger. Any other re-render
 * restores focus, caret, selection, typed values and the active option
 * through WRenderState. A component with an active option model exposes
 * `_activate(option)`.
 */

import { WListenerLedger } from './listener-ledger.js';
import { WRenderPatch } from './render-patch.js';
import { WRenderState } from './render-state.js';

class WElement extends HTMLElement {
  static attrs = [
    'color',
    'bg-color',
    'base-color',
    'active-color',
    'density',
    'elevation',
    'hover-elevation',
    'rounded',
    'border',
    'tile',
    'theme',
    'width',
    'height',
    'min-width',
    'max-width',
    'min-height',
    'max-height',
    'location',
    'position',
    'loading',
    'disabled',
    'readonly',
  ];

  static get observedAttributes() {
    // Collect from the class hierarchy
    const attrs = [];
    let proto = this;
    while (proto && proto.attrs) {
      if (Array.isArray(proto.attrs)) attrs.push(...proto.attrs);
      proto = Object.getPrototypeOf(proto);
    }
    return [...new Set(attrs)];
  }

  constructor() {
    super();
    this._rendered = false;
    this._renderScheduled = false;
  }

  /**
   * Re-apply properties that were assigned before this element was defined.
   *
   * A framework that renders before the custom-element definition loads — Tac,
   * React, Vue — writes `el.checked = true` onto the instance itself. That own
   * property then shadows this class's accessor forever, so the setter never
   * runs and the attribute is never reflected. Deleting it and re-assigning
   * routes the value back through the accessor. This is the standard
   * "lazy properties" upgrade from the custom-elements guidance.
   */
  _upgradeProperties() {
    for (const attribute of this.constructor.observedAttributes || []) {
      const property = this.constructor.props?.[attribute]
        || attribute.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      for (const name of new Set([attribute, property])) {
        if (!Object.prototype.hasOwnProperty.call(this, name)) continue;
        const value = this[name];
        delete this[name];
        this[name] = value;
      }
    }
  }

  connectedCallback() {
    this._upgradeProperties();
    if (this._rendered || this._renderScheduled) return;

    this._renderScheduled = true;
    const schedule = typeof queueMicrotask === 'function'
      ? queueMicrotask
      : (fn) => Promise.resolve().then(fn);

    schedule(() => {
      this._renderScheduled = false;
      if (!this.isConnected || this._rendered) return;

      this._render();
      this._rendered = true;
      this._bindEvents(false);
      this._applyCommonProps();
      this._bindShorthandEvents();
    });
  }

  // Wire inline event handlers (same `this`/`event` scope as native on*),
  // bound once on the host so they survive re-renders (events bubble up from
  // inner controls). Two equivalent forms are supported:
  //   @event="…"   — always wired here (e.g. @input, @save, @update:selected)
  //   onevent="…"  — wired here ONLY when `event` is one of the framework's own
  //                  event names (inlineEvents below) that the browser does not
  //                  handle natively. Standard events (onclick, oninput, onload,
  //                  … all GlobalEventHandlers) are already wired by the browser
  //                  and fire on dispatched CustomEvents, so we skip them to
  //                  avoid double execution.
  // Every other attribute that starts with "on" is plain data and is never run
  // as code: `online-text`, `on-call`, `onfoo-bar`, `once`. A handler that
  // cannot be compiled (a Content Security Policy without 'unsafe-eval', or a
  // syntax error) is skipped with a console warning and never breaks render.
  static inlineEvents = new Set([
    'blur', 'cancel', 'change', 'clear', 'click', 'close', 'error', 'first',
    'focus', 'input', 'invalid', 'last', 'load', 'moved', 'next', 'prev',
    'rejected', 'remove', 'save', 'scroll', 'submit', 'timeupdate', 'toggle',
    'update',
  ]);

  _bindShorthandEvents() {
    // Yield `@event` to a host template framework that owns that syntax and
    // leaves the attribute on the live DOM (e.g. Tac). It binds the handler
    // itself, so claiming it here would double-handle and try to eval the
    // framework's generated value. Frameworks that strip `@` before render
    // (Vue, Alpine) never reach here, so no detection is needed for them.
    // `on<event>` is never claimed by these frameworks, so it stays universal.
    const frameworkOwnsAt = typeof window !== 'undefined' && !!window.Tac;
    Array.from(this.attributes).forEach((attr) => {
      const type = this._inlineEventType(attr.name, frameworkOwnsAt);
      if (!type) return;
      const handler = this._compileInlineHandler(attr);
      if (!handler) return;
      this.addEventListener(type, (event) => handler.call(this, event));
    });
  }

  _inlineEventType(name, frameworkOwnsAt) {
    if (name[0] === '@') return frameworkOwnsAt ? null : name.slice(1);
    if (!name.startsWith('on') || name in this) return null;
    const type = name.slice(2);
    return WElement.inlineEvents.has(type) ? type : null;
  }

  _compileInlineHandler(attr) {
    try {
      return new Function('event', attr.value);
    } catch (error) {
      console.warn(`DuVay: <${this.localName}> ${attr.name} handler was not run: ${error.message}`);
      return null;
    }
  }

  attributeChangedCallback(name, oldVal, newVal) {
    if (!this._rendered) return;
    if (oldVal === newVal) return;

    // _silentSet bypasses re-render — used when the component is mirroring
    // its own DOM state (e.g. a checkbox echoing input.checked into the
    // `checked` attribute). Re-rendering there would blow away the input
    // mid-interaction.
    if (this._skipRender) return;

    // Reflect attribute to camelCase property if in props
    const props = this.constructor.props || {};
    const prop = props[name];
    if (prop && this[prop] !== newVal) {
      this[prop] = newVal;
    }

    this._rerenderFor(name);
  }

  // Re-render after an attribute or data property changed, unless the change
  // could be patched in place (text around the control, disabled, readonly).
  _rerenderFor(name) {
    if (!this._patchInPlace(name)) {
      this._renderKeepingValues();
      this._bindEvents(false);
    }
    this._applyCommonProps();
  }

  // `_events()` after a render. After an in-place patch of a state attribute
  // (disabled, readonly) it runs again on the same nodes, and WListenerLedger
  // skips the listeners those nodes already have.
  _bindEvents(skipRepeats) {
    if (typeof this._events !== 'function') return;
    WListenerLedger.run(this, skipRepeats, () => this._events());
  }

  _patchInPlace(name) {
    if (!WRenderPatch.applies(name) || this._wTemplate === undefined) return false;
    const html = this._template();
    const appended = Array.from(this.childNodes).filter((node) => this._wDrawn && !this._wDrawn.includes(node));
    const state = new WRenderState(this, true);
    try {
      if (!WRenderPatch.apply(this, this._wTemplate, html)) return false;
      this._wTemplate = html;
      this._wDrawn = Array.from(this.childNodes).filter((node) => !appended.includes(node));
      if (WRenderPatch.changesState(name)) this._bindEvents(true);
      state.restore();
    } finally {
      state.release();
    }
    return true;
  }

  // Typed values come back only after a re-render caused from outside (an
  // attribute or data property). A component's own `_render()` call may be
  // meant to reset a control to its committed value.
  _renderKeepingValues() {
    this._wKeepValues = true;
    try {
      this._render();
    } finally {
      this._wKeepValues = false;
    }
  }

  _render() {
    if (typeof this._template !== 'function') return;
    const state = new WRenderState(this, !!this._wKeepValues);
    try {
      this._replaceContent();
      state.restore();
    } finally {
      state.release();
    }
  }

  _replaceContent() {
    const { defaultChildren, namedChildren } = this._authoredNodes();

    this._wTemplate = this._template();
    this.innerHTML = this._wTemplate;
    this._wDrawn = Array.from(this.childNodes);

    // Distribute saved children into <slot> elements, and keep aside any that
    // this drawing has no slot for, so a later drawing can show them again.
    const slots = Array.from(this.querySelectorAll('slot'));
    slots.forEach((slot) => { slot._wOwner = this; });
    const placed = new Set();
    slots.forEach(function (slot) {
      var name = slot.getAttribute('name') || '';
      var source = name ? (namedChildren[name] || []) : defaultChildren;
      placed.add(name);
      source.forEach(function (node) {
        slot.appendChild(node);
      });
    });
    this._wSlots = slots;
    this._wAside = {
      defaultChildren: placed.has('') ? [] : defaultChildren,
      namedChildren: Object.fromEntries(Object.entries(namedChildren).filter(([name]) => !placed.has(name))),
    };
  }

  // The author's own children, never the element's drawn output. Before the
  // first drawing, and after the app replaced the drawing, they are read from
  // the element itself; otherwise from the slots this element drew, from what
  // it kept aside, and (when it drew no slot) from what the app appended.
  _authoredNodes() {
    return this._drawingIsIntact() ? this._keptNodes() : this._freshNodes();
  }

  _drawingIsIntact() {
    if (!this._wSlots || !this._wSlots.every((slot) => this.contains(slot))) return false;
    return !this._wDrawn.length || this._wDrawn.some((node) => node.parentNode === this);
  }

  _keptNodes() {
    // Kept-aside content the app has since put into the page is the app's now.
    const stillAside = (list) => list.filter((node) => !node.isConnected);
    const aside = this._wAside;
    const nodes = { defaultChildren: stillAside(aside.defaultChildren), namedChildren: {} };
    Object.entries(aside.namedChildren).forEach(([name, list]) => { nodes.namedChildren[name] = stillAside(list); });
    this._wSlots.forEach((slot) => this._collectNamed(nodes, slot.getAttribute('name'), Array.from(slot.childNodes)));
    if (!this._wSlots.length) {
      this._collectByAttribute(nodes, Array.from(this.childNodes).filter((node) => !this._wDrawn.includes(node)));
    }
    return nodes;
  }

  // A copy of an already rendered element (cloneNode, saved outerHTML) has the
  // same shape as a drawn one, so its slots are read and the old wrapper is
  // dropped.
  _freshNodes() {
    const nodes = { defaultChildren: [], namedChildren: {} };
    const slots = Array.from(this.querySelectorAll('slot')).filter((slot) => this._isOwnSlot(slot));
    if (slots.length) slots.forEach((slot) => this._collectNamed(nodes, slot.getAttribute('name'), Array.from(slot.childNodes)));
    else this._collectByAttribute(nodes, Array.from(this.childNodes));
    return nodes;
  }

  // A slot another element drew (a nested <w-row> inside a table row) is not
  // this element's content, even though it sits inside it.
  _isOwnSlot(slot) {
    if (slot._wOwner && slot._wOwner !== this) return false;
    for (let parent = slot.parentElement; parent && parent !== this; parent = parent.parentElement) {
      if (parent.tagName.toLowerCase().indexOf('w-') === 0) return false;
    }
    return true;
  }

  _collectNamed(nodes, name, list) {
    if (name) (nodes.namedChildren[name] || (nodes.namedChildren[name] = [])).push(...list);
    else nodes.defaultChildren.push(...list);
  }

  _collectByAttribute(nodes, list) {
    list.forEach((node) => {
      const element = node.nodeType === Node.ELEMENT_NODE;
      this._collectNamed(nodes, element ? node.getAttribute('slot') : null, [node]);
    });
  }

  // True when the author gave default content (text or an unnamed element).
  _hasAuthoredContent() {
    return this._authoredNodes().defaultChildren.some((node) => {
      if (node.nodeType === Node.ELEMENT_NODE) return !node.hasAttribute('slot');
      return node.nodeType === Node.TEXT_NODE && node.textContent.trim().length > 0;
    });
  }

  /* Helpers */

  // Read attribute with a fallback
  _attr(name, fallback) {
    const v = this.getAttribute(name);
    if (v != null) return v;

    if (name === 'color') {
      const base = this.getAttribute('base-color');
      if (base != null) return base;
    }

    return fallback;
  }

  // Read boolean attribute
  _bool(name) {
    if (this.hasAttribute(name)) return true;
    return false;
  }

  /* Data properties. List or object data can be given as an attribute (a
   * string: `values="1,2,3"` or JSON) or as a property (`el.values = [1, 2, 3]`),
   * which is what Tac's `:values` binding and other frameworks do.
   *
   * Rule: the property wins. Once a property is set, the attribute of the same
   * name is ignored until the property is set to null or undefined, which
   * clears it and makes the attribute count again. Each assignment re-renders,
   * so a page updates by giving a NEW array; changes made inside an array that
   * was already given are not observed.
   */
  _hasDataProperty(name) {
    return !!this._dataValues?.has(name);
  }

  _hasData(name) {
    return this._hasDataProperty(name) || this.hasAttribute(name);
  }

  _dataAttr(name, fallback) {
    if (this._dataValues?.has(name)) return this._dataValues.get(name);
    return this._attr(name, fallback);
  }

  _setData(name, value) {
    if (!this._dataValues) this._dataValues = new Map();
    if (value == null) this._dataValues.delete(name);
    else this._dataValues.set(name, value);
    if (!this._rendered) return;
    this._rerenderFor(name);
  }

  // Emit a standards-named DOM event with optional component metadata.
  // `bubbles: true, composed: true` is the cross-framework contract — Vue
  // (@evt), Angular ((evt)), Svelte (on:evt), Solid/Lit/React 19 (onEvt) and
  // vanilla addEventListener all bind to it. For Vue-style colon names
  // (update:selected) we ALSO dispatch a colon-free alias (update-selected) so
  // Angular / Svelte — which can't bind a name with a colon — work too. Plain
  // HTML binds either name with `@update:selected` / `@update-selected`; an
  // `on…` attribute with a colon or hyphen is never treated as a handler.
  _emit(name, detail) {
    const fire = (n) => this.dispatchEvent(new CustomEvent(n, { detail, bubbles: true, composed: true }));
    fire(name);
    if (name.includes(':')) fire(name.replace(/:/g, '-'));
  }

  // Mirror DOM state into an observed attribute WITHOUT triggering a re-render.
  // Pass `true`/`false` for boolean attributes; any other value sets the attr
  // to its string form, and `null`/`undefined` removes it.
  _silentSet(name, value) {
    this._skipRender = true;
    try {
      if (value === null || value === undefined || value === false) {
        this.removeAttribute(name);
      } else {
        this.setAttribute(name, value === true ? '' : String(value));
      }
    } finally {
      this._skipRender = false;
    }
  }

  // Query within this element's light DOM
  _q(selector) {
    return this.querySelector(selector);
  }

  _qAll(selector) {
    return this.querySelectorAll(selector);
  }

  // Attach the press-ripple visual to an inner element (opt-in via a component's
  // `ripple` attribute). Self-contained: reuses ripple.css shipped in duvay.css,
  // so it does NOT depend on the duvay-directives.js add-on. Idempotent per node.
  _attachRipple(el) {
    if (!el || el._wRippleBound) return;
    el._wRippleBound = true;
    el.classList.add('w-ripple-host');
    const show = (e) => {
      const rect = el.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height);
      let x, y;
      if (e.type === 'keydown' || e.clientX == null) { x = rect.width / 2; y = rect.height / 2; }
      else { x = e.clientX - rect.left; y = e.clientY - rect.top; }
      const ink = document.createElement('span');
      ink.className = 'w-ripple-ink';
      ink.style.width = ink.style.height = size + 'px';
      ink.style.left = (x - size / 2) + 'px';
      ink.style.top = (y - size / 2) + 'px';
      el.appendChild(ink);
      ink.addEventListener('animationend', () => ink.remove());
    };
    el.addEventListener('pointerdown', show);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') show(e);
    });
  }

  _esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Class and attribute strings as data rather than ternary chains. Falsy
  // entries drop out, so `_cls({ 'w-btn--block': this.block })` replaces
  // `this.block ? ' w-btn--block' : ''`. Computed keys cover value-suffixed
  // modifiers: `_cls({ ['w-btn--' + this.size]: this.size })`.
  _cls(map) {
    return Object.keys(map)
      .filter((name) => map[name] && name)
      .flatMap((name) => String(name).split(/\s+/))
      .filter((name) => /^[a-z0-9_-]+$/i.test(name))
      .map((name) => ' ' + name)
      .join('');
  }

  // ` name="value"` per truthy entry; `true` renders a bare boolean attribute.
  // Values are escaped, so callers pass raw strings.
  _attrs(map) {
    return Object.keys(map).filter((name) => map[name]).map((name) => (
      map[name] === true ? ' ' + name : ` ${name}="${this._esc(map[name])}"`
    )).join('');
  }

  // Render the standard HTML5 validation attributes that are present on the
  // host as an attribute string for the contained native control, so the field
  // participates in <w-form> / native constraint validation. List the names a
  // given control supports; defaults cover text-like inputs.
  _validationAttrs(names = ['required', 'pattern', 'minlength', 'maxlength', 'min', 'max', 'step']) {
    return names.map((name) => {
      if (!this.hasAttribute(name)) return '';
      const value = this.getAttribute(name);
      return value === '' ? ` ${name}` : ` ${name}="${this._esc(value)}"`;
    }).join('');
  }

  // Collect host-authored `aria-*` attributes for the inner element that
  // actually carries the role, so assistive technology sees the name and state
  // the author wrote on the host. Each component passes the names its control
  // legitimately supports: blanket forwarding would put button-only state such
  // as aria-pressed on a link, which is invalid ARIA.
  _ariaAttrs(names) {
    const map = {};
    names.forEach((name) => {
      const value = this.getAttribute(name);
      if (value) map[name] = value;
    });
    return map;
  }

  _applyCommonProps() {
    const classes = this._commonClasses();
    (this._wCommonClasses || []).forEach((name) => this.classList.remove(name));
    classes.forEach((name) => this.classList.add(name));
    this._wCommonClasses = classes;

    this._applySizeProps();
    this._applyTheme();

    const disabled = this.hasAttribute('disabled');
    if (disabled) this.setAttribute('aria-disabled', 'true');
    else this.removeAttribute('aria-disabled');
    if ('inert' in this) this.inert = disabled;
  }

  _commonClasses() {
    const classes = [];
    WElement.classAttrs.forEach(([attr, prefix]) => {
      const value = this.getAttribute(attr);
      if (value) classes.push(this._commonClass(prefix, value));
    });

    if (this.hasAttribute('rounded')) {
      const value = this.getAttribute('rounded');
      classes.push(value && value !== 'true' ? 'rounded-' + value : 'rounded');
    }
    WElement.flagClasses.forEach(([attr, name]) => {
      if (this.hasAttribute(attr)) classes.push(name);
    });
    return classes;
  }

  _applySizeProps() {
    WElement.sizeProps.forEach((name) => {
      const value = this.getAttribute(name);
      const prop = '--w-prop-' + name;
      if (value) this.style.setProperty(prop, value);
      else this.style.removeProperty(prop);
      this.classList.toggle('w-has-' + name, this.hasAttribute(name));
    });
  }

  // `theme` scopes a subtree to a palette; themes.css keys off `w-theme`, so
  // the host mirrors one onto the other. A w-theme the author wrote by hand
  // always wins, and is detected once, before the first mirror happens.
  _applyTheme() {
    const theme = this.getAttribute('theme');
    if (this._wThemeAuthored === undefined) {
      this._wThemeAuthored = this.hasAttribute('w-theme') && this.getAttribute('w-theme') !== theme;
    }
    if (this._wThemeAuthored) return;
    if (theme) this.setAttribute('w-theme', theme);
    else this.removeAttribute('w-theme');
  }

  // Sizing attributes every component accepts; each maps to a --w-prop-<name>
  // custom property plus a `w-has-<name>` class that consumes it.
  static sizeProps = ['width', 'height', 'min-width', 'max-width', 'min-height', 'max-height'];

  // Value attributes that become `<prefix><value>` classes.
  static classAttrs = [
    ['color', 'text-'],
    ['bg-color', 'bg-'],
    ['base-color', 'w-base-color-'],
    ['active-color', 'w-active-color-'],
    ['density', 'w-density-'],
    ['elevation', 'elevation-'],
    ['hover-elevation', 'w-hover-elevation-'],
    ['location', 'w-location-'],
    ['position', 'w-position-'],
  ];

  // Bare attributes that become a fixed class.
  static flagClasses = [
    ['border', 'w-border'],
    ['tile', 'rounded-0'],
    ['loading', 'w-common-loading'],
    ['readonly', 'w-common-readonly'],
    ['disabled', 'w-common-disabled'],
  ];

  _commonClass(prefix, value) {
    return prefix + String(value)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }
}

// Make available globally for component modules. The first copy of this file on
// a page wins, so the core bundle and the SDK runtime share one base class.
if (typeof window !== 'undefined') {
  window.WElement ??= WElement;
}
