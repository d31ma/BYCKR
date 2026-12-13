import { existsSync, readFileSync } from 'node:fs'

export class SiteToolSettings {
    static FLAGS = ['--yckr', '--kw-path', '--kw-commit']
    static LOCAL_FILE = new URL('./site-tools.local.json', import.meta.url)

    /**
     * @param {string[]} values
     * @returns {{yckr: string, kwPath: string | undefined, kwCommit: string | undefined, rest: string[]}}
     */
    static read(values) {
        const flags = SiteToolSettings.#flags(values)
        const saved = SiteToolSettings.#saved()
        return {
            yckr: flags['--yckr'] ?? saved.yckr ?? 'yckr',
            kwPath: flags['--kw-path'] ?? saved.kwPath,
            kwCommit: flags['--kw-commit'] ?? saved.kwCommit,
            rest: SiteToolSettings.#rest(values)
        }
    }

    /**
     * @param {string[]} values
     * @returns {Record<string, string>}
     */
    static #flags(values) {
        /** @type {Record<string, string>} */
        const found = {}
        for (let index = 0; index < values.length; index++) {
            SiteToolSettings.#take(found, values[index], values[index + 1])
        }
        return found
    }

    /**
     * @param {Record<string, string>} found
     * @param {string} name
     * @param {string | undefined} value
     */
    static #take(found, name, value) {
        if (!SiteToolSettings.FLAGS.includes(name)) return
        if (value === undefined) throw new Error(`${name} needs a value`)
        found[name] = value
    }

    /**
     * @param {string[]} values
     * @returns {string[]}
     */
    static #rest(values) {
        const kept = []
        for (let index = 0; index < values.length; index++) {
            index += SiteToolSettings.#skipped(values[index], kept)
        }
        return kept
    }

    /**
     * @param {string} value
     * @param {string[]} kept
     * @returns {number}
     */
    static #skipped(value, kept) {
        if (SiteToolSettings.FLAGS.includes(value)) return 1
        kept.push(value)
        return 0
    }

    /** @returns {{yckr?: string, kwPath?: string, kwCommit?: string}} */
    static #saved() {
        if (!existsSync(SiteToolSettings.LOCAL_FILE)) return {}
        return JSON.parse(readFileSync(SiteToolSettings.LOCAL_FILE, 'utf8'))
    }
}
