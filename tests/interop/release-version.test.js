import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { BuildVersion } from '../../scripts/build-version.mjs'
import { verifyPagesRelease } from '../../scripts/pages-smoke.mjs'
import { ReleaseVersion } from '../../scripts/release/release-version.mjs'

const RECORDED_SHA256 = 'db040a86f272b6d980614b4314ddea110c8674347faf5f5d05c83ee25cb2780f'
const FETCH_REACHED = 'fetch reached'

describe('shared release version rule copy', () => {
    test('is the unchanged copy of YCKR release-version.mjs', () => {
        const bytes = readFileSync('scripts/release/release-version.mjs')
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(RECORDED_SHA256)
    })

    test.each([
        [2026, 12, 20, '26.12.03.07', '26.12.307'],
        [2026, 12, 21, '26.12.04.01', '26.12.401'],
        [2026, 11, 1, '26.11.01.07', '26.11.107'],
        [2026, 11, 2, '26.11.02.01', '26.11.201'],
        [2026, 11, 29, '26.11.05.07', '26.11.507'],
        [2026, 11, 30, '26.11.06.01', '26.11.601'],
        [2026, 8, 31, '26.08.06.01', '26.8.601'],
        [2026, 12, 31, '26.12.05.04', '26.12.504'],
        [2027, 1, 1, '27.01.01.05', '27.1.105'],
        [2027, 1, 4, '27.01.02.01', '27.1.201']
    ])('%i-%i-%i is %s and %s', (year, month, day, fourPart, threePart) => {
        const version = ReleaseVersion.fromDate(year, month, day)
        expect(version.fourPart()).toBe(fourPart)
        expect(version.threePart()).toBe(threePart)
        expect(ReleaseVersion.parse(threePart).fourPart()).toBe(fourPart)
    })
})

describe('BuildVersion orders releases by date', () => {
    test('a new-form release is newer than the old-form release', () => {
        expect(BuildVersion.compare('26.12.03.07', '26.45.07')).toBeGreaterThan(0)
    })

    test('an old-form release is older than a new-form release', () => {
        expect(BuildVersion.compare('26.46.02', '26.12.03.07')).toBeLessThan(0)
    })

    test('the package form and the four-part form of one day are equal', () => {
        expect(BuildVersion.compare('26.12.307', '26.12.03.07')).toBe(0)
    })

    test('a same-day suffix is newer than the plain version of that day', () => {
        expect(BuildVersion.compare('26.12.03.07-1', '26.12.03.07')).toBeGreaterThan(0)
    })

    test('the tag pattern reads a four-part tag', () => {
        expect(BuildVersion.TAG_PATTERN.exec('v26.12.03.07')?.[1]).toBe('26.12.03.07')
    })

    test('the tag pattern reads a four-part tag with a suffix', () => {
        expect(BuildVersion.TAG_PATTERN.exec('v26.12.03.07-1')?.[1]).toBe('26.12.03.07-1')
    })

    test('the tag pattern still reads an old tag', () => {
        expect(BuildVersion.TAG_PATTERN.exec('v26.45.07')?.[1]).toBe('26.45.07')
    })

    test('the newer of an old tag and a new tag is the new tag', () => {
        expect(BuildVersion.newer('26.45.07', '26.12.03.07')).toBe('26.12.03.07')
    })

    test('the newer of a new tag and an old tag is still the new tag', () => {
        expect(BuildVersion.newer('26.12.03.07', '26.46.02')).toBe('26.12.03.07')
    })
})

describe('pages smoke release version check', () => {
    const fetcher = async () => {
        throw new Error(FETCH_REACHED)
    }

    test('accepts a four-part version', async () => {
        await expect(verifyPagesRelease('https://x.test/', '26.12.03.07', fetcher)).rejects.toThrow(
            FETCH_REACHED
        )
    })

    test('accepts a four-part version with a suffix', async () => {
        await expect(
            verifyPagesRelease('https://x.test/', '26.12.03.07-1', fetcher)
        ).rejects.toThrow(FETCH_REACHED)
    })

    test('still accepts an old-form version', async () => {
        await expect(verifyPagesRelease('https://x.test/', '26.45.07', fetcher)).rejects.toThrow(
            FETCH_REACHED
        )
    })

    test('refuses a version that names no real date', async () => {
        await expect(verifyPagesRelease('https://x.test/', '26.12.06.05', fetcher)).rejects.toThrow(
            'Invalid release version'
        )
    })
})
