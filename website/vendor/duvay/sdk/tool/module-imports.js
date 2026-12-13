export class ModuleImports {
  /** @type {RegExp} */
  static statement = /^import[ \t]+(?:([A-Za-z_$][\w$]*)[ \t]*(?:,[ \t]*)?)?(\{[^}]*\})?\s*(?:from\s*)?(['"])([^'"\n]+)\3;?[ \t]*(?:\n|$)/gm;

  /**
   * @param {string} source
   * @returns {Array<{ start: number, end: number, fallback: string, names: string[], path: string, text: string }>}
   */
  static parse(source) {
    return [...source.matchAll(ModuleImports.statement)].map((match) => ({
      start: match.index,
      end: match.index + match[0].length,
      fallback: match[1] || '',
      names: ModuleImports.#names(match[2]),
      path: match[4],
      text: match[0].trimEnd(),
    }));
  }

  /**
   * @param {string | undefined} braces
   * @returns {string[]}
   */
  static #names(braces) {
    return String(braces || '').replace(/[{}]/g, '').split(',').map((name) => name.trim()).filter(Boolean);
  }

  /**
   * @param {string} path
   * @returns {string}
   */
  static fileOf(path) {
    return path.split('/').at(-1);
  }
}
