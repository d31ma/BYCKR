export class Problem {
  /** @type {string} */
  message;
  /** @type {string} */
  file;
  /** @type {number} */
  line;

  /**
   * @param {string} message
   * @param {string} [file]
   * @param {number} [line]
   */
  constructor(message, file = '', line = 0) {
    this.message = message;
    this.file = file;
    this.line = line;
  }

  /**
   * @param {boolean} failed
   * @param {string} message
   * @param {string} [file]
   * @returns {Problem[]}
   */
  static when(failed, message, file = '') {
    return failed ? [new Problem(message, file)] : [];
  }

  /** @returns {string} */
  toString() {
    return [this.#place(), this.message].filter(Boolean).join(': ');
  }

  /** @returns {string} */
  #place() {
    return [this.file, this.line || ''].filter(Boolean).join(':');
  }
}
