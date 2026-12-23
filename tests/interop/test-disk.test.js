import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const script = path.resolve('scripts/ci/test-disk.sh')
const onWindows = process.platform === 'win32'
const folders = []

afterAll(async () => {
    await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))
})

/**
 * @param {string[]} words
 * @param {Record<string, string>} [settings]
 * @returns {{ status: number, errors: string }}
 */
function testDisk(words, settings = {}) {
    const result = Bun.spawnSync(['bash', script, ...words], {
        env: { ...process.env, ...settings },
        stdout: 'pipe',
        stderr: 'pipe'
    })
    return { status: result.exitCode, errors: result.stderr.toString() }
}

/** @returns {Promise<string>} */
async function plainFolder() {
    const folder = await mkdtemp(path.join(tmpdir(), 'byckr-test-disk-'))
    folders.push(folder)
    return folder
}

test.skipIf(onWindows)('test-disk.sh without a command prints its usage and exits 2', () => {
    const result = testDisk([])
    expect(result.status).toBe(2)
    expect(result.errors).toContain('test-disk.sh make --folder')
})

test.skipIf(onWindows)('test-disk.sh run without a command prints its usage and exits 2', () => {
    const result = testDisk(['run', '--mount', '/'])
    expect(result.status).toBe(2)
})

test.skipIf(onWindows).each(['ProductionA', 'ProductionB'])(
    'test-disk.sh make refuses an image folder on the production volume %s',
    (volume) => {
        const folder = `/Volumes/${volume}/byckr-test`
        const result = testDisk(['make', '--folder', folder, '--mount', '/tmp/m'], {
            BYCKR_PRODUCTION_VOLUMES: '/Volumes/ProductionA:/Volumes/ProductionB'
        })
        expect(result.status).toBe(1)
        expect(result.errors).toContain('is on a production volume (BYCKR_PRODUCTION_VOLUMES)')
    }
)

test.skipIf(onWindows)("test-disk.sh make refuses the build Mac's lane image folders", () => {
    const result = testDisk([
        'make',
        '--folder',
        '/Volumes/TestDisk/test-disks/windows',
        '--mount',
        '/tmp/m'
    ])
    expect(result.status).toBe(1)
    expect(result.errors).toContain("holds the build Mac's lane images")
})

test.skipIf(onWindows)('test-disk.sh make refuses an image folder on the boot disk', async () => {
    const folder = await plainFolder()
    const result = testDisk(['make', '--folder', folder, '--mount', path.join(folder, 'mount')])
    expect(result.status).toBe(1)
    expect(result.errors).toContain('must be on a disk that is not the boot disk')
})

test.skipIf(onWindows)('test-disk.sh run refuses / as a test disk', () => {
    const result = testDisk(['run', '--mount', '/', '--', 'true'])
    expect(result.status).toBe(1)
    expect(result.errors).toContain('BYCKR test disk not ready: / is not a mounted test disk')
})

test.skipIf(onWindows)('test-disk.sh run refuses a folder that is not a mount point', async () => {
    const folder = await plainFolder()
    const result = testDisk(['run', '--mount', folder, '--', 'true'])
    expect(result.status).toBe(1)
    expect(result.errors).toContain('is not a mounted test disk')
})
