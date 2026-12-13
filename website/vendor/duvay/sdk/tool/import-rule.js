import { ModuleImports } from './module-imports.js';

export class ImportRule {
  /** @type {import('./duvay-catalog.js').DuvayCatalog} */
  catalog;
  /** @type {Map<string, string>} */
  entries;

  /**
   * @param {import('./duvay-catalog.js').DuvayCatalog} catalog
   * @param {Map<string, string>} entries
   */
  constructor(catalog, entries) {
    this.catalog = catalog;
    this.entries = entries;
  }

  /**
   * @param {string} name
   * @returns {string}
   */
  entryOf(name) {
    return this.entries.get(name.split(/\s+/)[0]);
  }

  /**
   * @param {{ names: string[], fallback: string, path: string }} entry
   * @returns {'runtime' | 'part' | 'core' | 'unsupported'}
   */
  kind(entry) {
    if (this.#fromRuntime(entry)) return 'runtime';
    return this.#fromComponent(entry, ModuleImports.fileOf(entry.path));
  }

  /**
   * @param {{ names: string[], fallback: string, path: string }} entry
   * @returns {boolean}
   */
  #fromRuntime(entry) {
    const registry = ModuleImports.fileOf(entry.path) === 'icons.js' && entry.fallback !== '' && entry.names.length === 0;
    const named = entry.fallback === '' && entry.names.length > 0 && entry.names.every((name) => Boolean(this.entryOf(name)));
    return registry || named;
  }

  /**
   * @param {{ names: string[], fallback: string }} entry
   * @param {string} file
   * @returns {'part' | 'core' | 'unsupported'}
   */
  #fromComponent(entry, file) {
    if (this.catalog.tags(file).length === 0) return 'unsupported';
    return this.catalog.isCoreFile(file) ? ImportRule.#fromCore(entry) : 'part';
  }

  /**
   * @param {{ names: string[], fallback: string }} entry
   * @returns {'core' | 'unsupported'}
   */
  static #fromCore(entry) {
    return entry.names.length === 0 && entry.fallback === '' ? 'core' : 'unsupported';
  }
}
