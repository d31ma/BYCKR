import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

export class AccessibilityScan {
  /** @type {string[]} */
  static themes = ['light', 'dark'];
  /** @type {string[]} */
  static rules = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
  /** @type {string} */
  static stillStyle = '*, *::before, *::after { transition: none !important; animation: none !important; }';

  /**
   * @param {any} page
   * @param {{ ignore?: string[], themes?: string[] }} [options]
   * @returns {Promise<Array<Record<string, unknown>>>}
   */
  static async run(page, options = {}) {
    await AccessibilityScan.#load(page);
    const before = await page.evaluate(() => document.documentElement.getAttribute('w-theme'));
    const found = await AccessibilityScan.#scanThemes(page, { themes: AccessibilityScan.themes, ...options });
    await AccessibilityScan.#setTheme(page, before);
    return AccessibilityScan.#without(found, AccessibilityScan.#ignored(options));
  }

  /**
   * @param {Array<Record<string, unknown>>} found
   * @param {string[]} ignored
   * @returns {Array<Record<string, unknown>>}
   */
  static #without(found, ignored) {
    return found.filter((problem) => !ignored.includes(problem.id));
  }

  /**
   * @param {any} page
   * @returns {Promise<void>}
   */
  static async #load(page) {
    const loaded = await page.evaluate(() => Boolean(window.axe));
    if (!loaded) await page.addScriptTag({ content: AccessibilityScan.source() });
    await page.addStyleTag({ content: AccessibilityScan.stillStyle });
  }

  /** @returns {string} */
  static source() {
    return readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  }

  /**
   * @param {{ ignore?: string[] }} options
   * @returns {string[]}
   */
  static #ignored(options) {
    return options.ignore || [];
  }

  /**
   * @param {any} page
   * @param {{ themes: string[] }} options
   * @returns {Promise<Array<Record<string, unknown>>>}
   */
  static async #scanThemes(page, options) {
    const found = [];
    for (const theme of options.themes) found.push(...await AccessibilityScan.#scanTheme(page, theme));
    return found;
  }

  /**
   * @param {any} page
   * @param {string} theme
   * @returns {Promise<Array<Record<string, unknown>>>}
   */
  static async #scanTheme(page, theme) {
    await AccessibilityScan.#setTheme(page, theme);
    const violations = await page.evaluate(
      async (rules) => (await window.axe.run('#root', { runOnly: { type: 'tag', values: rules } })).violations,
      AccessibilityScan.rules,
    );
    return violations.map((violation) => AccessibilityScan.#summary(theme, violation));
  }

  /**
   * @param {string} theme
   * @param {Record<string, any>} violation
   * @returns {Record<string, unknown>}
   */
  static #summary(theme, violation) {
    const targets = violation.nodes.map((node) => node.target.join(' '));
    return { theme, id: violation.id, impact: violation.impact, help: violation.help, targets };
  }

  /**
   * @param {any} page
   * @param {string | null} theme
   * @returns {Promise<void>}
   */
  static #setTheme(page, theme) {
    return page.evaluate((value) => document.documentElement.setAttribute('w-theme', value ?? 'auto'), theme);
  }
}
