export class CssRules {
  /** @type {string[]} */
  static groupRules = ['@media', '@supports', '@container', '@layer', '@scope', '@starting-style'];

  /** @type {string} */
  css;
  /** @type {Array<{ selectors: string[], nested: boolean, frames: boolean, line: number }>} */
  rules = [];
  /** @type {Array<{ name: string, line: number }>} */
  keyframes = [];
  /** @type {Array<{ property: string, value: string, line: number }>} */
  declarations = [];
  /** @type {number} */
  position = 0;

  /** @param {string} css */
  constructor(css) {
    this.css = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
    this.#block({ nested: false, frames: false });
  }

  /**
   * @param {{ nested: boolean, frames: boolean }} state
   * @returns {void}
   */
  #block(state) {
    let more = true;
    while (more) more = this.#statement(state);
  }

  /**
   * @param {{ nested: boolean, frames: boolean }} state
   * @returns {boolean}
   */
  #statement(state) {
    const { text, end, line } = this.#readUntil();
    if (end === '{') return this.#open(text.trim(), line, state);
    this.#declare(text.trim(), line);
    return end === ';';
  }

  /** @returns {{ text: string, end: string, line: number }} */
  #readUntil() {
    const start = this.position;
    let depth = 0;
    while (this.position < this.css.length && !(depth === 0 && '{};'.includes(this.css[this.position]))) {
      depth += CssRules.#parenthesis(this.css[this.position]);
      this.position += this.#width(this.position);
    }
    const text = this.css.slice(start, this.position);
    const end = this.css[this.position] || '';
    this.position += 1;
    return { text, end, line: this.#lineOf(start + text.length - text.trimStart().length) };
  }

  /**
   * @param {string} char
   * @returns {number}
   */
  static #parenthesis(char) {
    return Number(char === '(') - Number(char === ')');
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  #width(index) {
    const quote = this.css[index];
    return quote === '"' || quote === "'" ? this.#stringWidth(index, quote) : 1;
  }

  /**
   * @param {number} index
   * @param {string} quote
   * @returns {number}
   */
  #stringWidth(index, quote) {
    const rest = new RegExp(`^${quote}(?:\\\\.|[^\\\\${quote}])*${quote}?`).exec(this.css.slice(index));
    return rest[0].length;
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  #lineOf(index) {
    return this.css.slice(0, index).split('\n').length;
  }

  /**
   * @param {string} prelude
   * @param {number} line
   * @param {{ nested: boolean, frames: boolean }} state
   * @returns {boolean}
   */
  #open(prelude, line, state) {
    this.#block(prelude.startsWith('@') ? this.#atRule(prelude, line, state) : this.#styleRule(prelude, line, state));
    return true;
  }

  /**
   * @param {string} prelude
   * @param {number} line
   * @param {{ nested: boolean, frames: boolean }} state
   * @returns {{ nested: boolean, frames: boolean }}
   */
  #atRule(prelude, line, state) {
    const keyframes = /^@(?:-\w+-)?keyframes\s+([^\s{]+)/.exec(prelude);
    if (keyframes) return this.#frames(keyframes[1], line, state);
    return { ...state, nested: state.nested || !CssRules.#isGroup(prelude) };
  }

  /**
   * @param {string} prelude
   * @returns {boolean}
   */
  static #isGroup(prelude) {
    return CssRules.groupRules.some((name) => prelude.startsWith(name));
  }

  /**
   * @param {string} name
   * @param {number} line
   * @param {{ nested: boolean, frames: boolean }} state
   * @returns {{ nested: boolean, frames: boolean }}
   */
  #frames(name, line, state) {
    this.keyframes.push({ name, line });
    return { ...state, frames: true, nested: true };
  }

  /**
   * @param {string} prelude
   * @param {number} line
   * @param {{ nested: boolean, frames: boolean }} state
   * @returns {{ nested: boolean, frames: boolean }}
   */
  #styleRule(prelude, line, state) {
    this.rules.push({ selectors: CssRules.#selectors(prelude), nested: state.nested, frames: state.frames, line });
    return { ...state, nested: true };
  }

  /**
   * @param {string} prelude
   * @returns {string[]}
   */
  static #selectors(prelude) {
    return prelude.split(/,(?![^(]*\))/).map((selector) => selector.trim()).filter(Boolean);
  }

  /**
   * @param {string} text
   * @param {number} line
   * @returns {void}
   */
  #declare(text, line) {
    const colon = text.indexOf(':');
    if (colon > 0 && !text.startsWith('@')) this.#addDeclaration(text, colon, line);
  }

  /**
   * @param {string} text
   * @param {number} colon
   * @param {number} line
   * @returns {void}
   */
  #addDeclaration(text, colon, line) {
    this.declarations.push({ property: text.slice(0, colon).trim().toLowerCase(), value: text.slice(colon + 1).trim(), line });
  }
}
