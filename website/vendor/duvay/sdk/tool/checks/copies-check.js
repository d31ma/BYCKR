import { Checksum } from '../checksum.js';
import { ComponentFiles } from '../component-files.js';
import { DuvayPin } from '../duvay-pin.js';
import { Problem } from '../problem.js';

export class CopiesCheck {
  /** @type {string} */
  static letter = 'f';
  /** @type {string} */
  static title = 'copied components: source known, changes noted';

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {Problem[]} */
  run() {
    const { project } = this.context;
    return project.copied.flatMap((entry) => [...CopiesCheck.#source(entry), ...CopiesCheck.changes(project, entry)]);
  }

  /**
   * @param {Record<string, any>} entry
   * @returns {Problem[]}
   */
  static #source(entry) {
    const known = DuvayPin.commitPattern.test(String(entry.source?.commit));
    return Problem.when(!known, `The source commit of ${entry.tag} is unknown.`, entry.folder);
  }

  /**
   * @param {import('../project-file.js').ProjectFile} project
   * @param {Record<string, any>} entry
   * @returns {Problem[]}
   */
  static changes(project, entry) {
    const current = Checksum.ofFiles(ComponentFiles.tracked(project, entry));
    const known = [entry.checksum, CopiesCheck.#lastNoted(entry)];
    return Problem.when(!known.includes(current), `${entry.tag} changed since it was copied or noted. Run: duvay-sdk note ${entry.tag} "why"`, entry.folder);
  }

  /**
   * @param {Record<string, any>} entry
   * @returns {string | undefined}
   */
  static #lastNoted(entry) {
    return (entry.notes || []).filter((note) => note.text).at(-1)?.checksum;
  }
}
