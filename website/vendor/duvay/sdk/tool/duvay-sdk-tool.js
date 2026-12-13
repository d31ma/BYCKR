import { CheckCommand } from './check-command.js';
import { CommandLine } from './command-line.js';
import { CopyCommand } from './copy-command.js';
import { DuvaySource } from './duvay-source.js';
import { NewCommand } from './new-command.js';
import { NoteCommand } from './note-command.js';
import { PinCommand } from './pin-command.js';
import { UpdateCommand } from './update-command.js';
import { UsageError } from './usage-error.js';

export class DuvaySdkTool {
  /** @type {Record<string, any>} */
  static commands = { new: NewCommand, copy: CopyCommand, check: CheckCommand, update: UpdateCommand, note: NoteCommand, pin: PinCommand };
  /** @type {number} */
  static failed = 1;
  /** @type {number} */
  static misused = 2;

  /**
   * @param {string[]} args
   * @param {string} cwd
   * @param {(text: string) => void} [print]
   * @returns {Promise<number>}
   */
  static async run(args, cwd, print = console.log) {
    return DuvaySdkTool.#guard(() => DuvaySdkTool.#dispatch(args, cwd, print), print);
  }

  /**
   * @param {() => Promise<number>} work
   * @param {(text: string) => void} print
   * @returns {Promise<number>}
   */
  static async #guard(work, print) {
    try {
      return await work();
    } catch (error) {
      return DuvaySdkTool.#explain(error, print);
    }
  }

  /**
   * @param {Error} error
   * @param {(text: string) => void} print
   * @returns {number}
   */
  static #explain(error, print) {
    print(`duvay-sdk: ${error.message}`);
    return error instanceof UsageError ? DuvaySdkTool.misused : DuvaySdkTool.failed;
  }

  /**
   * @param {string[]} args
   * @param {string} cwd
   * @param {(text: string) => void} print
   * @returns {Promise<number>}
   */
  static async #dispatch(args, cwd, print) {
    const line = new CommandLine(args);
    const Command = DuvaySdkTool.#commandFor(line);
    return new Command({ line, cwd, print, duvay: new DuvaySource() }).run();
  }

  /**
   * @param {CommandLine} line
   * @returns {any}
   */
  static #commandFor(line) {
    const found = DuvaySdkTool.commands[line.command];
    if (found && !line.options.help) return found;
    throw new UsageError(DuvaySdkTool.#help());
  }

  /** @returns {string} */
  static #help() {
    const lines = Object.values(DuvaySdkTool.commands).map((command) => `  duvay-sdk ${command.usage}`);
    return `Usage:\n${lines.join('\n')}`;
  }
}
