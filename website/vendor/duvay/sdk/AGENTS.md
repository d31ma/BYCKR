# Building a component with the DuVay SDK

This guide is for AI agents and developers. It is all you need. Follow it in
order. Your work is done only when `check` says **PASS**. Below, a command such
as `check` means `bun vendor/duvay/sdk/duvay-sdk.js check`.

## Words

| Word | Meaning |
|---|---|
| Tag | One element name, such as `<acme-notice>`. |
| Custom component | A component your project owns. Its tag starts with your prefix. |
| Copy | A DuVay component you copied into your project. It keeps its `w-` name. |
| Core | The components DuVay itself ships. You may use them; never edit them. |
| Pin | The exact DuVay commit your project uses. |
| Runtime | `sdk/runtime.js`: the DuVay code your component may import. |
| Redraw | DuVay draws your element again after one of its attributes changes. |

## Before you start

1. The DuVay source is **inside your project**, usually `vendor/duvay`, at the
   pinned commit. It is read-only. Never edit a file in it.
2. `package.json` has `"type": "module"`.
3. The test tools are installed (development only):

```bash
bun add -d @playwright/test axe-core
```

```bash
bunx playwright install chromium
```

Run every command from your project folder, like this:

```bash
bun vendor/duvay/sdk/duvay-sdk.js check
```

`duvay.project.json` holds your prefix, the pinned DuVay and your components.
The first `new` or `copy` creates it; give `--prefix` then (2 to 8 lowercase
letters, never `w`). If `vendor/duvay` is not a git checkout, also give
`--commit <the 40-character commit>`.

## Commands

| Command | What it does |
|---|---|
| `new <name> [--folder <folder>] [--prefix acme] [--commit <sha>]` | Make a new component from the template. |
| `check [--no-tests]` | Check every component. See "When check fails". |
| `copy <w-name>... [--folder <folder>]` | Copy DuVay components into your project. |
| `note <w-name> "why"` | Record why you changed a copy. |
| `pin [--commit <sha>]` | Record the DuVay source after you moved it. |
| `update [<w-name>...]` | Bring DuVay's newer changes into your copies. |

Without `--folder`, `new` puts the component next to your other components and
`copy` puts copies next to your other copies. In an empty project both use
`ui/`, or the project folder itself when its name is already `ui`. Look at the
folder the command prints.

## Make a new component

1. First look: is there already a DuVay core tag or a plain HTML element that
   does it? If yes, use that instead.
2. Run `new <name>`, for example `new file-chip`. You get five files in
   `<folder>/<prefix>-<name>/`:

| File | What goes in it |
|---|---|
| `<tag>.js` | One class that extends `WElement`. |
| `<tag>.css` | Its styles, using DuVay tokens only. |
| `<tag>.spec.md` | What it does. |
| `<tag>.test.js` | Its tests. |
| `<tag>.demo.html` | A page that shows it. |

3. Write the tests first for what it must show, what it must send, keyboard use
   and accessibility. Then write the component.
4. Keep the spec file true. Its `Attributes:` line must list exactly the
   `static attrs` of the class, separated by `;`.
5. Run `check` until it says **PASS**.
6. Load it in your app after DuVay: `vendor/duvay/src/duvay.css`, then
   `<tag>.css`, then `vendor/duvay/src/duvay-wc.js` (every DuVay component), then
   `<tag>.js`. If your app uses copies, load `vendor/duvay/sdk/core.js` (core
   only) instead of `duvay-wc.js`.

## The component

```js
/* <acme-file-chip> — a file name with a remove button.
 *
 * Attributes:
 *   name - the file name
 *
 * Events:
 *   remove:file - the button was pressed. detail: { name }
 */
import { WElement } from '../../vendor/duvay/sdk/runtime.js';

class AcmeFileChip extends WElement {
  /** @type {string[]} */
  static attrs = ['name'];

  /** @returns {string} */
  _template() {
    const name = this._esc(this._attr('name', ''));
    return `<span class="acme-file-chip__name">${name}</span>
      <button type="button" class="w-btn w-btn-tonal" aria-label="Remove ${name}">Remove</button>`;
  }

  /** @returns {void} */
  _events() {
    this._q('button').addEventListener('click', () => this._emit('remove:file', { name: this._attr('name', '') }));
  }
}

customElements.define('acme-file-chip', AcmeFileChip);
```

