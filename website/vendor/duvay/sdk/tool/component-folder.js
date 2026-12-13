import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export class ComponentFolder {
  /** @type {import('./project-file.js').ProjectFile} */
  project;
  /** @type {{ tag: string, folder: string }} */
  entry;

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {{ tag: string, folder: string }} entry
   */
  constructor(project, entry) {
    this.project = project;
    this.entry = entry;
  }

  /** @returns {string} */
  get path() {
    return resolve(this.project.folder, this.entry.folder);
  }

  /**
   * @param {string} suffix
   * @returns {string[]}
   */
  files(suffix) {
    return ComponentFolder.#walk(this.path).filter((file) => file.endsWith(suffix));
  }

  /** @returns {string[]} */
  codeFiles() {
    return this.files('.js').filter((file) => !file.endsWith('.test.js'));
  }

  /**
   * @param {string} file
   * @returns {string}
   */
  name(file) {
    return relative(this.project.folder, file);
  }

  /**
   * @param {string} file
   * @returns {string}
   */
  read(file) {
    return readFileSync(file, 'utf8');
  }

  /**
   * @param {string} folder
   * @returns {string[]}
   */
  static #walk(folder) {
    return ComponentFolder.#entries(folder).flatMap((entry) => ComponentFolder.#expand(join(folder, entry.name), entry));
  }

  /**
   * @param {string} folder
   * @returns {import('node:fs').Dirent[]}
   */
  static #entries(folder) {
    return existsSync(folder) ? readdirSync(folder, { withFileTypes: true }) : [];
  }

  /**
   * @param {string} path
   * @param {import('node:fs').Dirent} entry
   * @returns {string[]}
   */
  static #expand(path, entry) {
    return entry.isDirectory() ? ComponentFolder.#walk(path) : [path];
  }
}
