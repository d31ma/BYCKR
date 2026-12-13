import { ComponentFolder } from '../component-folder.js';
import { Problem } from '../problem.js';
import { ProjectFile } from '../project-file.js';
import { SourceText } from '../source-text.js';

export class NamesCheck {
  /** @type {string} */
  static letter = 'b';
  /** @type {string} */
  static title = 'names';
  /** @type {RegExp} */
  static tagPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
  /** @type {string} */
  static reserved = 'w-';
  /** @type {RegExp} */
  static definePattern = /customElements\s*\.\s*define\s*\(\s*(?:(['"`])([^'"`$]*)\1)?/g;

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {Problem[]} */
  run() {
    return [...this.#ownTags(), ...this.#copiedTags(), ...this.#twice(), ...this.#registrations()];
  }

  /** @returns {Problem[]} */
  #ownTags() {
    return this.context.project.components.flatMap((entry) => this.#ownTag(entry.tag));
  }

  /**
   * @param {string} tag
   * @returns {Problem[]}
   */
  #ownTag(tag) {
    const prefix = `${this.context.project.prefix}-`;
    const valid = NamesCheck.tagPattern.test(tag) && tag.startsWith(prefix) && !tag.startsWith(NamesCheck.reserved);
    return Problem.when(!valid, `"${tag}" must be lowercase with hyphens and start with "${prefix}". "${NamesCheck.reserved}" belongs to DuVay.`, ProjectFile.fileName);
  }

  /** @returns {Problem[]} */
  #copiedTags() {
    const tags = this.context.project.copied.flatMap((entry) => NamesCheck.#claimed(entry));
    return tags
      .filter((tag) => !tag.startsWith(NamesCheck.reserved) || !NamesCheck.tagPattern.test(tag))
      .map((tag) => new Problem(`The copied component "${tag}" must keep its DuVay name, starting with "${NamesCheck.reserved}".`, ProjectFile.fileName));
  }

  /**
   * @param {{ tag: string, defines?: string[] }} entry
   * @returns {string[]}
   */
  static #claimed(entry) {
    return [...new Set([entry.tag, ...(entry.defines || [])])];
  }

  /** @returns {Problem[]} */
  #twice() {
    const own = this.context.project.components.map((entry) => entry.tag);
    const tags = [...own, ...this.context.project.copied.flatMap((entry) => NamesCheck.#claimed(entry))];
    const repeated = new Set(tags.filter((tag, index) => tags.indexOf(tag) !== index));
    return [...repeated].map((tag) => new Problem(`"${tag}" is used twice.`, ProjectFile.fileName));
  }

  /** @returns {Problem[]} */
  #registrations() {
    const own = this.context.project.components.flatMap((entry) => this.#checkDefines(entry, [entry.tag]));
    const copies = this.context.project.copied.flatMap((entry) => this.#checkDefines(entry, NamesCheck.#claimed(entry)));
    return [...own, ...copies];
  }

  /**
   * @param {{ tag: string, folder: string }} entry
   * @param {string[]} allowed
   * @returns {Problem[]}
   */
  #checkDefines(entry, allowed) {
    const folder = new ComponentFolder(this.context.project, entry);
    const found = folder.codeFiles().flatMap((file) => NamesCheck.#definitions(folder, file));
    const wrong = found.filter((definition) => !allowed.includes(definition.tag));
    const missing = !found.some((definition) => definition.tag === entry.tag);
    return [
      ...wrong.map((definition) => NamesCheck.#unexpected(definition)),
      ...Problem.when(missing, `Nothing registers <${entry.tag}> with customElements.define.`, entry.folder),
    ];
  }

  /**
   * @param {{ tag: string, file: string, line: number }} definition
   * @returns {Problem}
   */
  static #unexpected(definition) {
    const subject = definition.tag ? `<${definition.tag}>` : 'a name that is not written as plain text';
    const rule = definition.tag.startsWith(NamesCheck.reserved) ? 'Never register a new w- tag.' : 'A component registers only its own tag.';
    return new Problem(`Registers ${subject}. ${rule}`, definition.file, definition.line);
  }

  /**
   * @param {ComponentFolder} folder
   * @param {string} file
   * @returns {Array<{ tag: string, file: string, line: number }>}
   */
  static #definitions(folder, file) {
    const text = new SourceText(folder.read(file));
    return [...text.withoutComments().matchAll(NamesCheck.definePattern)].map((match) => ({
      tag: match[2] || '',
      file: folder.name(file),
      line: text.lineAt(match.index),
    }));
  }
}
