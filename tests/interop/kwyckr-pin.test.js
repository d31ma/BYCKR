import { afterAll, describe, expect, test } from 'bun:test'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const pin = await Bun.file('scripts/kwyckr-pin.json').json()
const pinModule = path.resolve('scripts/kwyckr-pin.mjs')
const roots = []

afterAll(async () => {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })))
})

async function fakeKwyckr(version) {
    const root = await mkdtemp(path.join(tmpdir(), 'byckr-kwyckr-pin-'))
    roots.push(root)
    const file = path.join(root, 'kwyckr')
    await writeFile(file, `#!/bin/sh\necho '${version}'\n`)
    await chmod(file, 0o755)
    return root
}

function chosen(environment) {
    const result = Bun.spawnSync(
        [
            process.execPath,
            '-e',
            `const { KwyckrPin } = await import(${JSON.stringify(pinModule)}); console.log(KwyckrPin.binary())`
        ],
        { env: { PATH: '/usr/bin:/bin', ...environment }, stdout: 'pipe', stderr: 'pipe' }
    )
    return {
        code: result.exitCode,
        stdout: result.stdout.toString().trim(),
        stderr: result.stderr.toString()
    }
}

describe.skipIf(process.platform === 'win32')('KwyckrPin', () => {
    test('prefers KWYCKR_BIN over the old TAC_BIN name', () => {
        const result = chosen({ KWYCKR_BIN: '/opt/new/kwyckr', TAC_BIN: '/opt/old/ty' })
        expect(result.stdout).toBe('/opt/new/kwyckr')
    })

    test('still accepts the old TAC_BIN name', () => {
        const result = chosen({ TAC_BIN: '/opt/old/ty' })
        expect(result.stdout).toBe('/opt/old/ty')
    })

    test('uses the kwyckr on PATH when it reports the pinned version', async () => {
        const folder = await fakeKwyckr(pin.version)
        const result = chosen({ PATH: `${folder}:/usr/bin:/bin` })
        expect(result.stdout).toBe(path.join(folder, 'kwyckr'))
    })

    test('refuses a kwyckr on PATH with another version', async () => {
        const folder = await fakeKwyckr('0.0.1')
        const result = chosen({ PATH: `${folder}:/usr/bin:/bin` })
        expect(result.code).not.toBe(0)
        expect(result.stderr).toContain('reports version 0.0.1')
    })

    test('refuses when no kwyckr is on PATH', () => {
        const result = chosen({})
        expect(result.code).not.toBe(0)
        expect(result.stderr).toContain('is not on PATH')
    })
})
