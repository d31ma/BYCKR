import { expect, test } from 'bun:test'
import path from 'node:path'

const script = path.resolve('scripts/ci/test-image.sh')
const onWindows = process.platform === 'win32'
const volume = '/Volumes/TestDisk'
const folder = `${volume}/Builds/byckr-test`

const unset = {
    BYCKR_TEST_IMAGE: '',
    BYCKR_TEST_IMAGE_FOLDER: '',
    BYCKR_TEST_IMAGE_VOLUME: '',
    BYCKR_PRODUCTION_VOLUMES: ''
}

/**
 * @param {Record<string, string>} settings
 * @returns {{ status: number, output: string, errors: string }}
 */
function place(settings) {
    const result = Bun.spawnSync(['bash', script, 'place'], {
        env: { ...process.env, ...unset, ...settings },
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
function inFolder(image) {
    return {
        BYCKR_TEST_IMAGE: image,
        BYCKR_TEST_IMAGE_FOLDER: folder,
        BYCKR_TEST_IMAGE_VOLUME: volume
    }
}

test.skipIf(onWindows)('without a test volume the image is refused', () => {
    const result = place({})
    expect(result.status).toBe(1)
    expect(result.errors).toContain('BYCKR_TEST_IMAGE_VOLUME is not set')
})

test.skipIf(onWindows)('the default image on the test volume is allowed', () => {
    const result = place({ BYCKR_TEST_IMAGE_VOLUME: volume })
    expect(result.status).toBe(0)
    expect(result.output).toContain(`${volume}/fylo-test/fylo-macos-test.sparsebundle`)
})

test.skipIf(onWindows)('an image in the configured folder is allowed', () => {
    const result = place(inFolder(`${folder}/byckr-macos-test.sparsebundle`))
    expect(result.status).toBe(0)
    expect(result.output).toContain(folder)
})

test.skipIf(onWindows).each(['ProductionA', 'ProductionB'])(
    'an image on the production volume %s is refused',
    (name) => {
        const result = place({
            BYCKR_PRODUCTION_VOLUMES: '/Volumes/ProductionA:/Volumes/ProductionB',
            BYCKR_TEST_IMAGE_VOLUME: `/Volumes/${name}`
        })
        expect(result.status).toBe(1)
        expect(result.errors).toContain('production volume')
    }
)

test.skipIf(onWindows)('an image on the internal disk is refused', () => {
    const result = place({ BYCKR_TEST_IMAGE_VOLUME: '/home/someone' })
    expect(result.status).toBe(1)
    expect(result.errors).toContain('internal disk')
})

test.skipIf(onWindows)('an image on another volume than the test volume is refused', () => {
    const result = place(inFolder('/Volumes/OtherDisk/x.sparsebundle'))
    expect(result.status).toBe(1)
    expect(result.errors).toContain('is not on the test volume')
})

test.skipIf(onWindows)('an image outside the configured folder is refused', () => {
    const result = place(inFolder(`${volume}/Builds/other/x.sparsebundle`))
    expect(result.status).toBe(1)
    expect(result.errors).toContain('is not a .sparsebundle in')
})
