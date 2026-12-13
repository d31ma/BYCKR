import { SourceCheck } from './checks/source-check.js';
import { CopyTools } from './copy-tools.js';
import { CopyWriter } from './copy-writer.js';
import { DefaultFolder } from './default-folder.js';
import { ProjectOpener } from './project-opener.js';
import { UsageError } from './usage-error.js';

export class CopyCommand {
  /** @type {string} */
  static usage = 'copy <w-name>... [--prefix <prefix>] [--folder <folder>] [--commit <sha>]';
  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {number} */
  run() {
    this.context.line.required('<w-name>');
    const project = ProjectOpener.existingOrNew(this.context);
    this.#requirePinned(project);
    const tools = new CopyTools(this.context.duvay);
    const parts = tools.plan(this.context.line.names);
    const writer = new CopyWriter(project, tools, this.#folder(project));
    const entries = writer.write(parts);
    project.save();
    this.#report(parts, entries, writer.notes);
    return 0;
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @returns {void}
   */
  #requirePinned(project) {
    const problems = new SourceCheck({ ...this.context, project }).run();
    if (problems.length > 0) throw new UsageError(`${problems.join(' ')} Pin it first with "duvay-sdk pin", or restore the pinned source.`);
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @returns {string}
   */
  #folder(project) {
    return this.context.line.options.folder || DefaultFolder.of(project, project.copied, project.components);
  }

  /**
   * @param {Array<{ tag: string, core: string[] }>} parts
   * @param {Array<{ tag: string, folder: string }>} entries
   * @param {string[]} notes
   * @returns {void}
   */
  #report(parts, entries, notes) {
    const copied = entries.map((entry) => `  <${entry.tag}> in ${entry.folder}`);
    const skipped = parts.filter((part) => !entries.some((entry) => entry.tag === part.tag)).map((part) => `  <${part.tag}> was already copied`);
    const core = [...new Set(parts.flatMap((part) => part.core))].sort();
    this.context.print([
      `Copied ${entries.length} component(s):`,
      ...copied,
      ...skipped,
      ...notes,
      ...CopyCommand.#coreLine(core),
      'Add these modules to your bundle, and remove the originals from your DuVay list:',
      ...entries.map((entry) => `  ${entry.folder}/${entry.tag}.js`),
      'A page can hold only one definition of a tag. Next: run "duvay-sdk check".',
    ].join('\n'));
  }

  /**
   * @param {string[]} core
   * @returns {string[]}
   */
  static #coreLine(core) {
    return core.length === 0 ? [] : [`They use these core tags, which still come from DuVay: ${core.map((tag) => `<${tag}>`).join(' ')}`];
  }
}
