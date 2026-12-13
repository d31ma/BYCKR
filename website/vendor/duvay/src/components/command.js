/* <w-command> — command palette
 *
 * Attributes:
 *   placeholder  - search input placeholder
 *   label        - accessible label for the palette
 *   empty        - "no results" message (no-data-text)
 *   items        - JSON array of command items / group rows (see below)
 *   hotkey       - global shortcut to open the overlay, e.g. "mod+k",
 *                  "ctrl+k", "ctrl+shift+p" ("mod" = meta on macOS, ctrl elsewhere)
 *   open         - boolean; overlay visibility (overlay mode only)
 *   filter-keys  - comma list restricting which fields the search matches
 *                  (title, subtitle, snippet, tag, value); defaults to all
 *                  visible text (title, subtitle, snippet, tag, shortcut) and value
 *
 * Item objects: { title|text, value, subtitle, snippet, icon|prepend-icon,
 *                 prepend-avatar|prependAvatar|avatar, tag, tag-color|tagColor,
 *                 shortcut|hotkey, disabled }
 * Rich rows: avatar/icon, tag badge and snippet line render on <w-command-item>
 * (also usable as attributes and prepend/append slots on declared items). The
 * option's accessible name stays its title; the rest is its description.
 * Group rows:   { type: "subheader", title }  ·  { type: "divider" }
 *
 * With `hotkey` (or `open`) the palette renders as a centered overlay opened by
 * the shortcut; otherwise it renders inline. Keyboard: ↑/↓ move, Enter selects,
 * Home/End jump, Escape closes the overlay.
 *
 * Events:
 *   input  - search query changed (detail: { value })
 *   change - an item was chosen (detail: { value })
 */

import { WFocusTarget } from './focus-target.js';

let commandUid = 0;

export class WCommand extends WElement {
  static attrs = ['placeholder', 'label', 'empty', 'items', 'hotkey', 'open', 'filter-keys'];

  get placeholder() { return this._attr('placeholder', 'Type a command or search...'); }
  get label() { return this._attr('label', 'Command menu'); }
  get empty() { return this._attr('empty', 'No results found.'); }
  get _overlay() { return this.hasAttribute('hotkey') || this.hasAttribute('open'); }
  get _expanded() { return !this._overlay || this.hasAttribute('open'); }
  get _listId() {
    if (!this.__listId) this.__listId = `w-command-list-${++commandUid}`;
    return this.__listId;
  }

  get items() { return this._items() || []; }
  set items(value) { this._setData('items', value); }

  _items() {
    const raw = this._dataAttr('items', null);
    if (Array.isArray(raw)) return raw;
    if (!raw) return null;
    try { const parsed = JSON.parse(raw); return Array.isArray(parsed) ? parsed : null; }
    catch (_) { return null; }
  }

  connectedCallback() {
    super.connectedCallback();
    if (this.hasAttribute('hotkey') && !this._hotkeyHandler) {
      this._hotkeyHandler = (event) => {
        if (this._matchHotkey(event)) { event.preventDefault(); this.toggle(); }
      };
      document.addEventListener('keydown', this._hotkeyHandler);
    }
  }

  disconnectedCallback() {
    if (this._hotkeyHandler) {
      document.removeEventListener('keydown', this._hotkeyHandler);
      this._hotkeyHandler = null;
    }
  }

  attributeChangedCallback(name, oldVal, newVal) {
    // Toggle the overlay in place so the input value/caret survive open/close.
    if (name === 'open') {
      if (this._rendered) this._applyOpen();
      return;
    }
    super.attributeChangedCallback(name, oldVal, newVal);
  }

  _template() {
    const panel = this._panel();
    if (!this._overlay) return panel;
    const openClass = this.hasAttribute('open') ? ' open' : '';
    return `<div class="w-command-overlay${openClass}">${panel}</div>`;
  }

