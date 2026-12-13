export class SpecFile {
  /** @type {string} */
  static label = 'Attributes:';
  /** @type {RegExp} */
  static nextLabel = /^[A-Z][A-Za-z ]*:/;
  /** @type {RegExp} */
  static separator = /;(?![^(]*\))/;

  /**
   * @param {string} text
   * @returns {string[] | null}
   */
  static attributes(text) {
    const lines = text.split('\n');
    const start = lines.findIndex((line) => line.startsWith(SpecFile.label));
    return start < 0 ? null : SpecFile.#names(SpecFile.#block(lines, start));
  }

  /**
   * @param {string[]} lines
   * @param {number} start
   * @returns {string}
   */
  static #block(lines, start) {
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => line.trim() === '' || SpecFile.nextLabel.test(line));
    const more = end < 0 ? rest : rest.slice(0, end);
    return [lines[start].slice(SpecFile.label.length), ...more].join(' ');
  }

  /**
   * @param {string} block
   * @returns {string[]}
   */
  static #names(block) {
    return block
      .split(SpecFile.separator)
      .map((entry) => entry.trim().split(/[\s(,]/)[0].replace(/`/g, ''))
      .filter((name) => name !== '' && name !== 'none');
  }
}
