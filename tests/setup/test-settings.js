import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export class TestSettings {
    static FILES = ['application.test.json', 'application.test.local.json']
    static SECTION = 'byckr'
    static SWITCH = 'YCKR_ALLOW_SYSTEM_DISK'
    static REPOSITORY = fileURLToPath(new URL('../../', import.meta.url))

    /** @param {string} [folder] @returns {boolean} */
    static allowSystemDisk(folder = TestSettings.REPOSITORY) {
        const sections = TestSettings.FILES.map((file) => TestSettings.#section(join(folder, file)))
        return Object.assign({}, ...sections).allowSystemDisk === true
    }

    /** @param {boolean} allowed @returns {string} */
    static switchValue(allowed) {
        return allowed ? '1' : '0'
    }

    /** @returns {void} */
    static applySystemDiskSwitch() {
        TestSettings.#setWhenUnset(TestSettings.SWITCH, TestSettings.switchValue(TestSettings.allowSystemDisk()))
    }

    /** @param {string} path @returns {Record<string, unknown>} */
    static #section(path) {
        return TestSettings.#read(path)[TestSettings.SECTION] ?? {}
    }

    /** @param {string} path @returns {Record<string, Record<string, unknown>>} */
    static #read(path) {
        if (!existsSync(path)) return {}
        return JSON.parse(readFileSync(path, 'utf8'))
    }

    /** @param {string} name @param {string} value @returns {void} */
    static #setWhenUnset(name, value) {
        if (process.env[name] !== undefined) return
        process.env[name] = value
    }
}
