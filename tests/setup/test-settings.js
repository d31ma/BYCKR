import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export class TestSettings {
    static FILES = ['application.test.json', 'application.test.local.json']
    static ALLOW_FLAG = '--allow-system-disk'
    static ALLOW_PATH = ['byckr', 'allowSystemDisk']
    static REPOSITORY = fileURLToPath(new URL('../../', import.meta.url))

    /** @param {string} [folder] @returns {boolean} */
    static allowSystemDisk(folder = TestSettings.REPOSITORY) {
        return TestSettings.switch(TestSettings.ALLOW_PATH, folder)
    }

    /** @param {string} [folder] @returns {string[]} */
    static programFlags(folder = TestSettings.REPOSITORY) {
        return TestSettings.#flagsWhen(TestSettings.allowSystemDisk(folder))
    }

    /** @param {string[]} path @param {string} [folder] @returns {boolean} */
    static switch(path, folder = TestSettings.REPOSITORY) {
        return TestSettings.value(path, folder) === true
    }

    /** @param {string[]} path @param {string} [folder] @returns {number} */
    static number(path, folder = TestSettings.REPOSITORY) {
        const value = TestSettings.value(path, folder)
        return TestSettings.#checked(path, value, typeof value === 'number', 'a number')
    }

    /** @param {string[]} path @param {string} [folder] @returns {string[]} */
    static list(path, folder = TestSettings.REPOSITORY) {
        const value = TestSettings.value(path, folder)
        return TestSettings.#checked(path, value, Array.isArray(value), 'a list')
    }

    /** @param {string[]} path @param {string} [folder] @returns {unknown} */
    static value(path, folder = TestSettings.REPOSITORY) {
        return path.reduce((value, key) => value?.[key], TestSettings.settings(folder))
    }

    /** @param {string} [folder] @returns {Record<string, unknown>} */
    static settings(folder = TestSettings.REPOSITORY) {
        const layers = TestSettings.FILES.map((file) => TestSettings.#read(join(folder, file)))
        return layers.reduce((base, layer) => TestSettings.merged(base, layer), {})
    }

    /** @param {unknown} base @param {unknown} layer @returns {any} */
    static merged(base, layer) {
        if (!TestSettings.#isObject(base) || !TestSettings.#isObject(layer)) return layer
        const keys = [...new Set([...Object.keys(base), ...Object.keys(layer)])]
        return Object.fromEntries(
            keys.map((key) => [key, TestSettings.#mergedKey(base, layer, key)])
        )
    }

    /** @param {Record<string, unknown>} base @param {Record<string, unknown>} layer @param {string} key @returns {unknown} */
    static #mergedKey(base, layer, key) {
        if (!(key in layer)) return base[key]
        return TestSettings.merged(base[key], layer[key])
    }

    /** @param {unknown} value @returns {boolean} */
    static #isObject(value) {
        return typeof value === 'object' && value !== null && !Array.isArray(value)
    }

    /** @param {string[]} path @param {any} value @param {boolean} valid @param {string} kind @returns {any} */
    static #checked(path, value, valid, kind) {
        if (valid) return value
        throw new Error(`application.test.json: ${path.join('.')} must be ${kind}`)
    }

    /** @param {boolean} allowed @returns {string[]} */
    static #flagsWhen(allowed) {
        return allowed ? [TestSettings.ALLOW_FLAG] : []
    }

    /** @param {string} path @returns {Record<string, unknown>} */
    static #read(path) {
        if (!existsSync(path)) return {}
        return JSON.parse(readFileSync(path, 'utf8'))
    }
}