What `WElement` gives you:

- It calls `_template()` to draw (Light DOM, your page's styles reach it), then
  `_events()` to listen. The first draw happens just after the element is put
  in the page, not at once. It draws again when an attribute in `static attrs`
  changes. Keep listeners on elements you draw.
- `_attr(name, fallback)`, `_bool(name)` read attributes.
- `_esc(text)` makes text safe for HTML. Put attribute values in **double**
  quotes (`_esc` does not escape `'`).
- `_q(selector)`, `_qAll(selector)` search inside your element.
- `_emit(name, detail)` sends an event that bubbles. For a name with `:` it
  also sends the same name with `-` (`remove:file` and `remove-file`).
- `_silentSet(name, value)` mirrors state into an attribute without drawing
  again.
- `this._rendered` is `true` after the first draw.
- `<slot></slot>` or `<slot name="x"></slot>` in the template receives the
  element's children.
- For listeners on `window` or `document`, add them in `connectedCallback` and
  remove them in `disconnectedCallback`, calling `super` first.

The runtime also exports safe helpers (`this` is your component):

| Helper | Returns or does |
|---|---|
| `wSafeUrl(value)`, `wSafeImageUrl(value)` | A safe link or image address, or `''`. |
| `wBoolAttr(this, name, fallback)` | `true` unless the attribute is `"false"` or `"0"`. |
| `wNumberAttr(this, name, fallback)` | The attribute as a number. |
| `wClamp(value, min, max)` | The value kept between `min` and `max`. |
| `wValueList(value)` | A comma list or JSON array as a list. |
| `wSetValue(this, value)` | Writes a property to the `value` attribute. |
| `WIcons.resolve(name, { iconClass })` | HTML for an icon. See "Icons". |
| `WFocusTarget.focus(element)` | Focuses the element or the control inside it. |
| `WLiveAnnouncer.announce(key, text)` | Says `text` to screen reader users. |

`runtime.js` lists every export. `WTransition` (a base class for animations)
has its own entry, `sdk/transition.js`, so that only a component that uses it
carries it.

## Lists and objects from the page

An attribute is text. A page framework such as Tac does not turn a list or an
object into text. For `:items="tags"` it sets a **property** on your element:
`element.items = tags`. The property name is the attribute name in camel case
(`chart-data` becomes `chartData`). Text, numbers and true or false still
arrive as attributes.

A component that reads only the attribute **ignores** the list, and nothing
warns you. So when a component takes a list or an object, write a getter and a
setter with the same name, and keep the value with `_setData`:

```js
/* <acme-tag-list> — a row of tags.
 *
 * Attributes:
 *   items - the tag names, as a comma list or a JSON list
 *
 * Properties:
 *   items - the same names, as an array. A page framework sets this one.
 */
import { WElement, wValueList } from '../../vendor/duvay/sdk/runtime.js';

class AcmeTagList extends WElement {
  /** @type {string[]} */
  static attrs = ['items'];

  /** @returns {string[]} */
  get items() {
    return wValueList(this._dataAttr('items', ''));
  }

  /** @param {string[] | string | null} value @returns {void} */
  set items(value) {
    this._setData('items', value);
  }

  /** @returns {string} */
  _template() {
    const tags = this.items.map((tag) => `<li class="acme-tag-list__tag">${this._esc(tag)}</li>`);
    return `<ul class="acme-tag-list__list">${tags.join('')}</ul>`;
  }
}

customElements.define('acme-tag-list', AcmeTagList);
```

The test sets the property the way a page framework does:

```js
import { test, expect } from '../../vendor/duvay/sdk/testing.js';

test('a list set as a property draws one tag for each name', async ({ mount, page }) => {
  await mount('<acme-tag-list></acme-tag-list>');
  await page.locator('acme-tag-list').evaluate((el) => { el.items = ['red', 'blue']; });
  await expect(page.locator('acme-tag-list li')).toHaveText(['red', 'blue']);
});

test('the attribute still works as a comma list', async ({ mount, page }) => {
  await mount('<acme-tag-list items="red, blue"></acme-tag-list>');
  await expect(page.locator('acme-tag-list li')).toHaveText(['red', 'blue']);
});
```

How it works:

- `_setData(name, value)` keeps the value and draws again, once the element
  has been drawn. `null` or `undefined` clears it.
- `_dataAttr(name, fallback)` returns the kept value. When there is none, it
  returns the attribute, so plain HTML still works.
- Once a property is set, the attribute of the same name is ignored until the
  property is cleared.
- A page framework may set the property **before** your component is defined.
  When the element starts, DuVay gives that value to your setter. So write
  the getter and the setter, as above.
- Give a **new** list each time. A change inside a list that DuVay already
  holds is not seen.
- A page can give any value, so clean it. `wValueList` makes a list of text
  from an array, a comma text or a JSON text. `wNumberList` and
  `wNumberProperty` do the same for numbers, and `wParseRecords` for a list of
  objects.
- A property with a getter and no setter cannot take the list. The page
  framework skips that binding and draws the rest of the page.
- Put the name in `static attrs` and in the spec file's `Attributes:` line, as
  for any attribute.

## When your component draws again

A redraw replaces the elements you drew. DuVay keeps focus when the focused
element keeps its place in the new drawing.

**Some changes do not run `_events()` again.** When `hint`, `error`, `label`,
`placeholder`, `messages`, `error-messages`, `counter` or `persistent-hint`
changes, DuVay first tries to edit the drawn elements instead of drawing them
again. The elements and their listeners stay, and `_events()` does **not** run.
(After `disabled` or `readonly` it does run again, and the same elements do not
get a second listener.) So read attributes inside your listeners, not once in
`_events()`. Work that must happen after every change goes in
`attributeChangedCallback`, after `super`.

**Say changes out loud.** A person using a screen reader does not see a text
change. Do not draw your own `role="status"` or `aria-live`: a redraw makes a
new one, and the screen reader may say nothing. Use `WLiveAnnouncer`, which
keeps one hidden message line for the whole page. Calls with the same `key`
at the same moment say only the last text. For many equal elements, such as
list rows, use `WLiveAnnouncer.tally(key, '{count} files sent')`: it says one
message with the number of calls.

**Keep focus when you remove the focused element.** If a change removes the
button the person is on, focus jumps to the page. Move it yourself, in
`attributeChangedCallback`. `_events()` is too late: by then the old button is
gone, so your component cannot tell that it had focus.

This component does both. The element that takes focus needs `tabindex="-1"`:

```js
/* <acme-upload-status> — the state of an upload.
 *
 * Attributes:
 *   status - failed or sent
 *
 * Events:
 *   retry:upload - the retry button was pressed
 */
import { WElement, WFocusTarget, WLiveAnnouncer } from '../../vendor/duvay/sdk/runtime.js';

class AcmeUploadStatus extends WElement {
  /** @type {string[]} */
  static attrs = ['status'];

  /**
   * @param {string} name
   * @param {string | null} before
   * @param {string | null} after
   * @returns {void}
   */
  attributeChangedCallback(name, before, after) {
    const hadFocus = this.contains(document.activeElement);
    super.attributeChangedCallback(name, before, after);
    if (name !== 'status' || !this._rendered || before === after) return;
    WLiveAnnouncer.announce('acme-upload-status', this.#message());
    this.#keepFocus(hadFocus);
  }

  /** @returns {string} */
  _template() {
    const retry = this._attr('status', '') === 'failed' ? '<button type="button" class="w-btn w-btn-tonal">Retry</button>' : '';
    return `<p class="acme-upload-status__text" tabindex="-1">${this.#message()}</p>${retry}`;
  }

  /** @returns {void} */
  _events() {
    this._q('button')?.addEventListener('click', () => this._emit('retry:upload'));
  }

  /** @returns {string} */
  #message() {
    return this._attr('status', '') === 'failed' ? 'Upload failed' : 'Upload sent';
  }

  /** @param {boolean} hadFocus @returns {void} */
  #keepFocus(hadFocus) {
    if (hadFocus && !this.contains(document.activeElement)) WFocusTarget.focus(this._q('.acme-upload-status__text'));
  }
}

