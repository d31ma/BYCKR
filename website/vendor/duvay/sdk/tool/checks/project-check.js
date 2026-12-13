import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { ComponentFiles } from '../component-files.js';
import { ComponentName } from '../component-name.js';
import { DuvayPin } from '../duvay-pin.js';
import { Problem } from '../problem.js';
import { ProjectFile } from '../project-file.js';

export class ProjectCheck {
  /** @type {string} */
  static letter = 'a';
  /** @type {string} */
  static title = 'project file, and five files per component';
  /** @type {RegExp} */
  static checksumPattern = /^sha256:[0-9a-f]{64}$/;

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {Problem[]} */
  run() {
    return [...this.#settings(), ...this.#lists(), ...this.#entries()];
  }

  /** @returns {Problem[]} */
  #settings() {
    const { prefix, duvay } = this.context.project.data;
    return [
      ...ComponentName.prefixProblems(prefix).map((message) => new Problem(message, ProjectFile.fileName)),
      ...ProjectCheck.#require(typeof duvay?.release === 'string', 'duvay.release is missing.'),
      ...ProjectCheck.#require(DuvayPin.commitPattern.test(String(duvay?.commit)), 'duvay.commit must be a full 40-character commit.'),
      ...ProjectCheck.#require(ProjectCheck.checksumPattern.test(String(duvay?.checksum)), 'duvay.checksum is missing. Run "duvay-sdk pin".'),
    ];
  }

  /** @returns {Problem[]} */
  #lists() {
    const { components, copied } = this.context.project.data;
    return [
      ...ProjectCheck.#require(Array.isArray(components), 'components must be a list.'),
      ...ProjectCheck.#require(Array.isArray(copied), 'copied must be a list.'),
    ];
  }

  /** @returns {Problem[]} */
  #entries() {
    const own = this.context.project.components.flatMap((entry) => this.#entry(entry));
    const copies = this.context.project.copied.flatMap((entry) => [...this.#entry(entry), ...ProjectCheck.#defines(entry)]);
    return [...own, ...copies];
  }

  /**
   * @param {{ tag?: string, folder?: string }} entry
   * @returns {Problem[]}
   */
  #entry(entry) {
    const shaped = typeof entry?.tag === 'string' && typeof entry?.folder === 'string';
    if (!shaped) return [new Problem(`Every component needs a tag and a folder: ${JSON.stringify(entry)}`, ProjectFile.fileName)];
    return [...this.#folder(entry), ...this.#files(entry)];
  }

  /**
   * @param {{ defines?: string[], tag: string }} entry
   * @returns {Problem[]}
   */
  static #defines(entry) {
    const listed = Array.isArray(entry.defines) && entry.defines.includes(entry.tag);
    return ProjectCheck.#require(listed, `The copied component ${entry.tag} needs "defines" listing the tags it registers.`);
  }

  /**
   * @param {{ tag: string, folder: string }} entry
   * @returns {Problem[]}
   */
  #folder(entry) {
    const target = `${resolve(this.context.project.folder, entry.folder)}${sep}`;
    const inside = target.startsWith(`${this.context.project.folder}${sep}`);
    const core = target.startsWith(`${this.context.duvay.root}${sep}`);
    return ProjectCheck.#require(inside && !core, `The folder of ${entry.tag} must be inside the project and outside the DuVay source.`);
  }

  /**
   * @param {{ tag: string, folder: string }} entry
   * @returns {Problem[]}
   */
  #files(entry) {
    return ComponentFiles.all(this.context.project, entry)
      .filter((path) => !existsSync(path))
      .map((path) => new Problem('Missing file.', path.slice(this.context.project.folder.length + 1)));
  }

  /**
   * @param {boolean} met
   * @param {string} message
   * @returns {Problem[]}
   */
  static #require(met, message) {
    return Problem.when(!met, message, ProjectFile.fileName);
  }
}
