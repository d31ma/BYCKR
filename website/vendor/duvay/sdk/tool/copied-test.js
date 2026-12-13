import { existsSync } from 'node:fs';
import { TemplateWriter } from './template-writer.js';

export class CopiedTest {
  /** @type {string} */
  static harness = "'../setup/component-test.js'";
  /** @type {RegExp} */
  static outside = /import\.meta|__wTags|readFileSync|from\s+['"](?!\.\.\/setup\/component-test\.js)|['"`]\/(?:src|tests)\//;
  /** @type {RegExp} */
  static axeLoad = /readFileSync\(\s*new URL\(\s*'\.\.\/\.\.\/website\/node_modules\/axe-core\/axe\.min\.js'\s*,\s*import\.meta\.url\s*\)\s*,\s*'utf8'\s*,?\s*\)/g;
  /** @type {RegExp} */
  static fileImport = /^import \{ readFileSync \} from 'node:fs';\n/m;
  /** @type {RegExp} */
  static mentioned = /<w-([a-z0-9-]+)|customElements\.get\(\s*['"]w-([a-z0-9-]+)/g;

  /** @type {import('./duvay-catalog.js').DuvayCatalog} */
  catalog;
  /** @type {Set<string>} */
  available;
  /** @type {Map<string, string>} */
  urls;

  /**
   * @param {import('./duvay-catalog.js').DuvayCatalog} catalog
   * @param {Set<string>} available
   * @param {Map<string, string>} urls
   */
  constructor(catalog, available, urls) {
    this.catalog = catalog;
    this.available = available;
    this.urls = urls;
  }

  /**
   * @param {{ file: string, tag: string }} part
   * @param {string} testing
   * @returns {{ text: string, note: string }}
   */
  for(part, testing) {
    return existsSync(this.catalog.testFile(part.file)) ? this.#fromDuvay(part, testing) : CopiedTest.#smoke(part, testing, 'DuVay has no test file for it');
  }

  /**
   * @param {{ file: string, tag: string }} part
   * @param {string} testing
   * @returns {{ text: string, note: string }}
   */
  #fromDuvay(part, testing) {
    const source = CopiedTest.#useSdkAxe(this.#pointAtCopies(this.catalog.testSource(part.file)));
    const reason = this.#unusable(source);
    return reason ? CopiedTest.#smoke(part, testing, reason) : CopiedTest.#rewrite(source, testing);
  }

  /**
   * @param {string} source
   * @returns {string}
   */
  static #useSdkAxe(source) {
    const replaced = source.replace(CopiedTest.axeLoad, 'axeSource');
    return replaced === source ? source : replaced.replace(CopiedTest.fileImport, '');
  }

  /**
   * @param {string} source
   * @returns {string}
   */
  #pointAtCopies(source) {
    return [...this.urls].reduce((text, [file, url]) => text.replaceAll(`/src/components/${file}`, () => url), source);
  }

  /**
   * @param {string} source
   * @returns {string}
   */
  #unusable(source) {
    if (CopiedTest.outside.test(source)) return 'its DuVay test needs DuVay-only test files';
    return CopiedTest.#reason(this.#missingTags(source));
  }

  /**
   * @param {string[]} missing
   * @returns {string}
   */
  static #reason(missing) {
    return missing.length === 0 ? '' : `its DuVay test also uses ${missing.join(', ')}`;
  }

  /**
   * @param {string} source
   * @returns {string[]}
   */
  #missingTags(source) {
    const tags = [...source.matchAll(CopiedTest.mentioned)].map((match) => match[1] || match[2]);
    return [...new Set(tags)].filter((tag) => this.catalog.files.has(tag) && !this.catalog.core.has(tag) && !this.available.has(`w-${tag}`)).map((tag) => `w-${tag}`);
  }

  /**
   * @param {string} source
   * @param {string} testing
   * @returns {{ text: string, note: string }}
   */
  static #rewrite(source, testing) {
    const imports = /\baxeSource\b/.test(source) ? `import { axeSource } from '${testing}';\n` : '';
    return { text: `${imports}${source.replaceAll(CopiedTest.harness, `'${testing}'`)}`, note: '' };
  }

  /**
   * @param {{ tag: string }} part
   * @param {string} testing
   * @param {string} reason
   * @returns {{ text: string, note: string }}
   */
  static #smoke(part, testing, reason) {
    const text = TemplateWriter.render('copy.test.js.tmpl', { TAG: part.tag, TESTING: testing });
    return { text, note: `${part.tag}: wrote a render and accessibility test, because ${reason}.` };
  }
}