customElements.define('acme-upload-status', AcmeUploadStatus);
```

## Icons

DuVay ships **no icons**. Until the app registers an icon set,
`WIcons.resolve('close')` shows the word `close`. So there is no list of icon
names: the names belong to the set the app loads.

- A component that lets the app pick an icon takes the name as an attribute
  and passes it to `WIcons.resolve(name)`.
- A component that must always show one picture draws its own
  `<svg aria-hidden="true">`.
- An app registers a set once, for example
  `WIcons.set('app', { type: 'svg', paths: { close: '<path d="..."/>' } })`,
  and then uses the name `app:close`.
- Icons are hidden from screen readers. A button with only an icon needs an
  `aria-label`.

## DuVay core parts you can use

- Buttons: class `w-btn` with `w-btn-filled`, `w-btn-tonal`, `w-btn-outlined`
  or `w-btn-text` (one dash). Add `w-btn-primary` to `w-btn-filled`.
- Core tags are listed (without `w-`) in `core-tags.json`. Each one's
  attributes are in the comment at the top of
  `vendor/duvay/src/components/<name>.js` (read it; never edit it).

## Rules

Rules marked **check** make `check` fail.

- Light DOM only, no Shadow DOM. **check**
- Extend `WElement`. Draw in `_template()`, listen in `_events()`.
- From DuVay, import only `sdk/runtime.js` and `sdk/transition.js`. **check**
- No `eval`, `new Function` or `document.write`. **check**
- No network calls (`fetch`, `XMLHttpRequest`, `WebSocket`...). Data comes in as
  attributes or properties. **check**
- Never change `WElement`, DuVay classes or DuVay files. **check**
- Register only your own tag. Never a new `w-` tag. **check**
- Escape every value written into HTML. Links and images only through the safe
  URL helpers.
- Use real HTML first (`<button>`, `<input>`, `<a>`). Add ARIA only where HTML
  has no role.
- Everything works by keyboard, focus is visible, and touch targets are at
  least 44 by 44 pixels (DuVay's `w-btn` does this on touch screens).
- Event names are HTML names (`change`, `input`, `close`) or `verb:noun`
  (`remove:file`). `check` does not test this.
- No comments in code except the header block at the top and type notes.

## Styles

- Your tag is **inline** until you say otherwise, so width, height and top and
  bottom margins do nothing. The template starts with
  `acme-name { display: block; }`. Keep it (or use `inline-block`).
- Colours, space, corners, shadows and text sizes come only from DuVay's
  `--w-*` tokens. No raw colours. **check**
  - Colours: `--w-surface`, `--w-surface-container`, `--w-text`,
    `--w-text-subtle`, `--w-border`, `--w-outline`, `--w-primary`,
    `--w-on-primary`, `--w-success`, `--w-warning`, `--w-error`, `--w-info`.
  - Text size: `--w-font-sm` (12px), `--w-font-base` (14px), `--w-font-md`
    (15px), `--w-font-lg` (17px), `--w-font-xl` (20px), `--w-font-2xl` (24px),
    `--w-font-3xl` (36px). Weight: `--w-font-weight-normal`, `-medium`,
    `-semibold`, `-bold`. Code text: `--w-font-family-mono`.
  - Space `--w-space-1` to `--w-space-8`; corners `--w-radius-md`,
    `--w-radius-lg`. All tokens are in `vendor/duvay/src/tokens.css` and
    `themes.css`. `check` does not notice a misspelled token name.
- Contrast (how easy text is to read; normal text needs 4.5 to 1):
  - Normal text: `--w-text` or `--w-text-subtle`.
  - `--w-warning` as text on a light surface is only about 3.3 to 1. Do not use
    it for text.
  - For a coloured box, use a pair: `--w-warning-container` behind
    `--w-on-warning-container` (also `primary`, `success`, `error`, `info`).
    These pairs pass in light and dark.
- `px` only for 1px lines. Use `rem` otherwise. **check**
- Every selector starts with your tag or `.` your tag (`.acme-file-chip`,
  `.acme-file-chip__name`). Animation names too. Never a `.w-` selector.
  **check**
- Layout helpers may be DuVay classes in your HTML, such as `pa-4` or `ga-3`.
- Respect `prefers-reduced-motion` if you animate.

## Tests

Import from the SDK testing file (the template does it for you):

```js
import { test, expect } from '../../vendor/duvay/sdk/testing.js';
```

- `mount(html)` puts HTML in `#root`, on a page with DuVay core and your
  components. Scripts inside the HTML do not run.
