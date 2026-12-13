import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { ComponentLoader } from '../component-loader.js';
import { Problem } from '../problem.js';
import { SpecFile } from '../spec-file.js';

export class SpecCheck {
  /** @type {string} */
  static letter = 'e';
  /** @type {string} */
  static title = 'spec file lists the same attributes as the code';

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {Problem[]} */
  run() {
    const { project } = this.context;
    const entries = project.entries().filter((entry) => existsSync(project.fileOf(entry, 'js')));
    const loaded = ComponentLoader.load(entries.map((entry) => project.fileOf(entry, 'js')));
    const broken = Object.entries(loaded.errors).map(([file, message]) => new Problem(`Cannot load it to read its attributes: ${message}`, relative(project.folder, file)));
    return [...broken, ...entries.flatMap((entry) => this.#compare(entry, loaded.tags[entry.tag]))];
  }

  /**
   * @param {{ tag: string, folder: string }} entry
   * @param {string[] | undefined} code
   * @returns {Problem[]}
   */
  #compare(entry, code) {
    const file = this.context.project.fileOf(entry, 'spec.md');
    if (!code || !existsSync(file)) return [];
    return SpecCheck.#differences(SpecFile.attributes(readFileSync(file, 'utf8')), code, relative(this.context.project.folder, file));
  }

  /**
   * @param {string[] | null} spec
   * @param {string[]} code
   * @param {string} file
   * @returns {Problem[]}
   */
  static #differences(spec, code, file) {
    if (spec === null) return [new Problem('No "Attributes:" line.', file)];
    const missing = code.filter((name) => !spec.includes(name));
    const extra = spec.filter((name) => !code.includes(name));
    return [
      ...Problem.when(missing.length > 0, `The code has attributes the spec does not list: ${missing.join(', ')}.`, file),
      ...Problem.when(extra.length > 0, `The spec lists attributes the code does not have: ${extra.join(', ')}.`, file),
    ];
  }
}
