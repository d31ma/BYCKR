import { Checksum } from '../checksum.js';
import { GitCheckout } from '../git-checkout.js';
import { Problem } from '../problem.js';

export class SourceCheck {
  /** @type {string} */
  static letter = 'g';
  /** @type {string} */
  static title = 'DuVay source matches the pin';
  /** @type {number} */
  static listed = 5;

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {Problem[]} */
  run() {
    return [...this.#release(), ...this.#content(), ...this.#git(new GitCheckout(this.context.duvay.root))];
  }

  /** @returns {Problem[]} */
  #release() {
    const pinned = this.context.project.duvay?.release;
    const actual = this.context.duvay.release();
    return Problem.when(pinned !== actual, `The project pins DuVay ${pinned}, but the source is ${actual}.`);
  }

  /** @returns {Problem[]} */
  #content() {
    const actual = Checksum.ofSource(this.context.duvay.root);
    return Problem.when(actual !== this.context.project.duvay?.checksum, 'The DuVay source differs from the pinned one (someone edited it, or it was updated without "duvay-sdk pin").');
  }

  /**
   * @param {GitCheckout} checkout
   * @returns {Problem[]}
   */
  #git(checkout) {
    return checkout.exists() ? [...this.#commit(checkout), ...SourceCheck.#edits(checkout.changedFiles())] : [];
  }

  /**
   * @param {GitCheckout} checkout
   * @returns {Problem[]}
   */
  #commit(checkout) {
    const head = checkout.commit();
    const pinned = this.context.project.duvay?.commit;
    return Problem.when(head !== pinned, `The DuVay checkout is at ${head}, but the project pins ${pinned}.`);
  }

  /**
   * @param {string[]} changed
   * @returns {Problem[]}
   */
  static #edits(changed) {
    const sample = changed.slice(0, SourceCheck.listed).map((line) => line.trim()).join(', ');
    return Problem.when(changed.length > 0, `Files in the DuVay checkout were changed: ${sample}${SourceCheck.#more(changed.length)}`);
  }

  /**
   * @param {number} count
   * @returns {string}
   */
  static #more(count) {
    return count > SourceCheck.listed ? `, and ${count - SourceCheck.listed} more` : '';
  }
}
