import { readFileSync } from 'node:fs';
import { SourceText } from './source-text.js';

export class RuntimeExports {
  /** @type {RegExp} */
  static block = /export\s*\{([^}]*)\}/g;

  /**
   * @param {string[]} paths
   * @returns {Map<string, string>}
   */
  static byName(paths) {
    return new Map(paths.flatMap((path) => RuntimeExports.#names(path).map((name) => [name, path])));
  }

  /**
   * @param {string} path
   * @returns {string[]}
   */
  static #names(path) {
    const code = new SourceText(readFileSync(path, 'utf8')).withoutComments();
    return [...code.matchAll(RuntimeExports.block)].flatMap((match) => RuntimeExports.#listed(match[1]));
  }

  /**
   * @param {string} body
   * @returns {string[]}
   */
  static #listed(body) {
    return body.split(',').map((item) => item.trim().split(/\s+as\s+/).at(-1)).filter(Boolean);
  }
}
