import { ComponentFolder } from '../component-folder.js';
import { CssRules } from '../css-rules.js';
import { NamedColors } from '../named-colors.js';
import { Problem } from '../problem.js';

export class StylesCheck {
  /** @type {string} */
  static letter = 'd';
  /** @type {string} */
  static title = 'styles: tokens only, own selectors';
  /** @type {RegExp} */
  static hex = /#[0-9a-f]{3,8}(?![\w-])/gi;
  /** @type {RegExp} */
  static colorFunctions = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((?!\s*from\s+var\()/gi;
  /** @type {RegExp} */
  static colorProperties = /^(?:--|color$|background|border|outline|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|column-rule|text-decoration|mask|filter|scrollbar-color)/;
  /** @type {RegExp} */
  static pixels = /(?<![\w.#-])(-?(?:\d+\.?\d*|\.\d+))px(?![\w-])/gi;
  /** @type {number[]} */
  static allowedPixels = [0, 1, -1];
  /** @type {RegExp} */
  static duvayClass = /\.w-[a-z]/i;
  /** @type {RegExp} */
  static strings = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)]*\)/g;

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {Problem[]} */
  run() {
    return this.context.project.entries().flatMap((entry) => this.#entry(entry.tag, new ComponentFolder(this.context.project, entry)));
  }

  /**
   * @param {string} tag
   * @param {ComponentFolder} folder
   * @returns {Problem[]}
   */
  #entry(tag, folder) {
    return folder.files('.css').flatMap((file) => StylesCheck.#file(tag, folder.name(file), new CssRules(folder.read(file))));
  }

  /**
   * @param {string} tag
   * @param {string} file
   * @param {CssRules} css
   * @returns {Problem[]}
   */
  static #file(tag, file, css) {
    const selectors = css.rules.flatMap((rule) => StylesCheck.#selectors(tag, file, rule));
    const frames = css.keyframes.filter((frame) => !StylesCheck.#isOwnName(tag, frame.name))
      .map((frame) => new Problem(`The animation name "${frame.name}" must start with "${tag}".`, file, frame.line));
    const values = css.declarations.flatMap((declaration) => StylesCheck.#value(file, declaration));
    return [...selectors, ...frames, ...values];
  }

  /**
   * @param {string} tag
   * @param {string} name
   * @returns {boolean}
   */
  static #isOwnName(tag, name) {
    return name === tag || name.startsWith(`${tag}-`) || name.startsWith(`${tag}_`);
  }

  /**
   * @param {string} tag
   * @param {string} file
   * @param {{ selectors: string[], nested: boolean, frames: boolean, line: number }} rule
   * @returns {Problem[]}
   */
  static #selectors(tag, file, rule) {
    return rule.frames ? [] : rule.selectors.flatMap((selector) => StylesCheck.#selector(tag, file, rule, selector));
  }

  /**
   * @param {string} tag
   * @param {string} file
   * @param {{ nested: boolean, line: number }} rule
   * @param {string} selector
   * @returns {Problem[]}
   */
  static #selector(tag, file, rule, selector) {
    const duvay = StylesCheck.duvayClass.test(selector);
    const foreign = !rule.nested && !StylesCheck.#startsWithName(tag, selector);
    return [
      ...Problem.when(duvay, `"${selector}" styles a DuVay class. Never use .w- selectors.`, file),
      ...Problem.when(foreign, `"${selector}" must start with "${tag}" or ".${tag}".`, file),
    ].map((problem) => new Problem(problem.message, problem.file, rule.line));
  }

  /**
   * @param {string} tag
   * @param {string} selector
   * @returns {boolean}
   */
  static #startsWithName(tag, selector) {
    return new RegExp(`^\\.?${tag}(?:$|__|--|(?![\\w-]))`).test(selector);
  }

  /**
   * @param {string} file
   * @param {{ property: string, value: string, line: number }} declaration
   * @returns {Problem[]}
   */
  static #value(file, declaration) {
    const value = declaration.value.replace(StylesCheck.strings, '""');
    const colors = StylesCheck.#colors(declaration.property, value)
      .map((color) => new Problem(`Raw colour "${color}". Use a --w-* token.`, file, declaration.line));
    const lengths = StylesCheck.#lengths(value)
      .map((length) => new Problem(`"${length}": px is only for 1px lines. Use rem or a --w-space-* token.`, file, declaration.line));
    return [...colors, ...lengths];
  }

  /**
   * @param {string} property
   * @param {string} value
   * @returns {string[]}
   */
  static #colors(property, value) {
    const found = [...value.matchAll(StylesCheck.hex), ...value.matchAll(StylesCheck.colorFunctions)].map((match) => match[0]);
    return [...found, ...StylesCheck.#named(property, value)];
  }

  /**
   * @param {string} property
   * @param {string} value
   * @returns {string[]}
   */
  static #named(property, value) {
    return StylesCheck.colorProperties.test(property) ? NamedColors.in(value) : [];
  }

  /**
   * @param {string} value
   * @returns {string[]}
   */
  static #lengths(value) {
    return [...value.matchAll(StylesCheck.pixels)]
      .filter((match) => !StylesCheck.allowedPixels.includes(Number(match[1])))
      .map((match) => match[0]);
  }
}
