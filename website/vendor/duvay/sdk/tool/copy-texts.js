import { dirname, join } from 'node:path';
import { CopiedTest } from './copied-test.js';
import { ModulePath } from './module-path.js';

export class CopyTexts {
  /** @type {string} */
  static baseFolder = '.duvay/base';

  /** @type {import('./project-file.js').ProjectFile} */
  project;
  /** @type {import('./copy-tools.js').CopyTools} */
  tools;

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {import('./copy-tools.js').CopyTools} tools
   */
  constructor(project, tools) {
    this.project = project;
    this.tools = tools;
  }

  /**
   * @param {string} file
   * @param {Record<string, any>} entry
   * @param {Array<Record<string, any>>} all
   * @returns {string}
   */
  code(file, entry, all) {
    const folder = this.#folderOf(entry);
    return this.tools.transformer.transform(file, {
      entry: (target) => ModulePath.between(folder, target),
      part: (other) => ModulePath.between(folder, this.#partPath(other, all)),
    });
  }

  /**
   * @param {{ file: string, tag: string }} part
   * @param {Record<string, any>} entry
   * @param {Array<Record<string, any>>} all
   * @returns {{ text: string, note: string }}
   */
  test(part, entry, all) {
    const available = new Set(all.flatMap((other) => other.defines));
    const urls = new Map(all.map((other) => [other.source.file.split('/').at(-1), `/${other.folder}/${other.tag}.js`]));
    const testing = ModulePath.between(this.#folderOf(entry), this.tools.duvay.testingPath);
    return new CopiedTest(this.tools.catalog, available, urls).for(part, testing);
  }

  /**
   * @param {{ tag: string }} entry
   * @param {string} extension
   * @returns {string}
   */
  basePath(entry, extension) {
    return join(this.project.folder, CopyTexts.baseFolder, entry.tag, `${entry.tag}.${extension}`);
  }

  /**
   * @param {Record<string, any>} entry
   * @returns {string}
   */
  #folderOf(entry) {
    return dirname(this.project.fileOf(entry, 'js'));
  }

  /**
   * @param {string} file
   * @param {Array<Record<string, any>>} all
   * @returns {string}
   */
  #partPath(file, all) {
    const tag = `w-${this.tools.catalog.primaryTag(file)}`;
    return this.project.fileOf(all.find((entry) => entry.defines.includes(tag)), 'js');
  }
}
