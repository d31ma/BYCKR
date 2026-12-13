import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { ModuleType } from '../module-type.js';
import { Problem } from '../problem.js';
import { ProjectFile } from '../project-file.js';

export class TestsCheck {
  /** @type {string} */
  static letter = 'h';
  /** @type {string} */
  static title = 'component tests';

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {Problem[]} */
  run() {
    const problems = this.#moduleProblems();
    return problems.length > 0 ? problems : this.#whenPresent();
  }

  /** @returns {Problem[]} */
  #whenPresent() {
    return this.context.project.entries().length === 0 ? [] : this.#withRunner();
  }

  /** @returns {Problem[]} */
  #moduleProblems() {
    const { project } = this.context;
    const wrong = project.entries().filter((entry) => !ModuleType.isModule(resolve(project.folder, entry.folder)));
    return Problem.when(wrong.length > 0, 'The tests need "type": "module" in your package.json (add it, then run check again).', 'package.json');
  }

  /** @returns {Problem[]} */
  #withRunner() {
    const runner = this.#find();
    return runner ? this.#execute(runner) : [new Problem('Playwright and axe-core are not installed in the project. Run: bun add -d @playwright/test axe-core && bunx playwright install chromium')];
  }

  /** @returns {string} */
  #find() {
    try {
      const find = createRequire(this.context.duvay.testingPath);
      find.resolve('axe-core/axe.min.js');
      return join(dirname(find.resolve('@playwright/test/package.json')), 'cli.js');
    } catch {
      return '';
    }
  }

  /**
   * @param {string} runner
   * @returns {Problem[]}
   */
  #execute(runner) {
    const config = join(this.context.duvay.root, 'sdk', 'testing', 'playwright.config.js');
    const environment = { ...process.env, [ProjectFile.locationVariable]: this.context.project.folder };
    const result = spawnSync(TestsCheck.#node(), [runner, 'test', '-c', config], { cwd: this.context.project.folder, env: environment, stdio: 'inherit' });
    return Problem.when(result.status !== 0, 'The component tests failed (output above).');
  }

  /** @returns {string} */
  static #node() {
    return Bun.which('node') || process.execPath;
  }
}
