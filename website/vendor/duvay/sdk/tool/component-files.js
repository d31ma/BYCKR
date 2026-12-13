export class ComponentFiles {
  /** @type {string[]} */
  static extensions = ['js', 'css', 'spec.md', 'test.js', 'demo.html'];
  /** @type {string[]} */
  static trackedExtensions = ['js', 'css'];

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {{ tag: string, folder: string }} entry
   * @returns {string[]}
   */
  static all(project, entry) {
    return ComponentFiles.extensions.map((extension) => project.fileOf(entry, extension));
  }

  /**
   * @param {import('./project-file.js').ProjectFile} project
   * @param {{ tag: string, folder: string }} entry
   * @returns {string[]}
   */
  static tracked(project, entry) {
    return ComponentFiles.trackedExtensions.map((extension) => project.fileOf(entry, extension));
  }
}
