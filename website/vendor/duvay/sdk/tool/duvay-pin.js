import { Checksum } from './checksum.js';
import { GitCheckout } from './git-checkout.js';
import { UsageError } from './usage-error.js';

export class DuvayPin {
  /** @type {RegExp} */
  static commitPattern = /^[0-9a-f]{40}$/;

  /**
   * @param {import('./duvay-source.js').DuvaySource} duvay
   * @param {string | undefined} given
   * @returns {{ release: string, commit: string, checksum: string }}
   */
  static of(duvay, given) {
    const commit = DuvayPin.#commit(duvay, given);
    DuvayPin.#requireCommit(commit);
    return { release: duvay.release(), commit, checksum: Checksum.ofSource(duvay.root) };
  }

  /**
   * @param {import('./duvay-source.js').DuvaySource} duvay
   * @param {string | undefined} given
   * @returns {string}
   */
  static #commit(duvay, given) {
    if (given) return given;
    return DuvayPin.#headOf(new GitCheckout(duvay.root));
  }

  /**
   * @param {GitCheckout} checkout
   * @returns {string}
   */
  static #headOf(checkout) {
    return checkout.exists() ? checkout.commit() : '';
  }

  /**
   * @param {string} commit
   * @returns {void}
   */
  static #requireCommit(commit) {
    if (DuvayPin.commitPattern.test(commit)) return;
    throw new UsageError('The DuVay source is not a git checkout, so give its commit with --commit <40 letters and digits>.');
  }
}
