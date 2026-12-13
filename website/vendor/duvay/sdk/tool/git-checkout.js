import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export class GitCheckout {
  /** @type {string} */
  folder;

  /** @param {string} folder */
  constructor(folder) {
    this.folder = folder;
  }

  /** @returns {boolean} */
  exists() {
    return existsSync(join(this.folder, '.git'));
  }

  /** @returns {string} */
  commit() {
    return this.#run(['rev-parse', 'HEAD']).trim();
  }

  /** @returns {string[]} */
  changedFiles() {
    return this.#run(['status', '--porcelain', '--untracked-files=all']).split('\n').filter(Boolean);
  }

  /**
   * @param {string[]} args
   * @returns {string}
   */
  #run(args) {
    return execFileSync('git', ['-C', this.folder, ...args], { encoding: 'utf8' });
  }
}