- `page` is the Playwright page.
- `accessibilityErrors()` runs axe (an automatic accessibility checker) in
  light **and** dark. Expect `[]`. It looks only inside `#root`.
- The test page starts **dark**. `setTheme('light' | 'dark')` switches.
- Import `recordEvents` and `readEvents` by name from the testing file:
  `recordEvents(page, selector, ['change'])`, then
  `readEvents(page, selector)` returns `[{ type, detail }]`.
- To change an attribute in a test:
  `await page.locator('acme-file-chip').evaluate((el) => el.setAttribute('name', 'b.txt'));`
- To give a list or an object, set the property in `evaluate`, as a page
  framework does: `el.items = ['a', 'b']`. See "Lists and objects from the
  page".
- The first draw happens a moment after the element is added. `expect(...)`
  on a locator waits for it; code inside one `page.evaluate` does not.
- Messages from `WLiveAnnouncer` appear in `#w-live-announcer`, outside
  `#root`: `await expect(page.locator('#w-live-announcer')).toHaveText('Upload sent');`
- Touch screen sizes apply only on a touch device. Put
  `test.use({ hasTouch: true, isMobile: true });` at the top of a
  `test.describe` block to test the 44 pixel size.
- Test output appears while the tests run; `check` runs every component's
  tests.

