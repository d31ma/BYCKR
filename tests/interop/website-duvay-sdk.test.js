import { describe, expect, test } from 'bun:test'
import path from 'node:path'

class DuvaySdk {
    static WEBSITE = path.resolve(import.meta.dir, '../../website')
    static CHECK = [process.execPath, 'vendor/duvay/sdk/duvay-sdk.js', 'check', '--no-tests']

    /**
     * @param {string[]} command
     * @returns {string}
     */
    static output(command) {
        const result = Bun.spawnSync(command, { cwd: DuvaySdk.WEBSITE })
        return result.stdout.toString()
    }

    /** @returns {string} */
    static check() {
        return DuvaySdk.output(DuvaySdk.CHECK)
    }

    /** @returns {number} */
    static exitCode() {
        return Bun.spawnSync(DuvaySdk.CHECK, { cwd: DuvaySdk.WEBSITE }).exitCode
    }

    /**
     * @param {string} file
     * @returns {string}
     */
    static ignored(file) {
        return DuvaySdk.output(['git', 'check-ignore', '--no-index', file]).trim()
    }
}

describe('DuVay SDK in the website', () => {
    test('the SDK source matches the pinned checksum', () => {
        expect(DuvaySdk.check()).toContain('DuVay source matches the pin: ok')
    })

    test('the whole check passes', () => {
        expect(DuvaySdk.exitCode()).toBe(0)
    })

    test('every component has its five files', () => {
        expect(DuvaySdk.check()).toContain('five files per component: ok')
    })

    test('the spec file lists the attributes of the code', () => {
        expect(DuvaySdk.check()).toContain('lists the same attributes as the code: ok')
    })

    test.each([
        'ui/vy-family-strip/vy-family-strip.spec.md',
        'vendor/duvay/sdk/AGENTS.md',
        'vendor/duvay/sdk/NEEDS.md'
    ])('git keeps %s', (file) => {
        expect(DuvaySdk.ignored(file)).toBe('')
    })
})
