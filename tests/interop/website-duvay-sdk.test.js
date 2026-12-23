import { describe, expect, test } from 'bun:test'
import path from 'node:path'

class DuvaySdk {
    static WEBSITE = path.resolve(import.meta.dir, '../../website')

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
        return DuvaySdk.output([
            process.execPath,
            'vendor/duvay/sdk/duvay-sdk.js',
            'check',
            '--no-tests'
        ])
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
