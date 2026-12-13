import { CodeCheck } from './checks/code-check.js';
import { CopiesCheck } from './checks/copies-check.js';
import { NamesCheck } from './checks/names-check.js';
import { ProjectCheck } from './checks/project-check.js';
import { SourceCheck } from './checks/source-check.js';
import { SpecCheck } from './checks/spec-check.js';
import { StylesCheck } from './checks/styles-check.js';
import { TestsCheck } from './checks/tests-check.js';
import { Problem } from './problem.js';
import { ProjectFile } from './project-file.js';
import { ProjectOpener } from './project-opener.js';

export class CheckCommand {
  /** @type {string} */
  static usage = 'check [--no-tests]';
  /** @type {any[]} */
  static checks = [ProjectCheck, NamesCheck, CodeCheck, StylesCheck, SpecCheck, CopiesCheck, SourceCheck];

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {number} */
  run() {
    const opened = this.#open();
    return opened.project ? this.#checkAll({ ...this.context, project: opened.project }) : this.#unreadable(opened.error);
  }

  /** @returns {{ project?: import('./project-file.js').ProjectFile, error?: string }} */
  #open() {
    try {
      return { project: ProjectOpener.existing(this.context) };
    } catch (error) {
      return CheckCommand.#openFailure(error);
    }
  }

  /**
   * @param {Error} error
   * @returns {{ error: string }}
   */
  static #openFailure(error) {
    if (!(error instanceof SyntaxError)) throw error;
    return { error: error.message };
  }

  /**
   * @param {string} error
   * @returns {number}
   */
  #unreadable(error) {
    this.#report(ProjectCheck, [new Problem(`The project file is not valid JSON: ${error}`, ProjectFile.fileName)]);
    this.context.print('duvay-sdk check: FAIL (a); the other checks were not run');
    return 1;
  }

  /**
   * @param {Record<string, any>} context
   * @returns {number}
   */
  #checkAll(context) {
    const results = CheckCommand.checks.map((Check) => this.#runOne(Check, context));
    return this.#summarize([...results, this.#tests(context, results[0])]);
  }

  /**
   * @param {any} Check
   * @param {Record<string, any>} context
   * @returns {{ letter: string, title: string, problems: Problem[], skipped: string }}
   */
  #runOne(Check, context) {
    const problems = CheckCommand.#safely(Check, context);
    this.#report(Check, problems);
    return { letter: Check.letter, title: Check.title, problems, skipped: '' };
  }

  /**
   * @param {Record<string, any>} context
   * @param {{ problems: Problem[] }} files
   * @returns {{ letter: string, title: string, problems: Problem[], skipped: string }}
   */
  #tests(context, files) {
    const reason = this.#skipReason(files.problems.length > 0);
    return reason ? this.#skip(TestsCheck, reason) : this.#runOne(TestsCheck, context);
  }

  /**
   * @param {boolean} filesBroken
   * @returns {string}
   */
  #skipReason(filesBroken) {
    if (this.context.line.options['no-tests']) return 'skipped (--no-tests)';
    return filesBroken ? 'skipped (fix check a first)' : '';
  }

  /**
   * @param {any} Check
   * @param {string} reason
   * @returns {{ letter: string, title: string, problems: Problem[], skipped: string }}
   */
  #skip(Check, reason) {
    this.context.print(`${Check.letter}  ${Check.title}: ${reason}`);
    return { letter: Check.letter, title: Check.title, problems: [], skipped: reason };
  }

  /**
   * @param {any} Check
   * @param {Record<string, any>} context
   * @returns {Problem[]}
   */
  static #safely(Check, context) {
    try {
      return new Check(context).run();
    } catch (error) {
      return [new Problem(`The check could not run: ${error.message}`)];
    }
  }

  /**
   * @param {any} Check
   * @param {Problem[]} problems
   * @returns {void}
   */
  #report(Check, problems) {
    const state = problems.length === 0 ? 'ok' : 'FAIL';
    this.context.print([`${Check.letter}  ${Check.title}: ${state}`, ...problems.map((problem) => `     ${problem}`)].join('\n'));
  }

  /**
   * @param {Array<{ letter: string, problems: Problem[], skipped: string }>} results
   * @returns {number}
   */
  #summarize(results) {
    const failed = results.filter((result) => result.problems.length > 0).map((result) => result.letter);
    this.context.print(CheckCommand.#verdict(failed, results.filter((result) => result.skipped)));
    return Number(failed.length > 0);
  }

  /**
   * @param {string[]} failed
   * @param {Array<{ letter: string }>} skipped
   * @returns {string}
   */
  static #verdict(failed, skipped) {
    const notRun = skipped.map((result) => ` (check ${result.letter} was not run)`).join('');
    return failed.length > 0 ? `duvay-sdk check: FAIL (${failed.join(', ')})${notRun}` : `duvay-sdk check: PASS${notRun}`;
  }
}
