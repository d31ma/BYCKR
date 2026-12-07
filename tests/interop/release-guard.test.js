import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { ReleaseFeatures } from '../../scripts/ci/verify-release-features.mjs'

class ReleaseBinary {
    static REPOSITORY = process.cwd()
    static BUILD_TIMEOUT_MS = 900_000
    static RUN_TIMEOUT_MS = 60_000
    static OLD_SWITCH = 'YCKR_ALLOW_SYSTEM_DISK'
    static TEST_PROFILE_FILE = 'application.test.json'

    /** @returns {string} */
    static path() {
        const name =
            process.platform === 'win32' ? 'byckr-release-guard.exe' : 'byckr-release-guard'
        return path.join(ReleaseBinary.REPOSITORY, 'dist-bin', name)
    }

    /** @returns {Promise<void>} */
    static async build() {
        const build = Bun.spawn(['bun', 'run', 'build:exe', '--outfile', ReleaseBinary.path()], {
            cwd: ReleaseBinary.REPOSITORY,
            stdout: 'inherit',
            stderr: 'inherit'
        })
        expect(await build.exited).toBe(0)
    }

    /** @param {string} root @param {string} requests @returns {Promise<Record<string, any>[]>} */
    static async loop(root, requests) {
        const child = Bun.spawn([ReleaseBinary.path(), 'exec', '--loop', '--root', root], {
            env: { ...process.env, [ReleaseBinary.OLD_SWITCH]: '1' },
            stdin: new Blob([requests]),
            stdout: 'pipe',
            stderr: 'ignore'
        })
        const timer = setTimeout(() => child.kill(), ReleaseBinary.RUN_TIMEOUT_MS)
        const output = await new Response(child.stdout).text()
        clearTimeout(timer)
        return output
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
    }
}

const folders = []

beforeAll(ReleaseBinary.build, ReleaseBinary.BUILD_TIMEOUT_MS)

afterAll(async () => {
    await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))
})

describe('release build guard', () => {
    test('the release binary refuses a system-disk root even with the old variable set', async () => {
        const folder = await mkdtemp(path.join(os.tmpdir(), 'byckr-release-guard-'))
        folders.push(folder)
        const requests = `${JSON.stringify({ op: 'createCollection', collection: 'events' })}\n`
        const [frame] = await ReleaseBinary.loop(path.join(folder, 'root'), requests)
        expect(frame.ok).toBe(false)
        expect(frame.error.code).toBe('ESYSTEMDISK')
    })

    test('the release binary carries no test profile reader', () => {
        const bytes = readFileSync(ReleaseBinary.path())
        expect(bytes.includes(ReleaseBinary.TEST_PROFILE_FILE)).toBe(false)
    })
})

describe('release feature check', () => {
    test('a tree with the test-support feature is refused', () => {
        const tree = 'byckr-cli v0.1.0\nbyckr-storage-native feature "test-support"\n'
        expect(ReleaseFeatures.forbiddenLines(tree)).toEqual([
            'byckr-storage-native feature "test-support"'
        ])
    })

    test('a tree with the test support crate is refused', () => {
        const tree =
            'byckr-cli v0.1.0\nbyckr-test-support v0.1.0 (/repo/crates/byckr-test-support)\n'
        expect(ReleaseFeatures.forbiddenLines(tree)).toHaveLength(1)
    })

    test('a clean tree passes', () => {
        const tree = 'byckr-cli v0.1.0\nbyckr-storage-native feature "default"\n'
        expect(ReleaseFeatures.forbiddenLines(tree)).toEqual([])
    })

    test('the arguments name each package', () => {
        expect(ReleaseFeatures.treeArguments(['byckr-cli']).slice(-2)).toEqual(['-p', 'byckr-cli'])
    })
})
