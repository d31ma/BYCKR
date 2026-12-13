import { readFileSync } from 'node:fs';
import { ModuleImports } from './module-imports.js';
import { SourceText } from './source-text.js';

export class DuvayCatalog {
  /** @type {RegExp} */
  static rendered = /<w-([a-z0-9-]+)(?=[\s>/`$])|(?:createElement|customElements\s*\.\s*get)\(\s*['"]w-([a-z0-9-]+)['"]/g;
  /** @type {RegExp} */
  static queries = /(?:querySelector(?:All)?|closest|matches|_q|_qAll)\(\s*(['"`])((?:(?!\1).)*)\1/g;
  /** @type {RegExp} */
  static selectorTag = /(?<![.#[\w-])w-([a-z0-9-]+)/g;

  /** @type {import('./duvay-source.js').DuvaySource} */
  duvay;
  /** @type {Map<string, string>} */
  files;
  /** @type {Set<string>} */
  core;

  /** @param {import('./duvay-source.js').DuvaySource} duvay */
  constructor(duvay) {
    this.duvay = duvay;
    this.files = duvay.tagFiles();
    this.core = duvay.coreSet();
  }

  /**
   * @param {string} file
   * @returns {string[]}
   */
  tags(file) {
    return [...this.files].filter(([tag, owner]) => owner === file).map(([tag]) => tag);
  }

  /**
   * @param {string} file
   * @returns {boolean}
   */
  isCoreFile(file) {
    return this.tags(file).every((tag) => this.core.has(tag));
  }

  /**
   * @param {string} file
   * @returns {string}
   */
  primaryTag(file) {
    const stem = file.replace(/\.js$/, '');
    const tags = this.tags(file);
    return tags.includes(stem) ? stem : tags[0];
  }

  /**
   * @param {string} file
   * @returns {string}
   */
  source(file) {
    return this.duvay.readComponent(file);
  }

  /**
   * @param {string} file
   * @returns {Array<{ names: string[], fallback: string, path: string }>}
   */
  imports(file) {
    return ModuleImports.parse(new SourceText(this.source(file)).withoutComments());
  }

  /**
   * @param {string} file
   * @returns {string[]}
   */
  referencedTags(file) {
    const code = new SourceText(this.source(file)).withoutComments();
    const drawn = [...code.matchAll(DuvayCatalog.rendered)].map((match) => match[1] || match[2]);
    const looked = [...code.matchAll(DuvayCatalog.queries)].flatMap((match) => [...match[2].matchAll(DuvayCatalog.selectorTag)].map((tag) => tag[1]));
    return [...new Set([...drawn, ...looked])].filter((tag) => this.files.has(tag) && this.files.get(tag) !== file);
  }

  /**
   * @param {string} file
   * @returns {string}
   */
  testFile(file) {
    return `${this.duvay.root}/tests/components/${file.replace(/\.js$/, '')}.spec.js`;
  }

  /**
   * @param {string} file
   * @returns {string}
   */
  testSource(file) {
    return readFileSync(this.testFile(file), 'utf8');
  }
}
