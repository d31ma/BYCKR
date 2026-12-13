import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

export class ModuleType {
  /** @type {string} */
  static fileName = 'package.json';

  /**
   * @param {string} folder
   * @returns {boolean}
   */
  static isModule(folder) {
    return ModuleType.#typeOf(ModuleType.#nearest(ModuleType.#selfAndParents(resolve(folder)))) === 'module';
  }

  /**
   * @param {string} folder
   * @returns {string[]}
   */
  static #selfAndParents(folder) {
    return folder.split(sep).map((part, index) => resolve(folder, '../'.repeat(index)));
  }

  /**
   * @param {string[]} folders
   * @returns {string | undefined}
   */
  static #nearest(folders) {
    return folders.map((folder) => join(folder, ModuleType.fileName)).find((path) => existsSync(path));
  }

  /**
   * @param {string | undefined} path
   * @returns {string}
   */
  static #typeOf(path) {
    return path ? JSON.parse(readFileSync(path, 'utf8')).type : '';
  }
}
