import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

export class ProjectFile {
  /** @type {string} */
  static fileName = 'duvay.project.json';
  /** @type {string} */
  static locationVariable = 'DUVAY_SDK_PROJECT';
  /** @type {number} */
  static indent = 2;

  /** @type {string} */
  folder;
  /** @type {Record<string, any>} */
  data;

  /**
   * @param {string} folder
   * @param {Record<string, any>} data
   */
  constructor(folder, data) {
    this.folder = folder;
    this.data = data;
  }

  /**
   * @param {string} start
   * @returns {string | undefined}
   */
  static findFolder(start) {
    return ProjectFile.#firstWithProjectFile(ProjectFile.#selfAndParents(resolve(start)));
  }

  /**
   * @param {string} folder
   * @returns {ProjectFile}
   */
  static load(folder) {
    const text = readFileSync(join(folder, ProjectFile.fileName), 'utf8');
    return new ProjectFile(folder, JSON.parse(text));
  }

  /** @returns {ProjectFile} */
  static locate() {
    const start = ProjectFile.#startFolder();
    return ProjectFile.load(ProjectFile.#requireFolder(start));
  }

  /**
   * @param {string} folder
   * @param {string} prefix
   * @param {Record<string, string>} duvay
   * @returns {ProjectFile}
   */
  static create(folder, prefix, duvay) {
    return new ProjectFile(folder, { prefix, duvay, components: [], copied: [] });
  }

  /** @returns {string} */
  get path() {
    return join(this.folder, ProjectFile.fileName);
  }

  /** @returns {string} */
  get prefix() {
    return this.data.prefix;
  }

  /** @returns {Record<string, string>} */
  get duvay() {
    return this.data.duvay;
  }

  /** @returns {Array<Record<string, any>>} */
  get components() {
    return ProjectFile.#list(this.data.components);
  }

  /** @returns {Array<Record<string, any>>} */
  get copied() {
    return ProjectFile.#list(this.data.copied);
  }

  /** @returns {Array<Record<string, any>>} */
  entries() {
    return [...this.components, ...this.copied];
  }

  /**
   * @param {{ tag: string, folder: string }} entry
   * @param {string} extension
   * @returns {string}
   */
  fileOf(entry, extension) {
    return resolve(this.folder, entry.folder, `${entry.tag}.${extension}`);
  }

  /**
   * @param {string} tag
   * @returns {Record<string, any> | undefined}
   */
  copiedEntry(tag) {
    return this.copied.find((entry) => entry.tag === tag);
  }

  /** @returns {void} */
  save() {
    writeFileSync(this.path, `${JSON.stringify(this.data, null, ProjectFile.indent)}\n`, 'utf8');
  }

  /**
   * @param {unknown} value
   * @returns {any[]}
   */
  static #list(value) {
    return Array.isArray(value) ? value : [];
  }

  /** @returns {string} */
  static #startFolder() {
    return process.env[ProjectFile.locationVariable] || process.cwd();
  }

  /**
   * @param {string} start
   * @returns {string}
   */
  static #requireFolder(start) {
    const found = ProjectFile.findFolder(start);
    if (found) return found;
    throw new Error(`No ${ProjectFile.fileName} at or above ${start}. Run "duvay-sdk new <name> --prefix <prefix>" in your project first.`);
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
  static #firstWithProjectFile(folders) {
    return folders.find((folder) => existsSync(join(folder, ProjectFile.fileName)));
  }
}
