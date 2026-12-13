import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

export class Checksum {
  /** @type {string} */
  static algorithm = 'sha256';
  /** @type {string[]} */
  static skippedNames = ['node_modules', '.DS_Store'];
  /** @type {string[]} */
  static sourceFolders = ['src', 'sdk'];

  /**
   * @param {Array<string | Buffer>} parts
   * @returns {string}
   */
  static of(parts) {
    const hash = createHash(Checksum.algorithm);
    parts.forEach((part) => hash.update(part));
    return `${Checksum.algorithm}:${hash.digest('hex')}`;
  }

  /**
   * @param {string[]} paths
   * @returns {string}
   */
  static ofFiles(paths) {
    return Checksum.of(paths.flatMap((path) => [basename(path), '\0', Checksum.#contentOf(path), '\0']));
  }

  /**
   * @param {string} root
   * @returns {string}
   */
  static ofSource(root) {
    const files = Checksum.sourceFolders.flatMap((folder) => Checksum.#filesUnder(join(root, folder)));
    const names = files.map((path) => relative(root, path).split(sep).join('/')).sort();
    return Checksum.of(names.flatMap((name) => [name, '\0', Checksum.#contentOf(join(root, name)), '\0']));
  }

  /**
   * @param {string} path
   * @returns {Buffer | string}
   */
  static #contentOf(path) {
    return existsSync(path) ? readFileSync(path) : '';
  }

  /**
   * @param {string} folder
   * @returns {string[]}
   */
  static #filesUnder(folder) {
    const entries = readdirSync(folder, { withFileTypes: true });
    const kept = entries.filter((entry) => !Checksum.skippedNames.includes(entry.name));
    return kept.flatMap((entry) => Checksum.#expand(join(folder, entry.name), entry.isDirectory()));
  }

  /**
   * @param {string} path
   * @param {boolean} isFolder
   * @returns {string[]}
   */
  static #expand(path, isFolder) {
    return isFolder ? Checksum.#filesUnder(path) : [path];
  }
}
