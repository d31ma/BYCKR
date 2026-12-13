/* <vy-family-strip> — the tools of one family, with the current site marked.
 *
 * Attributes:
 *   current - the id of the tool this site belongs to
 *   tools   - the tools, as a JSON list of { id, name, summary, href }
 *
 * Properties:
 *   tools - the same tools, as an array. A page framework sets this one.
 */
import { WElement, wParseRecords, wRecordValue } from '../../vendor/duvay/sdk/runtime.js';

class VyFamilyStrip extends WElement {
  /** @type {string[]} */
  static attrs = ['current', 'tools'];

  /** @type {string} */
  static currentLabel = ' (this site)';

  /** @returns {Array<Record<string, string>>} */
  get tools() {
    return wParseRecords(this._dataAttr('tools', ''));
  }

  /** @param {Array<Record<string, string>> | string | null} value @returns {void} */
  set tools(value) {
    this._setData('tools', value);
  }

  /** @returns {string} */
  _template() {
    const items = this.tools.map((tool) => `<li class="vy-family-strip__item">${this.#card(tool)}</li>`);
    return `<ul class="vy-family-strip">${items.join('')}</ul>`;
  }

  /** @param {Record<string, string>} tool @returns {string} */
  #card(tool) {
    if (this.#isCurrent(tool)) return this.#currentCard(tool);
    return this.#linkCard(tool);
  }

  /** @param {Record<string, string>} tool @returns {boolean} */
  #isCurrent(tool) {
    return wRecordValue(tool, 'id') === this._attr('current', '');
  }

  /** @param {Record<string, string>} tool @returns {string} */
  #currentCard(tool) {
    const name = wRecordValue(tool, 'name') + VyFamilyStrip.currentLabel;
    return `<span class="w-card w-card--variant-outlined w-card--rounded-lg vy-family-strip__tool" aria-current="true">${this.#text(name, tool)}</span>`;
  }

  /** @param {Record<string, string>} tool @returns {string} */
  #linkCard(tool) {
    const href = this._esc(wRecordValue(tool, 'href'));
    return `<a class="w-card w-card--link w-card--rounded-lg vy-family-strip__tool" href="${href}">${this.#text(wRecordValue(tool, 'name'), tool)}</a>`;
  }

  /** @param {string} name @param {Record<string, string>} tool @returns {string} */
  #text(name, tool) {
    const summary = this._esc(wRecordValue(tool, 'summary'));
    return `<b class="vy-family-strip__name">${this._esc(name)}</b><span class="vy-family-strip__summary">${summary}</span>`;
  }
}

customElements.define('vy-family-strip', VyFamilyStrip);
