import { expect, test } from 'bun:test'
import path from 'node:path'

const script = path.resolve('scripts/ci/test-image.sh')
const onWindows = process.platform === 'win32'
const anvilFolder = '/Volumes/ANVIL/Builds/byckr-test'

/**
 * @param {Record<string, string>} settings
 * @returns {{ status: number, output: string, errors: string }}
 */
function place(settings) {
    const result = Bun.spawnSync(['bash', script, 'place'], {
        env: { ...process.env, ...settings },
        stdout: 'pipe',
        stderr: 'pipe'
    })
    return {
        status: result.exitCode,
        output: result.stdout.toString(),
        errors: result.stderr.toString()
    }
}

/**
 * @param {string} image
 * @returns {Record<string, string>}
 */
function onAnvil(image) {
    return {
        BYCKR_TEST_IMAGE: image,
        BYCKR_TEST_IMAGE_FOLDER: anvilFolder,
        BYCKR_TEST_IMAGE_VOLUME: '/Volumes/ANVIL'
    }
}

test.skipIf(onWindows)('the default image on HANGAR is allowed', () => {
    const result = place({
        BYCKR_TEST_IMAGE: '',
        BYCKR_TEST_IMAGE_FOLDER: '',
        BYCKR_TEST_IMAGE_VOLUME: ''
    })
    expect(result.status).toBe(0)
    expect(result.output).toContain('/Volumes/HANGAR/fylo-test/fylo-macos-test.sparsebundle')
})

test.skipIf(onWindows)('an image in the configured ANVIL folder is allowed', () => {
    const result = place(onAnvil(`${anvilFolder}/byckr-macos-test.sparsebundle`))
    expect(result.status).toBe(0)
    expect(result.output).toContain(anvilFolder)
})

test.skipIf(onWindows)('an image on HAVEN is refused', () => {
    const result = place({
        BYCKR_TEST_IMAGE: '/Volumes/HAVEN/test/x.sparsebundle',
        BYCKR_TEST_IMAGE_FOLDER: '/Volumes/HAVEN/test'
    })
    expect(result.status).toBe(1)
    expect(result.errors).toContain('production volume')
})

test.skipIf(onWindows)('an image on ATLAS is refused', () => {
    const result = place({
        BYCKR_TEST_IMAGE: '/Volumes/ATLAS/test/x.sparsebundle',
        BYCKR_TEST_IMAGE_FOLDER: '/Volumes/ATLAS/test'
    })
    expect(result.status).toBe(1)
    expect(result.errors).toContain('production volume')
})

test.skipIf(onWindows)('an image on the internal disk is refused', () => {
    const result = place({
        BYCKR_TEST_IMAGE: '/Users/someone/test/x.sparsebundle',
        BYCKR_TEST_IMAGE_FOLDER: '/Users/someone/test'
    })
    expect(result.status).toBe(1)
    expect(result.errors).toContain('internal disk')
})

test.skipIf(onWindows)('an ANVIL image outside the configured folder is refused', () => {
    const result = place(onAnvil('/Volumes/ANVIL/Builds/other/x.sparsebundle'))
    expect(result.status).toBe(1)
    expect(result.errors).toContain('is not a .sparsebundle in')
})
