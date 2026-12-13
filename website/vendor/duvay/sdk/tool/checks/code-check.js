import { existsSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { ComponentFolder } from '../component-folder.js';
import { Problem } from '../problem.js';
import { SourceText } from '../source-text.js';

export class CodeCheck {
  /** @type {string} */
  static letter = 'c';
  /** @type {string} */
  static title = 'banned calls and imports';
  /** @type {Array<{ pattern: RegExp, message: string }>} */
  static banned = [
    { pattern: /(?<![\w$.])eval\s*\(|\b(?:window|globalThis|self)\s*\.\s*eval\b/g, message: 'eval is not allowed.' },
    { pattern: /\bnew\s+Function\b|(?<![\w$.])Function\s*\(/g, message: 'new Function is not allowed.' },
    { pattern: /\bdocument\s*\.\s*write(?:ln)?\s*\(/g, message: 'document.write is not allowed.' },
    { pattern: /\battachShadow\s*\(|\.\s*shadowRoot\b/g, message: 'Light DOM only: no Shadow DOM.' },
    { pattern: /(?<![\w$.])fetch\s*\(|\b(?:window|globalThis|self)\s*\.\s*fetch\b|\b(?:XMLHttpRequest|WebSocket|EventSource)\b|\bsendBeacon\s*\(/g, message: 'No network calls: pass data in as attributes or properties.' },
    { pattern: /\bWElement\s*\.\s*prototype\b|\bWElement\s*(?:\.\s*[\w$]+\s*)+=(?![=>])|\b(?:window|globalThis)\s*\.\s*(?:WElement|WIcons|WTransition)\s*=(?![=>])/g, message: 'Do not change WElement or the DuVay globals.' },
    { pattern: /\bcustomElements\s*\.\s*get\s*\([^)]*\)\s*(?:\.\s*[\w$]+\s*)+=(?![=>])|\bObject\s*\.\s*(?:assign|defineProperty|defineProperties)\s*\(\s*(?:WElement|customElements)\b/g, message: 'Do not change DuVay classes from outside.' },
    { pattern: /\bimport\s*\(\s*(?!['"`\s])/g, message: 'A dynamic import needs a plain text path.' },
  ];
  /** @type {RegExp} */
  static duvayNames = /^(?:duvay\b|@d31ma\/)/;
  /** @type {RegExp} */
  static remote = /^(?:https?:)?\/\//;

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {Problem[]} */
  run() {
    return this.context.project.entries().flatMap((entry) => this.#entry(new ComponentFolder(this.context.project, entry)));
  }

  /**
   * @param {ComponentFolder} folder
   * @returns {Problem[]}
   */
  #entry(folder) {
    const code = folder.codeFiles().flatMap((file) => [...this.#calls(folder, file), ...this.#imports(folder, file, this.context.duvay.entryPaths)]);
    const allowed = [...this.context.duvay.entryPaths, this.context.duvay.testingPath];
    const tests = folder.files('.test.js').flatMap((file) => this.#imports(folder, file, allowed));
    return [...code, ...tests];
  }

  /**
   * @param {ComponentFolder} folder
   * @param {string} file
   * @returns {Problem[]}
   */
  #calls(folder, file) {
    const text = new SourceText(folder.read(file));
    const code = text.codeOnly();
    return CodeCheck.banned.flatMap(({ pattern, message }) => [...code.matchAll(pattern)]
      .map((match) => new Problem(message, folder.name(file), text.lineAt(match.index))));
  }

  /**
   * @param {ComponentFolder} folder
   * @param {string} file
   * @param {string[]} allowed
   * @returns {Problem[]}
   */
  #imports(folder, file, allowed) {
    const scanned = CodeCheck.#scan(folder.read(file));
    if (!scanned) return [new Problem('The file cannot be read as JavaScript (syntax error).', folder.name(file))];
    return scanned
      .map((path) => this.#importProblem(file, path, allowed))
      .filter(Boolean)
      .map((message) => new Problem(message, folder.name(file)));
  }

  /**
   * @param {string} code
   * @returns {string[] | null}
   */
  static #scan(code) {
    try {
      return new Bun.Transpiler({ loader: 'js' }).scanImports(code).map((entry) => entry.path);
    } catch {
      return null;
    }
  }

  /**
   * @param {string} file
   * @param {string} path
   * @param {string[]} allowed
   * @returns {string}
   */
  #importProblem(file, path, allowed) {
    if (CodeCheck.remote.test(path)) return `Imports from the network: ${path}`;
    if (path.startsWith('.') || path.startsWith('/')) return this.#localProblem(this.#target(file, path), path, allowed);
    return CodeCheck.#bareProblem(path);
  }

  /**
   * @param {string} file
   * @param {string} path
   * @returns {string}
   */
  #target(file, path) {
    return path.startsWith('/') ? resolve(this.context.project.folder, `.${path}`) : resolve(dirname(file), path);
  }

  /**
   * @param {string} target
   * @param {string} path
   * @param {string[]} allowed
   * @returns {string}
   */
  #localProblem(target, path, allowed) {
    if (target.startsWith(`${this.context.duvay.root}${sep}`)) return CodeCheck.#duvayProblem(allowed.includes(target), path);
    return this.#projectProblem(target, path);
  }

  /**
   * @param {boolean} permitted
   * @param {string} path
   * @returns {string}
   */
  static #duvayProblem(permitted, path) {
    return permitted ? '' : `Imports DuVay files outside the public runtime: ${path}`;
  }

  /**
   * @param {string} target
   * @param {string} path
   * @returns {string}
   */
  #projectProblem(target, path) {
    const inside = target.startsWith(`${this.context.project.folder}${sep}`);
    if (!inside) return `Imports a file outside the project: ${path}`;
    return existsSync(target) ? '' : `Imports a file that does not exist: ${path}`;
  }

  /**
   * @param {string} path
   * @returns {string}
   */
  static #bareProblem(path) {
    return CodeCheck.duvayNames.test(path) ? `Imports DuVay files outside the public runtime: ${path}` : '';
  }
}
