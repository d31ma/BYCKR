import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export class TemplateWriter {
  /** @type {string} */
  static folder = fileURLToPath(new URL('../template/', import.meta.url));

  /**
   * @param {string} template
   * @param {Record<string, string>} values
   * @returns {string}
   */
  static render(template, values) {
    const text = readFileSync(`${TemplateWriter.folder}${template}`, 'utf8');
    return Object.entries(values).reduce((result, [name, value]) => result.replaceAll(`__${name}__`, () => value), text);
  }

  /**
   * @param {string} path
   * @param {string} text
   * @returns {void}
   */
  static save(path, text) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, 'utf8');
  }
}
