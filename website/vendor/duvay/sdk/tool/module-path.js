import { relative, sep } from 'node:path';

export class ModulePath {
  /**
   * @param {string} folder
   * @param {string} target
   * @returns {string}
   */
  static between(folder, target) {
    const path = relative(folder, target).split(sep).join('/');
    return ModulePath.#explicit(path);
  }

  /**
   * @param {string} path
   * @returns {string}
   */
  static #explicit(path) {
    return path.startsWith('.') ? path : `./${path}`;
  }
}
