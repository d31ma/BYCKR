import { basename, posix } from 'node:path';

export class DefaultFolder {
  /** @type {string} */
  static fallback = 'ui';

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {Array<{ folder: string }>} first
   * @param {Array<{ folder: string }>} second
   * @returns {string}
   */
  static of(project, first, second) {
    const parents = [...first, ...second].map((entry) => posix.dirname(entry.folder));
    return [...parents, DefaultFolder.#named(project.folder)][0];
  }

  /**
   * @param {string} folder
   * @returns {string}
   */
  static #named(folder) {
    return basename(folder) === DefaultFolder.fallback ? '.' : DefaultFolder.fallback;
  }
}
