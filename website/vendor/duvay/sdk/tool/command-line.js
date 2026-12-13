import { UsageError } from './usage-error.js';

export class CommandLine {
  /** @type {string[]} */
  static valueOptions = ['prefix', 'folder', 'commit'];
  /** @type {string[]} */
  static switchOptions = ['no-tests', 'help'];

  /** @type {string} */
  command;
  /** @type {string[]} */
  names = [];
  /** @type {Record<string, string | boolean>} */
  options = {};

  /** @param {string[]} args */
  constructor(args) {
    this.command = args[0] || '';
    this.#read(args.slice(1));
  }

  /**
   * @param {string} name
   * @returns {string}
   */
  required(name) {
    this.#demand(this.names.length > 0, `Missing ${name}.`);
    return this.names[0];
  }

  /**
   * @param {string[]} args
   * @returns {void}
   */
  #read(args) {
    for (let index = 0; index < args.length; index += 1) index += this.#readOne(args[index], args[index + 1]);
  }

  /**
   * @param {string} word
   * @param {string | undefined} next
   * @returns {number}
   */
  #readOne(word, next) {
    if (!word.startsWith('--')) return this.#name(word);
    return this.#option(word.slice('--'.length), next);
  }

  /**
   * @param {string} word
   * @returns {number}
   */
  #name(word) {
    this.names.push(word);
    return 0;
  }

  /**
   * @param {string} option
   * @param {string | undefined} next
   * @returns {number}
   */
  #option(option, next) {
    if (CommandLine.switchOptions.includes(option)) return this.#set(option, true, 0);
    this.#demand(CommandLine.valueOptions.includes(option) && next !== undefined, `Unknown or incomplete option --${option}.`);
    return this.#set(option, next, 1);
  }

  /**
   * @param {string} option
   * @param {string | boolean} value
   * @param {number} used
   * @returns {number}
   */
  #set(option, value, used) {
    this.options[option] = value;
    return used;
  }

  /**
   * @param {boolean} condition
   * @param {string} message
   * @returns {void}
   */
  #demand(condition, message) {
    if (!condition) throw new UsageError(message);
  }
}