  _panel() {
    return `<div class="w-command">
      <div class="w-command-input-wrap">
        <span class="w-command-icon" aria-hidden="true">&#8981;</span>
        <input class="w-command-input" type="search" placeholder="${this._esc(this.placeholder)}" autocomplete="off" role="combobox" aria-haspopup="listbox" aria-expanded="${this._expanded}" aria-label="${this._esc(this.label)}" aria-controls="${this._listId}" />
      </div>
      <div class="w-command-list" id="${this._listId}" role="listbox">${this._listContent()}</div>
      <div class="w-command-empty" hidden>${this._esc(this.empty)}</div>
    </div>`;
  }

  _listContent() {
    const items = this._items();
    if (items && items.length) return items.map((item) => this._renderItem(item)).join('');
    return '<slot></slot>';
  }

  _groupRow(item) {
    if (item.type === 'divider') return '<div class="w-command-divider" role="separator"></div>';
    if (item.type === 'subheader') return `<div class="w-command-subheader">${this._esc(item.title || item.text || '')}</div>`;
    return '';
  }

  // [attribute, item keys in priority order] for rows rendered from `items`.
  static itemFields = [
    ['value', ['value']],
    ['subtitle', ['subtitle']],
    ['snippet', ['snippet']],
    ['icon', ['icon', 'prepend-icon', 'prependIcon']],
    ['prepend-avatar', ['prepend-avatar', 'prependAvatar', 'avatar']],
    ['tag', ['tag']],
    ['tag-color', ['tag-color', 'tagColor']],
    ['shortcut', ['shortcut', 'hotkey']],
  ];

  _itemAttrs(item) {
    const attrs = WCommand.itemFields.map(([name, keys]) => this._itemAttr(name, this._firstField(item, keys)));
    attrs.push(item.disabled ? 'disabled' : '');
    return attrs.filter(Boolean).join(' ');
  }

  _firstField(item, keys) {
    const key = keys.find((name) => item[name] != null && item[name] !== '');
    return key ? item[key] : null;
  }

  _itemAttr(name, value) {
    return value == null ? '' : `${name}="${this._esc(value)}"`;
  }

  _renderItem(item) {
    if (!item || typeof item !== 'object') return '';
    const row = this._groupRow(item);
    if (row) return row;
    const title = item.title != null ? item.title : (item.text != null ? item.text : '');
    return `<w-command-item ${this._itemAttrs(item)}>${this._esc(title)}</w-command-item>`;
  }

