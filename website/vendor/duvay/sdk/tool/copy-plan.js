import { ModuleImports } from './module-imports.js';
import { UsageError } from './usage-error.js';

export class CopyPlan {
  /** @type {import('./duvay-catalog.js').DuvayCatalog} */
  catalog;
  /** @type {import('./import-rule.js').ImportRule} */
  rule;
  /** @type {Map<string, { file: string, tag: string, defines: string[], needs: string[], core: string[] }>} */
  parts = new Map();

  /**
   * @param {import('./duvay-catalog.js').DuvayCatalog} catalog
   * @param {import('./import-rule.js').ImportRule} rule
   */
  constructor(catalog, rule) {
    this.catalog = catalog;
    this.rule = rule;
  }

  /**
   * @param {string[]} requested
   * @returns {this}
   */
  add(requested) {
    requested.forEach((name) => this.#visit(this.#fileFor(name)));
    return this;
  }

  /** @returns {Array<{ file: string, tag: string, defines: string[], needs: string[], core: string[] }>} */
  list() {
    return [...this.parts.values()];
  }

  /**
   * @param {string} requested
   * @returns {string}
   */
  #fileFor(requested) {
    const tag = requested.replace(/^w-/, '');
    this.#demandCopyable(tag);
    return this.catalog.files.get(tag);
  }

  /**
   * @param {string} tag
   * @returns {void}
   */
  #demandCopyable(tag) {
    CopyPlan.#demand(this.catalog.files.has(tag), `DuVay has no component <w-${tag}>.`);
    CopyPlan.#demand(!this.catalog.core.has(tag), `<w-${tag}> is a core tag: it stays in DuVay, so use it from there.`);
  }

  /**
   * @param {boolean} condition
   * @param {string} message
   * @returns {void}
   */
  static #demand(condition, message) {
    if (!condition) throw new UsageError(message);
  }

  /**
   * @param {string} file
   * @returns {void}
   */
  #visit(file) {
    if (this.parts.has(file)) return;
    this.#refuseUnsupported(file);
    const part = this.#part(file);
    this.parts.set(file, part);
    this.#partFiles(file).forEach((other) => this.#visit(other));
  }

  /**
   * @param {string} file
   * @returns {void}
   */
  #refuseUnsupported(file) {
    const blocked = this.catalog.imports(file).filter((entry) => this.rule.kind(entry) === 'unsupported');
    CopyPlan.#demand(blocked.length === 0, `<w-${this.catalog.primaryTag(file)}> cannot be copied yet: it builds on the DuVay core (${blocked.map((entry) => entry.text).join(' ')}).`);
  }

  /**
   * @param {string} file
   * @returns {string[]}
   */
  #partFiles(file) {
    const imported = this.catalog.imports(file).filter((entry) => this.rule.kind(entry) === 'part').map((entry) => ModuleImports.fileOf(entry.path));
    const referenced = this.catalog.referencedTags(file).map((tag) => this.catalog.files.get(tag));
    return [...new Set([...imported, ...referenced])].filter((other) => other !== file && !this.catalog.isCoreFile(other));
  }

  /**
   * @param {string} file
   * @returns {string[]}
   */
  #coreTags(file) {
    const imported = this.catalog.imports(file).filter((entry) => this.rule.kind(entry) === 'core').flatMap((entry) => this.catalog.tags(ModuleImports.fileOf(entry.path)));
    const referenced = this.catalog.referencedTags(file).filter((tag) => this.catalog.core.has(tag));
    return [...new Set([...imported, ...referenced])].sort().map((tag) => `w-${tag}`);
  }

  /**
   * @param {string} file
   * @returns {{ file: string, tag: string, defines: string[], needs: string[], core: string[] }}
   */
  #part(file) {
    return {
      file,
      tag: `w-${this.catalog.primaryTag(file)}`,
      defines: this.catalog.tags(file).map((tag) => `w-${tag}`),
      needs: this.#partFiles(file).map((other) => `w-${this.catalog.primaryTag(other)}`),
      core: this.#coreTags(file),
    };
  }
}
