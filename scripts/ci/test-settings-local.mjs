import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TestSettings } from '../../tests/setup/test-settings.js'

export class LocalTestSettings {
    static FILE = 'application.test.local.json'

    /** @param {string} assignment @returns {Record<string, unknown>} */
    static parsed(assignment) {
        const [path, text] = LocalTestSettings.#split(assignment)
        return path.split('.').reduceRight((value, key) => ({ [key]: value }), JSON.parse(text))
    }

    /** @param {string[]} assignments @returns {Record<string, unknown>} */
    static settings(assignments) {
        return assignments
            .map(LocalTestSettings.parsed)
            .reduce((base, layer) => TestSettings.merged(base, layer), {})
    }

    /** @param {string[]} assignments @param {string} [folder] @returns {string} */
    static write(assignments, folder = TestSettings.REPOSITORY) {
        const path = join(folder, LocalTestSettings.FILE)
        writeFileSync(path, `${JSON.stringify(LocalTestSettings.settings(assignments), null, 4)}\n`)
        return path
    }

    /** @param {string} assignment @returns {[string, string]} */
    static #split(assignment) {
        const at = assignment.indexOf('=')
        if (at < 1) throw new Error(`expected <key.path>=<json value>, got ${assignment}`)
        return [assignment.slice(0, at), assignment.slice(at + 1)]
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    console.log(`wrote ${LocalTestSettings.write(process.argv.slice(2))}`)
}
