import { ComponentHeader } from './component-header.js';
import { SourceText } from './source-text.js';

export class SpecWriter {
  /** @type {string[]} */
  static elements = ['a', 'article', 'aside', 'audio', 'button', 'canvas', 'caption', 'code', 'details', 'dialog', 'div', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'img', 'input', 'kbd', 'label', 'legend', 'li', 'main', 'mark', 'meter', 'nav', 'ol', 'option', 'output', 'p', 'progress', 'section', 'select', 'small', 'span', 'strong', 'summary', 'svg', 'table', 'tbody', 'td', 'textarea', 'th', 'thead', 'time', 'tr', 'ul', 'video'];
  /** @type {RegExp} */
  static emitted = /_emit\(\s*['"]([^'"]+)['"]/g;
  /** @type {string} */
  static unknown = 'not described by DuVay; see the code and the copied tests';

  /**
   * @param {{ tag: string, attributes: string[], sources: string[], code: string, from: string }} details
   * @returns {string}
   */
  static write(details) {
    const header = new ComponentHeader(details.sources[0], details.tag);
    return [
      `# ${details.tag}`,
      `Purpose: ${SpecWriter.#clean(header.purpose()) || 'a DuVay component, copied into this project'}`,
      `HTML inside: ${SpecWriter.#html(details.code)}`,
      `Attributes: ${SpecWriter.#attributes(details)}`,
      `Events: ${SpecWriter.#events(header, details.code)}`,
      `Slots: ${SpecWriter.#slots(header, details.code)}`,
      `States: ${SpecWriter.unknown}`,
      `Keyboard: ${SpecWriter.unknown}`,
      `Accessibility: ${SpecWriter.unknown}`,
      'Tokens: set by duvay.css (this copy has no styles of its own)',
      `Copied from: ${details.from}`,
      '',
    ].join('\n');
  }

  /**
   * @param {string} text
   * @returns {string}
   */
  static #clean(text) {
    return text.replace(/\(/g, '[').replace(/\)/g, ']').replace(/;/g, ',').replace(/\s+/g, ' ').trim();
  }

  /**
   * @param {string} code
   * @returns {string}
   */
  static #html(code) {
    const found = [...new SourceText(code).withoutComments().matchAll(/<([a-z][a-z0-9]*)(?=[\s>/])/g)].map((match) => match[1]);
    const names = [...new Set(found)].filter((name) => SpecWriter.elements.includes(name));
    return names.map((name) => `<${name}>`).join(', ') || 'none of its own';
  }

  /**
   * @param {{ attributes: string[], sources: string[], tag: string }} details
   * @returns {string}
   */
  static #attributes(details) {
    const notes = new Map(details.sources.toReversed().flatMap((source) => [...new ComponentHeader(source, details.tag).attributes()]));
    return details.attributes.map((name) => SpecWriter.#entry(name, notes.get(name))).join('; ') || 'none';
  }

  /**
   * @param {string} name
   * @param {string | undefined} note
   * @returns {string}
   */
  static #entry(name, note) {
    return note ? `${name} (${SpecWriter.#clean(note)})` : name;
  }

  /**
   * @param {ComponentHeader} header
   * @param {string} code
   * @returns {string}
   */
  static #events(header, code) {
    const listed = header.section('Events').map((line) => line.trim()).join('; ');
    const emitted = [...new Set([...code.matchAll(SpecWriter.emitted)].map((match) => match[1]))].join(', ');
    return listed || emitted || 'none';
  }

  /**
   * @param {ComponentHeader} header
   * @param {string} code
   * @returns {string}
   */
  static #slots(header, code) {
    const listed = header.section('Slots').map((line) => line.trim()).join('; ');
    const named = [...new Set([...code.matchAll(/<slot(?:\s+name="([a-z0-9-]+)")?/g)].map((match) => match[1] || 'default'))].join(', ');
    return listed || named || 'none';
  }
}
