import { existsSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { Checksum } from './checksum.js';
import { ComponentFiles } from './component-files.js';
import { ComponentLoader } from './component-loader.js';
import { CopiedDemo } from './copied-demo.js';
import { CopyTexts } from './copy-texts.js';
import { ModulePath } from './module-path.js';
import { SpecWriter } from './spec-writer.js';
import { TemplateWriter } from './template-writer.js';
import { UsageError } from './usage-error.js';

export class CopyWriter {
  /** @type {import('./project-file.js').ProjectFile} */
  project;
  /** @type {import('./copy-tools.js').CopyTools} */
  tools;
  /** @type {CopyTexts} */
  texts;
  /** @type {string} */
  folder;
  /** @type {string[]} */
  notes = [];

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {import('./copy-tools.js').CopyTools} tools
   * @param {string} folder
   */
  constructor(project, tools, folder) {
    this.project = project;
    this.tools = tools;
    this.texts = new CopyTexts(project, tools);
    this.folder = folder;
  }

  /**
   * @param {Array<{ file: string, tag: string, defines: string[], needs: string[], core: string[] }>} parts
   * @returns {Array<Record<string, any>>}
   */
  write(parts) {
    const fresh = parts.filter((part) => !this.#copiedWith(part.tag));
    const entries = fresh.map((part) => this.#entry(part));
    this.#refuse(entries);
    const all = [...this.project.copied, ...entries];
    this.project.data.copied = all;
    fresh.forEach((part, index) => this.#writeFiles(part, entries[index], all));
    this.#writeSpecs(fresh, entries);
    entries.forEach((entry) => this.#seal(entry));
    return entries;
  }

  /**
   * @param {string} tag
   * @returns {Record<string, any> | undefined}
   */
  #copiedWith(tag) {
    return this.project.copied.find((entry) => entry.defines.includes(tag));
  }

  /**
   * @param {{ file: string, tag: string, defines: string[], needs: string[] }} part
   * @returns {Record<string, any>}
   */
  #entry(part) {
    const folder = relative(this.project.folder, resolve(this.project.folder, this.folder, part.tag)).split(sep).join('/');
    return {
      tag: part.tag,
      folder,
      defines: part.defines,
      needs: part.needs,
      source: { release: this.tools.duvay.release(), commit: this.project.duvay.commit, file: `src/components/${part.file}` },
      checksum: '',
      notes: [],
    };
  }

  /**
   * @param {Array<{ tag: string, folder: string }>} entries
   * @returns {void}
   */
  #refuse(entries) {
    const used = entries.filter((entry) => this.project.components.some((own) => own.tag === entry.tag)).map((entry) => `${entry.tag} is already a component of the project.`);
    const present = entries.flatMap((entry) => ComponentFiles.all(this.project, entry)).filter((path) => existsSync(path)).map((path) => `${relative(this.project.folder, path)} already exists.`);
    CopyWriter.#demand([...used, ...present, ...entries.flatMap((entry) => this.#outside(entry))]);
  }

  /**
   * @param {{ folder: string }} entry
   * @returns {string[]}
   */
  #outside(entry) {
    const target = `${resolve(this.project.folder, entry.folder)}${sep}`;
    const bad = entry.folder.startsWith('..') || target.startsWith(`${this.tools.duvay.root}${sep}`);
    return bad ? [`The folder ${entry.folder} must be inside your project and outside the DuVay source.`] : [];
  }

  /**
   * @param {string[]} problems
   * @returns {void}
   */
  static #demand(problems) {
    if (problems.length > 0) throw new UsageError(problems.join(' '));
  }

  /**
   * @param {{ file: string, tag: string, needs: string[] }} part
   * @param {Record<string, any>} entry
   * @param {Array<Record<string, any>>} all
   * @returns {void}
   */
  #writeFiles(part, entry, all) {
    const folder = dirname(this.project.fileOf(entry, 'js'));
    const code = this.texts.code(part.file, entry, all);
    const test = this.texts.test(part, entry, all);
    TemplateWriter.save(this.project.fileOf(entry, 'js'), code);
    TemplateWriter.save(this.project.fileOf(entry, 'css'), TemplateWriter.render('copy.css.tmpl', { TAG: entry.tag }));
    TemplateWriter.save(this.project.fileOf(entry, 'test.js'), test.text);
    TemplateWriter.save(this.project.fileOf(entry, 'demo.html'), CopiedDemo.write(entry, all, ModulePath.between(folder, this.tools.duvay.root), this.project));
    TemplateWriter.save(this.texts.basePath(entry, 'js'), code);
    TemplateWriter.save(this.texts.basePath(entry, 'test.js'), test.text);
    this.notes.push(...[test.note].filter(Boolean));
  }

  /**
   * @param {Array<{ file: string }>} parts
   * @param {Array<Record<string, any>>} entries
   * @returns {void}
   */
  #writeSpecs(parts, entries) {
    const loaded = ComponentLoader.load(entries.map((entry) => this.project.fileOf(entry, 'js')));
    parts.forEach((part, index) => this.#writeSpec(part, entries[index], loaded.tags[entries[index].tag] || []));
  }

  /**
   * @param {{ file: string }} part
   * @param {Record<string, any>} entry
   * @param {string[]} attributes
   * @returns {void}
   */
  #writeSpec(part, entry, attributes) {
    const files = [part.file, ...entry.needs.map((tag) => this.tools.catalog.files.get(tag.slice(2)))];
    TemplateWriter.save(this.project.fileOf(entry, 'spec.md'), SpecWriter.write({
      tag: entry.tag,
      attributes,
      sources: files.map((file) => this.tools.catalog.source(file)),
      code: this.tools.catalog.source(part.file),
      from: `DuVay ${entry.source.release} (${entry.source.commit}), ${entry.source.file}`,
    }));
  }

  /**
   * @param {Record<string, any>} entry
   * @returns {void}
   */
  #seal(entry) {
    entry.checksum = Checksum.ofFiles(ComponentFiles.tracked(this.project, entry));
  }
}
