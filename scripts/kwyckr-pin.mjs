import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

export class KwyckrPin {
    static PIN = JSON.parse(readFileSync(new URL('./kwyckr-pin.json', import.meta.url), 'utf8'))

    /** @returns {string} */
    static binary() {
        return KwyckrPin.#chosen(KwyckrPin.#override())
    }

    /** @returns {string | undefined} */
    static #override() {
        return process.env.KWYCKR_BIN
    }

    /**
     * @param {string | undefined} override
     * @returns {string}
     */
    static #chosen(override) {
        if (override) return override
        return KwyckrPin.#verified(Bun.which('kwyckr'))
    }

    /**
     * @param {string | null} file
     * @returns {string}
     */
    static #verified(file) {
        KwyckrPin.#require(Boolean(file), 'is not on PATH')
        const version = execFileSync(file, ['--version'], { encoding: 'utf8' }).trim()
        KwyckrPin.#require(
            version === KwyckrPin.PIN.version,
            `at ${file} reports version ${version}`
        )
        return file
    }

    /**
     * @param {boolean} holds
     * @param {string} problem
     */
    static #require(holds, problem) {
        if (holds) return
        throw new Error(
            `BYCKR's site pins KWYCKR ${KwyckrPin.PIN.version} (commit ${KwyckrPin.PIN.commit}); the kwyckr ${problem}. ` +
                'Build it with `bun run vendor:install` (BYCKR_VENDOR_BIN_DIR picks the folder), ' +
                'or set KWYCKR_BIN to another kwyckr build.'
        )
    }
}
