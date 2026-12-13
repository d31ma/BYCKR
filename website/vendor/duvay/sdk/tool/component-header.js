export class ComponentHeader {
  /** @type {RegExp} */
  static section = /^([A-Z][A-Za-z ]*):\s*(.*)$/;
  /** @type {RegExp} */
  static attribute = /^\s*([a-z0-9-]+(?:\s*\/\s*[a-z0-9-]+)*)\s+-\s+(.*)$/;

  /** @type {string[]} */
  lines;

  /**
   * @param {string} source
   * @param {string} tag
   */
  constructor(source, tag) {
    this.lines = ComponentHeader.#lines(ComponentHeader.#comment(source, tag));
  }

  /** @returns {string} */
  purpose() {
    const first = this.lines.find((line) => line.includes('<w-')) || '';
    return first.replace(/^.*?>\s*(?:—|–|-)?\s*/, '').trim();
  }

  /**
   * @param {string} label
   * @returns {string[]}
   */
  section(label) {
    const start = this.lines.findIndex((line) => line.startsWith(`${label}:`));
    return start < 0 ? [] : this.#body(label, start);
  }

  /** @returns {Map<string, string>} */
  attributes() {
    const found = [];
    this.section('Attributes').forEach((line) => ComponentHeader.#collect(found, line));
    return new Map(found.flatMap(({ names, text }) => names.map((name) => [name, text])));
  }

  /**
   * @param {Array<{ names: string[], text: string }>} found
   * @param {string} line
   * @returns {void}
   */
  static #collect(found, line) {
    const match = ComponentHeader.attribute.exec(line);
    if (match) found.push({ names: match[1].split('/').map((name) => name.trim()), text: match[2].trim() });
    else ComponentHeader.#continue(found.at(-1), line);
  }

  /**
   * @param {{ text: string } | undefined} entry
   * @param {string} line
   * @returns {void}
   */
  static #continue(entry, line) {
    if (entry) entry.text = `${entry.text} ${line.trim()}`;
  }

  /**
   * @param {string} label
   * @param {number} start
   * @returns {string[]}
   */
  #body(label, start) {
    const inline = this.lines[start].slice(label.length + 1).trim();
    const rest = this.lines.slice(start + 1);
    const end = rest.findIndex((line) => line.trim() === '' || ComponentHeader.section.test(line));
    return [inline, ...rest.slice(0, end < 0 ? rest.length : end)].filter((line) => line.trim() !== '');
  }

  /**
   * @param {string} source
   * @param {string} tag
   * @returns {string}
   */
  static #comment(source, tag) {
    const comments = source.match(/\/\*[\s\S]*?\*\//g) || [];
    return comments.find((comment) => comment.includes(`<${tag}>`)) || comments[0] || '';
  }

  /**
   * @param {string} comment
   * @returns {string[]}
   */
  static #lines(comment) {
    return comment.replace(/^\/\*|\*\/$/g, '').split('\n').map((line) => line.replace(/^\s*\*\s?/, '').trimEnd());
  }
}
