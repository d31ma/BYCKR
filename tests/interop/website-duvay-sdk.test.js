import { beforeAll, describe, expect, test } from 'bun:test'
import path from 'node:path'
import { SlowDiskLimit } from '../helpers/slow-disk-limit.js'

class DuvaySdk {
    static WEBSITE = path.resolve(import.meta.dir, '../../website')
    static CHECK = [process.execPath, 'vendor/duvay/sdk/duvay-sdk.js', 'check', '--no-tests']

    static checkOutput = ''
    static checkExitCode = -1

    /** @returns {void} */
    static runCheckOnce() {
        const result = Bun.spawnSync(DuvaySdk.CHECK, { cwd: DuvaySdk.WEBSITE })
        DuvaySdk.checkOutput = result.stdout.toString()
        DuvaySdk.checkExitCode = result.exitCode
    }

    /**
     * @param {string} file
     * @returns {string}
     */
    static ignored(file) {
        const command = ['git', 'check-ignore', '--no-index', file]
        return Bun.spawnSync(command, { cwd: DuvaySdk.WEBSITE }).stdout.toString().trim()
    }
}

beforeAll(() => DuvaySdk.runCheckOnce(), SlowDiskLimit.MANY_FILES_FROM_A_NETWORK_DISK_MS)

describe('DuVay SDK in the website', () => {
    test('the SDK source matches the pinned checksum', () => {
        expect(DuvaySdk.checkOutput).toContain('DuVay source matches the pin: ok')
    })

    test('the whole check passes', () => {
        expect(DuvaySdk.checkExitCode).toBe(0)
    })

    test('every component has its five files', () => {
        expect(DuvaySdk.checkOutput).toContain('five files per component: ok')
    })

    test('the spec file lists the attributes of the code', () => {
        expect(DuvaySdk.checkOutput).toContain('lists the same attributes as the code: ok')
    })

    test.each([
        'ui/vy-family-strip/vy-family-strip.spec.md',
        'vendor/duvay/sdk/AGENTS.md',
        'vendor/duvay/sdk/NEEDS.md'
    ])('git keeps %s', (file) => {
        expect(DuvaySdk.ignored(file)).toBe('')
    })
})
