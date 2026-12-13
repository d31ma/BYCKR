export class ComponentName {
  /** @type {RegExp} */
  static partPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
  /** @type {RegExp} */
  static prefixPattern = /^[a-z]{2,8}$/;

  /** @type {string} */
  prefix;
  /** @type {string} */
  part;

  /**
   * @param {string} prefix
   * @param {string} part
   */
  constructor(prefix, part) {
    this.prefix = prefix;
    this.part = part;
  }

  /**
   * @param {string} prefix
   * @param {string} input
   * @returns {ComponentName}
   */
  static from(prefix, input) {
    return new ComponentName(prefix, ComponentName.#withoutPrefix(prefix, input));
  }

  /**
   * @param {string} prefix
   * @returns {string[]}
   */
  static prefixProblems(prefix) {
    const valid = ComponentName.prefixPattern.test(String(prefix));
    return ComponentName.#problemUnless(valid, `The prefix "${prefix}" must be 2 to 8 lowercase letters.`);
  }

  /** @returns {string} */
  get tag() {
    return `${this.prefix}-${this.part}`;
  }

  /** @returns {string} */
  get className() {
    return this.tag.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  }

  /** @returns {string[]} */
  problems() {
    const valid = ComponentName.partPattern.test(this.part);
    const message = `The name "${this.part}" must be lowercase words joined by hyphens, such as "notice".`;
    return [...ComponentName.prefixProblems(this.prefix), ...ComponentName.#problemUnless(valid, message)];
  }

  /**
   * @param {boolean} valid
   * @param {string} message
   * @returns {string[]}
   */
  static #problemUnless(valid, message) {
    return valid ? [] : [message];
  }

  /**
   * @param {string} prefix
   * @param {string} input
   * @returns {string}
   */
  static #withoutPrefix(prefix, input) {
    return String(input).startsWith(`${prefix}-`) ? String(input).slice(prefix.length + 1) : String(input);
  }
}
