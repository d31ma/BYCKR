import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { ComponentName } from './component-name.js';
import { ComponentFiles } from './component-files.js';
import { DefaultFolder } from './default-folder.js';
import { ModulePath } from './module-path.js';
import { ProjectOpener } from './project-opener.js';
import { TemplateWriter } from './template-writer.js';
import { UsageError } from './usage-error.js';

export class NewCommand {
  /** @type {string} */
  static usage = 'new <name> [--prefix <prefix>] [--folder <folder>] [--commit <sha>]';
  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {number} */
  run() {
    const input = this.context.line.required('<name>');
    const project = ProjectOpener.existingOrNew(this.context);
    const name = ComponentName.from(project.prefix, input);
    const entry = this.#entry(project, name);
    NewCommand.#refuse([...name.problems(), ...NewCommand.#conflicts(project, entry)]);
    this.#write(project, entry, name);
    project.data.components = [...project.components, entry];
    project.save();
    this.#report(project, entry);
    return 0;
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {ComponentName} name
   * @returns {{ tag: string, folder: string }}
   */
  #entry(project, name) {
    const base = resolve(project.folder, this.#baseFolder(project));
    const folder = relative(project.folder, join(base, name.tag)).split(sep).join('/');
    NewCommand.#requireInside(project, this.context.duvay, folder);
    return { tag: name.tag, folder };
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @returns {string}
   */
  #baseFolder(project) {
    return this.context.line.options.folder || DefaultFolder.of(project, project.components, project.copied);
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {import('./duvay-source.js').DuvaySource} duvay
   * @param {string} folder
   * @returns {void}
   */
  static #requireInside(project, duvay, folder) {
    const target = resolve(project.folder, folder);
    const outside = folder.startsWith('..') || `${target}${sep}`.startsWith(`${duvay.root}${sep}`);
    NewCommand.#refuse(outside ? [`The folder ${folder} must be inside your project and outside the DuVay source.`] : []);
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {{ tag: string, folder: string }} entry
   * @returns {string[]}
   */
  static #conflicts(project, entry) {
    const used = project.entries().some((other) => other.tag === entry.tag);
    const present = ComponentFiles.all(project, entry).filter((path) => existsSync(path));
    return [
      ...NewCommand.#problemIf(used, `The tag ${entry.tag} is already in the project file.`),
      ...NewCommand.#problemIf(present.length > 0, `These files already exist: ${present.join(', ')}.`),
    ];
  }

  /**
   * @param {boolean} condition
   * @param {string} message
   * @returns {string[]}
   */
  static #problemIf(condition, message) {
    return condition ? [message] : [];
  }

  /**
   * @param {string[]} problems
   * @returns {void}
   */
  static #refuse(problems) {
    if (problems.length > 0) throw new UsageError(problems.join(' '));
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {{ tag: string, folder: string }} entry
   * @param {ComponentName} name
   * @returns {void}
   */
  #write(project, entry, name) {
    const folder = dirname(project.fileOf(entry, 'js'));
    const values = {
      TAG: entry.tag,
      CLASS: name.className,
      RUNTIME: ModulePath.between(folder, this.context.duvay.runtimePath),
      TESTING: ModulePath.between(folder, this.context.duvay.testingPath),
      SOURCE: ModulePath.between(folder, this.context.duvay.root),
      SCRIPTS: this.#demoScripts(project, entry, folder),
    };
    ComponentFiles.extensions.forEach((extension) => TemplateWriter.save(
      project.fileOf(entry, extension),
      TemplateWriter.render(`component.${extension}.tmpl`, values),
    ));
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {{ tag: string, folder: string }} entry
   * @param {string} folder
   * @returns {string}
   */
  #demoScripts(project, entry, folder) {
    const copies = project.copied.map((copy) => ModulePath.between(folder, project.fileOf(copy, 'js')));
    const modules = [...copies, `${entry.tag}.js`, `${ModulePath.between(folder, this.context.duvay.root)}/sdk/core.js`];
    return modules.map((path) => `    <script type="module" src="${path}"></script>`).join('\n');
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {{ tag: string, folder: string }} entry
   * @returns {void}
   */
  #report(project, entry) {
    const files = ComponentFiles.all(project, entry).map((path) => `  ${relative(project.folder, path)}`);
    this.context.print([`Made <${entry.tag}>:`, ...files, 'Next: edit the files, then run "duvay-sdk check".'].join('\n'));
  }
}
