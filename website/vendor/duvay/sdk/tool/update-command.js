import { CopiesCheck } from './checks/copies-check.js';
import { SourceCheck } from './checks/source-check.js';
import { CopyTools } from './copy-tools.js';
import { CopyUpdater } from './copy-updater.js';
import { ProjectOpener } from './project-opener.js';
import { UsageError } from './usage-error.js';

export class UpdateCommand {
  /** @type {string} */
  static usage = 'update [<w-name>...]';
  /** @type {Record<string, string>} */
  static messages = {
    updated: 'updated; read the changes, then run "duvay-sdk check"',
    conflict: 'has conflicts: fix the marked lines, then run "duvay-sdk note <tag> \\"merged DuVay changes\\""',
    removed: 'DuVay no longer has it; your copy stays as it is',
  };

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {number} */
  run() {
    const project = ProjectOpener.existing(this.context);
    const entries = this.#entries(project);
    this.#requireReady(project, entries);
    const updater = new CopyUpdater(project, new CopyTools(this.context.duvay));
    const results = updater.plan(entries).map((planned) => updater.apply(planned));
    project.save();
    this.#report(results);
    return Number(results.some((result) => result.state === 'conflict'));
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @returns {Array<Record<string, any>>}
   */
  #entries(project) {
    const names = this.context.line.names;
    return names.length === 0 ? project.copied : names.map((name) => UpdateCommand.#entry(project, name));
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {string} name
   * @returns {Record<string, any>}
   */
  static #entry(project, name) {
    const found = project.copied.find((entry) => entry.tag === name || entry.defines.includes(name));
    if (found) return found;
    throw new UsageError(`<${name}> is not a copied component of this project.`);
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {Array<Record<string, any>>} entries
   * @returns {void}
   */
  #requireReady(project, entries) {
    const source = new SourceCheck({ ...this.context, project }).run();
    const unnoted = entries.flatMap((entry) => CopiesCheck.changes(project, entry));
    UpdateCommand.#refuse(source, 'Pin the DuVay source first with "duvay-sdk pin".');
    UpdateCommand.#refuse(unnoted, 'Note your own changes first with "duvay-sdk note".');
  }

  /**
   * @param {Array<{ message: string }>} problems
   * @param {string} advice
   * @returns {void}
   */
  static #refuse(problems, advice) {
    if (problems.length > 0) throw new UsageError(`${problems.map((problem) => problem.message).join(' ')} ${advice}`);
  }

  /**
   * @param {Array<{ tag: string, state: string }>} results
   * @returns {void}
   */
  #report(results) {
    const lines = results.map((result) => `  <${result.tag}>: ${UpdateCommand.messages[result.state]}`);
    this.context.print(['Updated copies from the pinned DuVay source:', ...lines].join('\n'));
  }
}