  _events() {
    const input = this._q('.w-command-input');
    const list = this._q('.w-command-list');
    const overlay = this._q('.w-command-overlay');
    if (!input || !list) return;

    input.addEventListener('input', (event) => {
      event.stopPropagation();
      this._filter();
      this._emit('input', { value: input.value });
    });

    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') { event.preventDefault(); this._move(1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); this._move(-1); }
      else if (event.key === 'Home') { event.preventDefault(); this._activate(this._visibleItems()[0] || null); }
      else if (event.key === 'End') { event.preventDefault(); const v = this._visibleItems(); this._activate(v[v.length - 1] || null); }
      else if (event.key === 'Enter') { event.preventDefault(); this._selectItem(this._activeEl); }
      else if (event.key === 'Escape' && overlay) { event.preventDefault(); this.hide(); }
    });

    list.addEventListener('click', (event) => {
      const item = event.target.closest('w-command-item');
      if (!item || item.hasAttribute('disabled')) return;
      this._selectItem(item);
    });

    list.addEventListener('pointermove', (event) => {
      const item = event.target.closest('w-command-item');
      if (item && !item.hidden && !item.hasAttribute('disabled')) this._activate(item);
    });

    if (overlay) overlay.addEventListener('click', (event) => { if (event.target === overlay) this.hide(); });

    this._filter();
    // Items may upgrade after this first pass — re-sync the active item.
    requestAnimationFrame(() => this._filter());
  }

  /* Filtering */

  _filter() {
    const input = this._q('.w-command-input');
    const empty = this._q('.w-command-empty');
    if (!input) return;
    const query = input.value.trim().toLowerCase();
    const keys = (this.getAttribute('filter-keys') || '').split(',').map((k) => k.trim()).filter(Boolean);
    let visible = 0;
    this.querySelectorAll('w-command-item').forEach((item) => {
      const match = !query || this._haystack(item, keys).includes(query);
      item.hidden = !match;
      if (match) visible += 1;
    });
    if (empty) empty.hidden = visible > 0;
    this._activate(this._visibleItems()[0] || null);
  }

  _haystack(item, keys) {
    if (keys.length) {
      return keys.map((key) => {
        if (key === 'title') return item.querySelector('.w-command-item-title')?.textContent || '';
        if (key === 'value') return item.getAttribute('value') || '';
        return item.getAttribute(key) || '';
      }).join(' ').toLowerCase();
    }
    return ((item.getAttribute('value') || '') + ' ' + (item.textContent || '')).toLowerCase();
  }

  /* Active item / keyboard navigation */

  _visibleItems() {
    return Array.from(this.querySelectorAll('w-command-item')).filter((item) => !item.hidden && !item.hasAttribute('disabled'));
  }

  _activate(itemEl) {
    this._activeEl = itemEl || null;
    const input = this._q('.w-command-input');
    this.querySelectorAll('w-command-item').forEach((item) => {
      item.querySelector('.w-command-item')?.classList.toggle('active', item === itemEl);
    });
    if (input) {
      const btn = itemEl && itemEl.querySelector('.w-command-item');
      if (btn) {
        if (!btn.id) btn.id = 'hecmd-' + Math.random().toString(36).slice(2, 9);
        input.setAttribute('aria-activedescendant', btn.id);
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    }
    if (itemEl) itemEl.scrollIntoView({ block: 'nearest' });
  }

  _move(delta) {
    const items = this._visibleItems();
    if (!items.length) return this._activate(null);
    let index = items.indexOf(this._activeEl);
    index = index < 0 ? (delta > 0 ? 0 : items.length - 1) : (index + delta + items.length) % items.length;
    this._activate(items[index]);
  }

  _selectItem(itemEl) {
    if (!itemEl || itemEl.hasAttribute('disabled')) return;
    const value = itemEl.getAttribute('value')
      || itemEl.querySelector('.w-command-item-title')?.textContent.trim()
      || itemEl.textContent.trim();
    this._emit('change', { value });
    if (this._q('.w-command-overlay')) this.hide();
  }

  /* Overlay open/close */

  show() { this.setAttribute('open', ''); }
  hide() { this.removeAttribute('open'); }
  toggle() { this.hasAttribute('open') ? this.hide() : this.show(); }

  _applyOpen() {
    const overlay = this._q('.w-command-overlay');
    if (!overlay) return;
    const open = this.hasAttribute('open');
    overlay.classList.toggle('open', open);
    const input = this._q('.w-command-input');
    input?.setAttribute('aria-expanded', String(open));
    if (open) {
      this._lastFocus = document.activeElement;
      if (input) { input.value = ''; this._filter(); input.focus(); }
    } else {
      this._returnFocus();
    }
  }

  _returnFocus() {
    if (this._focusWasLost()) WFocusTarget.focus(this._lastFocus);
  }

  _focusWasLost() {
    const active = document.activeElement;
    return !(active instanceof HTMLElement) || active === document.body || this.contains(active);
  }

  /* Hotkey parsing */

  _matchHotkey(event) {
    const spec = this.getAttribute('hotkey');
    if (!spec) return false;
    const parts = spec.toLowerCase().split('+').map((p) => p.trim()).filter(Boolean);
    const key = parts[parts.length - 1];
    if (!this._matchMods(parts.slice(0, -1), event)) return false;
    return event.key.toLowerCase() === key;
  }

  // Unlisted names are ignored, so only the modifiers named in the spec are
  // required to be held.
  _matchMods(mods, event) {
    const held = {
      mod: event.metaKey || event.ctrlKey,
      ctrl: event.ctrlKey,
      meta: event.metaKey,
      cmd: event.metaKey,
      shift: event.shiftKey,
      alt: event.altKey,
    };
    return mods.every((name) => held[name] !== false);
  }
}

if (!customElements.get('w-command')) {
  customElements.define('w-command', WCommand);
}
