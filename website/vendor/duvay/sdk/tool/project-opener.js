import { existsSync } from 'node:fs';
import { ComponentName } from './component-name.js';
import { DuvayPin } from './duvay-pin.js';
import { ProjectFile } from './project-file.js';
import { UsageError } from './usage-error.js';

export class ProjectOpener {
  /**
   * @param {{ cwd: string, duvay: import('./duvay-source.js').DuvaySource }} context
   * @returns {ProjectFile}
   */
  static existing(context) {
    const folder = ProjectFile.findFolder(context.cwd);
    ProjectOpener.#demand(Boolean(folder), `No ${ProjectFile.fileName} at or above ${context.cwd}. Create one with "duvay-sdk new".`);
    return ProjectOpener.#checked(ProjectFile.load(folder), context.duvay);
  }

  /**
   * @param {{ cwd: string, duvay: import('./duvay-source.js').DuvaySource, line: import('./command-line.js').CommandLine }} context
   * @returns {ProjectFile}
   */
  static existingOrNew(context) {
    const folder = ProjectFile.findFolder(context.cwd);
    return folder ? ProjectOpener.existing(context) : ProjectOpener.#create(context);
  }

  /**
   * @param {{ cwd: string, duvay: import('./duvay-source.js').DuvaySource, line: import('./command-line.js').CommandLine }} context
   * @returns {ProjectFile}
   */
  static #create(context) {
    const prefix = context.line.options.prefix;
    ProjectOpener.#demand(ComponentName.prefixPattern.test(String(prefix)), 'A new project needs --prefix with 2 to 8 lowercase letters.');
    const project = ProjectFile.create(context.cwd, prefix, DuvayPin.of(context.duvay, context.line.options.commit));
    return ProjectOpener.#checked(project, context.duvay);
  }

  /**
   * @param {ProjectFile} project
   * @param {import('./duvay-source.js').DuvaySource} duvay
   * @returns {ProjectFile}
   */
  static #checked(project, duvay) {
    const inside = duvay.isInside(project.folder) && existsSync(duvay.runtimePath);
    ProjectOpener.#demand(inside, `Keep the DuVay source inside your project (for example vendor/duvay) and run its tool from there. It is at ${duvay.root}, outside ${project.folder}.`);
    return project;
  }

  /**
   * @param {boolean} condition
   * @param {string} message
   * @returns {void}
   */
  static #demand(condition, message) {
    if (!condition) throw new UsageError(message);
  }
}
