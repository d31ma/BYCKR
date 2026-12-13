import { Checksum } from './checksum.js';
import { ComponentFiles } from './component-files.js';
import { ProjectOpener } from './project-opener.js';
import { UsageError } from './usage-error.js';

export class NoteCommand {
  /** @type {string} */
  static usage = 'note <w-name> "<why you changed it>"';

  /** @type {Record<string, any>} */
  context;

  /** @param {Record<string, any>} context */
  constructor(context) {
    this.context = context;
  }

  /** @returns {number} */
  run() {
    const name = this.context.line.required('<w-name>');
    const text = this.#text();
    const project = ProjectOpener.existing(this.context);
    const entry = NoteCommand.#entry(project, name);
    const checksum = Checksum.ofFiles(ComponentFiles.tracked(project, entry));
    entry.notes = [...(entry.notes || []), { text, checksum }];
    project.save();
    this.context.print(`Noted the change to <${entry.tag}>: ${text}`);
    return 0;
  }

  /** @returns {string} */
  #text() {
    const text = this.context.line.names.slice(1).join(' ').trim();
    if (text) return text;
    throw new UsageError('Missing the reason, for example: duvay-sdk note w-alert "added a compact size"');
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {string} name
   * @returns {Record<string, any>}
   */
  static #entry(project, name) {
    const found = project.copied.find((entry) => entry.tag === name || entry.defines.includes(name));
    if (found) return found;
    throw new UsageError(`<${name}> is not a copied component of this project. Only copies need notes.`);
  }
}
