import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PageStandIn } from './page-stand-in.js';

export class ComponentLoader {
  /** @type {string} */
  static script = fileURLToPath(new URL('./load-components.js', import.meta.url));
  /** @type {number} */
  static timeout = 30000;

  /**
   * @param {string[]} files
   * @returns {{ tags: Record<string, string[]>, errors: Record<string, string> }}
   */
  static load(files) {
    const result = spawnSync(process.execPath, [ComponentLoader.script, ...files], { encoding: 'utf8', timeout: ComponentLoader.timeout });
    return ComponentLoader.#read(result, files);
  }

  /**
   * @param {{ stdout: string, stderr: string }} result
   * @param {string[]} files
   * @returns {{ tags: Record<string, string[]>, errors: Record<string, string> }}
   */
  static #read(result, files) {
    const line = String(result.stdout).split('\n').find((text) => text.startsWith(PageStandIn.marker));
    return line ? JSON.parse(line.slice(PageStandIn.marker.length)) : ComponentLoader.#failure(result, files);
  }

  /**
   * @param {{ stderr: string }} result
   * @param {string[]} files
   * @returns {{ tags: Record<string, string[]>, errors: Record<string, string> }}
   */
  static #failure(result, files) {
    return { tags: {}, errors: Object.fromEntries(files.map((file) => [file, String(result.stderr).trim() || 'The component loader stopped.'])) };
  }
}