To run one component's tests while you work:

```bash
bunx playwright test -c vendor/duvay/sdk/testing/playwright.config.js acme-file-chip
```

Add `--grep "part of a test name"` to run one test. `check` is still the last
word.

Test: what it shows; hostile text such as `<img src=x onerror=1>` stays text;
the events it sends and their detail; Tab, Enter and Space; accessibility.

## The spec file

```
# acme-file-chip
Purpose: show a file name with a remove button.
HTML inside: <span>, <button>
Attributes: name (string, empty)
Events: remove:file, detail { name }
Slots: none
States: default, hover and focus-visible on the button
Keyboard: Tab reaches the button; Enter or Space presses it
Accessibility: the button is named "Remove <file name>"
Tokens: --w-space-2, --w-text
```

## The demo page

The demo page loads DuVay's core (`sdk/core.js`), your copies and your
component. If your component draws another component of yours, add its script.
Modules do not load from `file://`, so serve your project folder, for example:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8000/<folder>/<tag>/<tag>.demo.html`. The server runs
until you stop it (Ctrl+C); stop it when you are done.

## Copy a DuVay component

Copy a component only when you need it, and keep its `w-` name:

```bash
bun vendor/duvay/sdk/duvay-sdk.js copy w-empty-state
```

- `copy` also copies the parts it needs, its DuVay tests, and writes a spec and
  a demo. It refuses core tags.
- Import the printed modules in your bundle, and **remove DuVay's originals**
  from it. A page can hold only one definition of a tag, so a page that loads
  all of `duvay-wc.js` cannot use the copy.
- Its styles come from `duvay.css`. To restyle it, give it your own class.
- If you change a copy's `.js` or `.css`, run `note <w-name> "why"`.
- `w-data-iterator` and `w-selection-control-group` cannot be copied yet.

## Update DuVay and your copies

1. Move `vendor/duvay` to the new commit.
2. `pin` (add `--commit <sha>` if it is not a git checkout).
3. Every copy you changed must already have a note.
4. `update` (or `update w-alert`). It does a three-way merge
   (`git merge-file`: old DuVay file, your file, new DuVay file) for the code and
   the tests. The old DuVay files are in `.duvay/base/`; keep that folder in git.
5. For a conflict, fix the marked lines, then run `note`.
6. Run `check`. If DuVay added or removed attributes, update the spec file.

## When check fails

| Letter | Meaning | Usual fix |
|---|---|---|
| a | Project file wrong, or one of the five files is missing. | Restore the file; fix `duvay.project.json`. |
| b | A tag name breaks the rules, is used twice, or a component registers another name. | Use `<prefix>-<name>`; register only it. |
| c | A banned call, or an import of DuVay outside `runtime.js` and `transition.js`. | Remove it; import from the runtime. |
| d | A raw colour, `px` other than 1px, a `.w-` selector, or a selector that does not start with your tag. | Use tokens and your own selectors. |
| e | The spec's `Attributes:` differ from `static attrs`. | Make them the same. |
| f | A copy changed with no note, or its source commit is unknown. | `note <w-name> "why"`. |
| g | The DuVay source differs from the pin. | Restore it, or `pin` after a real update. |
| h | A test failed, or `package.json` lacks `"type": "module"`. | Read the test output above. |

## Never

Edit files in `vendor/duvay`; define `w-` tags; use `eval` or the network; use
Shadow DOM; turn off or delete a failing check to get a PASS.
