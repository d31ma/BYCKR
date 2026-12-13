import { ModuleImports } from './module-imports.js';
import { SourceText } from './source-text.js';

export class SourceTransformer {
  /** @type {RegExp} */
  static usesBase = /(?<![\w$.])WElement(?![\w$])/;
  /** @type {number} */
  static longLine = 100;

  /** @type {import('./duvay-catalog.js').DuvayCatalog} */
  catalog;
  /** @type {import('./import-rule.js').ImportRule} */
  rule;

  /**
   * @param {import('./duvay-catalog.js').DuvayCatalog} catalog
   * @param {import('./import-rule.js').ImportRule} rule
   */
  constructor(catalog, rule) {
    this.catalog = catalog;
    this.rule = rule;
  }

  /**
   * @param {string} file
   * @param {{ entry: (path: string) => string, part: (file: string) => string }} paths
   * @returns {string}
   */
  transform(file, paths) {
    const source = this.catalog.source(file);
    const entries = ModuleImports.parse(new SourceText(source).withoutComments());
    const body = SourceTransformer.#without(source, entries);
    const lines = [...this.#entryLines(entries, body, paths.entry), ...this.#partLines(entries, paths.part)];
    return SourceTransformer.#insert(body, SourceTransformer.#position(source, entries), lines);
  }

  /**
   * @param {string} source
   * @param {Array<{ start: number, end: number }>} entries
   * @returns {string}
   */
  static #without(source, entries) {
    return entries.reduceRight((text, entry) => text.slice(0, entry.start) + text.slice(entry.end), source);
  }

  /**
   * @param {Array<{ names: string[], fallback: string, path: string }>} entries
   * @param {string} body
   * @param {(path: string) => string} entryPath
   * @returns {string[]}
   */
  #entryLines(entries, body, entryPath) {
    const imported = entries.filter((entry) => this.rule.kind(entry) === 'runtime').flatMap((entry) => SourceTransformer.#names(entry));
    const names = [...new Set([...SourceTransformer.#baseNames(body), ...imported])];
    const targets = [...new Set(names.map((name) => this.rule.entryOf(name)))];
    return targets.map((target) => SourceTransformer.#format(names.filter((name) => this.rule.entryOf(name) === target), entryPath(target)));
  }

  /**
   * @param {string} body
   * @returns {string[]}
   */
  static #baseNames(body) {
    return SourceTransformer.usesBase.test(new SourceText(body).codeOnly()) ? ['WElement'] : [];
  }

  /**
   * @param {{ names: string[], fallback: string }} entry
   * @returns {string[]}
   */
  static #names(entry) {
    return entry.fallback ? [SourceTransformer.#registry(entry.fallback)] : entry.names;
  }

  /**
   * @param {string} local
   * @returns {string}
   */
  static #registry(local) {
    return local === 'WIcons' ? 'WIcons' : `WIcons as ${local}`;
  }

  /**
   * @param {string[]} names
   * @param {string} runtime
   * @returns {string}
   */
  static #format(names, runtime) {
    const line = `import { ${names.join(', ')} } from '${runtime}';`;
    return line.length <= SourceTransformer.longLine ? line : `import {\n${names.map((name) => `  ${name},`).join('\n')}\n} from '${runtime}';`;
  }

  /**
   * @param {Array<{ path: string, text: string }>} entries
   * @param {(file: string) => string} part
   * @returns {string[]}
   */
  #partLines(entries, part) {
    return entries
      .filter((entry) => this.rule.kind(entry) === 'part')
      .map((entry) => entry.text.replace(entry.path, () => part(ModuleImports.fileOf(entry.path))));
  }

  /**
   * @param {string} source
   * @param {Array<{ start: number }>} entries
   * @returns {number}
   */
  static #position(source, entries) {
    return [...entries.map((entry) => entry.start), SourceTransformer.#headerLength(source)][0];
  }

  /**
   * @param {string} source
   * @returns {number}
   */
  static #headerLength(source) {
    return (/^\s*\/\*[\s\S]*?\*\/\n/.exec(source) || [''])[0].length;
  }

  /**
   * @param {string} body
   * @param {number} position
   * @param {string[]} lines
   * @returns {string}
   */
  static #insert(body, position, lines) {
    const block = lines.length === 0 ? '' : `${lines.join('\n')}\n\n`;
    const text = `${body.slice(0, position)}${block}${body.slice(position)}`;
    return `${text.replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
  }
}
