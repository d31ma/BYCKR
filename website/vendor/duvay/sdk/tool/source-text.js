export class SourceText {
  /** @type {string} */
  static regexAfterSymbols = '(,=:[!&|?{};+-*%^~<>';
  /** @type {string[]} */
  static regexAfterWords = ['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await'];

  /** @type {string} */
  code;
  /** @type {Array<{ start: number, end: number, comment: boolean }>} */
  hidden = [];
  /** @type {string} */
  last = '';

  /** @param {string} code */
  constructor(code) {
    this.code = code;
    this.#scan(0, false);
  }

  /** @returns {string} */
  withoutComments() {
    return this.#blank(this.hidden.filter((range) => range.comment));
  }

  /** @returns {string} */
  codeOnly() {
    return this.#blank(this.hidden);
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  lineAt(index) {
    return this.code.slice(0, index).split('\n').length;
  }

  /**
   * @param {Array<{ start: number, end: number }>} ranges
   * @returns {string}
   */
  #blank(ranges) {
    const chars = this.code.split('');
    ranges.forEach((range) => SourceText.#erase(chars, range));
    return chars.join('');
  }

  /**
   * @param {string[]} chars
   * @param {{ start: number, end: number }} range
   * @returns {void}
   */
  static #erase(chars, range) {
    for (let index = range.start; index < range.end; index += 1) chars[index] = SourceText.#blankChar(chars[index]);
  }

  /**
   * @param {string} char
   * @returns {string}
   */
  static #blankChar(char) {
    return char === '\n' ? '\n' : ' ';
  }

  /**
   * @param {number} start
   * @param {boolean} insideTemplate
   * @returns {number}
   */
  #scan(start, insideTemplate) {
    let index = start;
    let depth = 0;
    while (index < this.code.length && !(insideTemplate && depth === 0 && this.code[index] === '}')) {
      depth += SourceText.#depthChange(this.code[index]);
      index = this.#step(index);
    }
    return index;
  }

  /**
   * @param {string} char
   * @returns {number}
   */
  static #depthChange(char) {
    return Number(char === '{') - Number(char === '}');
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  #step(index) {
    const two = this.code.slice(index, index + 2);
    if (two === '//') return this.#lineComment(index);
    if (two === '/*') return this.#blockComment(index);
    return this.#stepPlain(index);
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  #stepPlain(index) {
    const char = this.code[index];
    if (char === '"' || char === "'") return this.#string(index, char);
    if (char === '`') return this.#template(index + 1);
    if (char === '/') return this.#slash(index);
    return this.#word(index);
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  #slash(index) {
    if (this.#regexAllowed()) return this.#regex(index);
    this.last = '/';
    return index + 1;
  }

  /** @returns {boolean} */
  #regexAllowed() {
    const symbol = this.last.length === 1 && SourceText.regexAfterSymbols.includes(this.last);
    return this.last === '' || symbol || SourceText.regexAfterWords.includes(this.last);
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  #word(index) {
    const match = /^[A-Za-z_$][\w$]*/.exec(this.code.slice(index));
    if (match) return this.#remember(match[0], index + match[0].length);
    return this.#symbol(index);
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  #symbol(index) {
    const char = this.code[index];
    if (!/\s/.test(char)) this.last = char;
    return index + 1;
  }

  /**
   * @param {string} token
   * @param {number} next
   * @returns {number}
   */
  #remember(token, next) {
    this.last = token;
    return next;
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  #lineComment(index) {
    const end = this.#endOf('\n', index);
    this.hidden.push({ start: index, end, comment: true });
    return end;
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  #blockComment(index) {
    const end = this.#endOf('*/', index + 2) + 2;
    this.hidden.push({ start: index, end, comment: true });
    return end;
  }

  /**
   * @param {string} text
   * @param {number} from
   * @returns {number}
   */
  #endOf(text, from) {
    const found = this.code.indexOf(text, from);
    return found < 0 ? this.code.length : found;
  }

  /**
   * @param {number} index
   * @param {string} quote
   * @returns {number}
   */
  #string(index, quote) {
    let end = index + 1;
    while (end < this.code.length && this.code[end] !== quote && this.code[end] !== '\n') end += SourceText.#width(this.code[end]);
    this.hidden.push({ start: index + 1, end, comment: false });
    return this.#remember('"', end + 1);
  }

  /**
   * @param {string} char
   * @returns {number}
   */
  static #width(char) {
    return char === '\\' ? 2 : 1;
  }

  /**
   * @param {number} start
   * @returns {number}
   */
  #template(start) {
    let from = start;
    let end = start;
    while (end < this.code.length && this.code[end] !== '`') {
      const expression = this.code.startsWith('${', end);
      if (expression) this.hidden.push({ start: from, end, comment: false });
      end = this.#templateStep(end, expression);
      from = expression ? end : from;
    }
    this.hidden.push({ start: from, end, comment: false });
    return this.#remember('"', end + 1);
  }

  /**
   * @param {number} index
   * @param {boolean} expression
   * @returns {number}
   */
  #templateStep(index, expression) {
    return expression ? this.#expression(index + 2) : index + SourceText.#width(this.code[index]);
  }

  /**
   * @param {number} start
   * @returns {number}
   */
  #expression(start) {
    this.last = '{';
    return this.#scan(start, true) + 1;
  }

  /**
   * @param {number} index
   * @returns {number}
   */
  #regex(index) {
    let end = index + 1;
    let inClass = false;
    while (end < this.code.length && this.code[end] !== '\n' && (inClass || this.code[end] !== '/')) {
      inClass = SourceText.#classState(inClass, this.code[end]);
      end += SourceText.#width(this.code[end]);
    }
    this.hidden.push({ start: index + 1, end, comment: false });
    return this.#remember('"', end + 1);
  }

  /**
   * @param {boolean} inClass
   * @param {string} char
   * @returns {boolean}
   */
  static #classState(inClass, char) {
    return inClass ? char !== ']' : char === '[';
  }
}
