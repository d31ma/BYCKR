import { readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export class DuvaySource {
  /** @type {RegExp} */
  static definePattern = /customElements\.define\(\s*['"]w-([a-z0-9-]+)['"]/g;

  /** @type {string} */
  root;

  /** @param {string} [root] */
  constructor(root = fileURLToPath(new URL('../../', import.meta.url))) {
    this.root = root.replace(/[\\/]+$/, '');
  }

  /** @returns {string} */
  get componentsFolder() {
    return join(this.root, 'src', 'components');
  }

  /** @returns {string} */
  get runtimePath() {
    return join(this.root, 'sdk', 'runtime.js');
  }

  /** @returns {string} */
  get transitionPath() {
    return join(this.root, 'sdk', 'transition.js');
  }

  /** @returns {string[]} */
  get entryPaths() {
    return [this.runtimePath, this.transitionPath];
  }

  /** @returns {string} */
  get testingPath() {
    return join(this.root, 'sdk', 'testing.js');
  }

  /** @returns {string} */
  release() {
    return JSON.parse(readFileSync(join(this.root, 'package.json'), 'utf8')).version;
  }

  /**
   * @param {string} folder
   * @returns {boolean}
   */
  isInside(folder) {
    const path = relative(folder, this.root);
    return DuvaySource.#staysWithin(path);
  }

  /** @returns {{ core: string[], supportParts: string[] }} */
  coreTags() {
    return JSON.parse(readFileSync(join(this.root, 'sdk', 'core-tags.json'), 'utf8'));
  }

  /** @returns {Set<string>} */
  coreSet() {
    const tags = this.coreTags();
    return new Set([...tags.core, ...tags.supportParts]);
  }

  /** @returns {Map<string, string>} */
  tagFiles() {
    const map = new Map();
    this.#componentNames().forEach((file) => this.#addTags(map, file));
    return map;
  }

  /**
   * @param {string} file
   * @returns {string}
   */
  readComponent(file) {
    return readFileSync(join(this.componentsFolder, file), 'utf8');
  }

  /**
   * @param {string} file
   * @returns {string[]}
   */
  tagsDefinedIn(file) {
    return [...this.readComponent(file).matchAll(DuvaySource.definePattern)].map((match) => match[1]);
  }

  /** @returns {string[]} */
  #componentNames() {
    return readdirSync(this.componentsFolder).filter((name) => name.endsWith('.js')).sort();
  }

  /**
   * @param {Map<string, string>} map
   * @param {string} file
   * @returns {void}
   */
  #addTags(map, file) {
    this.tagsDefinedIn(file).forEach((tag) => map.set(tag, file));
  }

  /**
   * @param {string} path
   * @returns {boolean}
   */
  static #staysWithin(path) {
    return path !== '' && !path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path);
  }
}
