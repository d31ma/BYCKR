import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { SlowDiskLimit } from '../helpers/slow-disk-limit.js'
import { SharedParts } from '../../website/scripts/shared-parts.mjs'

class SharedPartsFixture {
    static STYLES = 'client/shared/styles/site.css'
    static STRIP = 'ui/vy-family-strip/vy-family-strip.js'

    /** @type {string[]} */
    static folders = []

    /** @returns {string} */
    static site() {
        const folder = mkdtempSync(path.join(tmpdir(), 'shared-parts-'))
        SharedPartsFixture.folders.push(folder)
        SharedPartsFixture.write(folder, SharedPartsFixture.STYLES)
        SharedPartsFixture.write(folder, SharedPartsFixture.STRIP)
        return folder
    }

    /** @param {string} folder @param {string} name @returns {void} */
    static write(folder, name) {
        const file = path.join(folder, name)
        mkdirSync(path.dirname(file), { recursive: true })
        writeFileSync(file, `${name}\n`)
    }

    /** @returns {void} */
    static clean() {
        for (const folder of SharedPartsFixture.folders.splice(0)) {
            rmSync(folder, { recursive: true, force: true })
        }
    }
}

afterEach(() => SharedPartsFixture.clean())

describe('shared site parts', () => {
    test(
        'the shared parts of this site match the recorded checksums',
        () => {
            expect(SharedParts.changed(SharedParts.website, SharedParts.recorded())).toEqual([])
        },
        SlowDiskLimit.MANY_FILES_FROM_A_NETWORK_DISK_MS
    )

    test('every shared part is in this site and has a recorded checksum', () => {
        expect(SharedParts.missing(SharedParts.website)).toEqual([])
        expect(Object.keys(SharedParts.recorded())).toEqual(SharedParts.PARTS)
    })

    test('a changed file is reported with the name of its part', () => {
        const site = SharedPartsFixture.site()
        const recorded = SharedParts.checksums(site)
        appendFileSync(path.join(site, SharedPartsFixture.STYLES), ' ')
        expect(SharedParts.changed(site, recorded)).toEqual([SharedPartsFixture.STYLES])
    })

    test('an extra file in a shared folder is reported', () => {
        const site = SharedPartsFixture.site()
        const recorded = SharedParts.checksums(site)
        SharedPartsFixture.write(site, 'ui/extra.js')
        expect(SharedParts.changed(site, recorded)).toEqual(['ui'])
    })

    test('a missing part is reported', () => {
        const site = SharedPartsFixture.site()
        const recorded = SharedParts.checksums(site)
        rmSync(path.join(site, 'ui'), { recursive: true })
        expect(SharedParts.changed(site, recorded)).toEqual(['ui'])
    })

    test('the check with another site names each file that differs', () => {
        const [site, other] = [SharedPartsFixture.site(), SharedPartsFixture.site()]
        expect(SharedParts.differences(site, other)).toEqual([])
        appendFileSync(path.join(other, SharedPartsFixture.STRIP), ' ')
        expect(SharedParts.differences(site, other)).toEqual([SharedPartsFixture.STRIP])
    })

    test('the check command fails for a site without the shared parts', () => {
        const empty = mkdtempSync(path.join(tmpdir(), 'shared-parts-'))
        SharedPartsFixture.folders.push(empty)
        const errors = spyOn(process.stderr, 'write').mockImplementation(() => true)
        const exitCode = SharedParts.run([SharedParts.CHECK, empty])
        const text = String(errors.mock.calls[0][0])
        errors.mockRestore()
        expect(exitCode).toBe(1)
        expect(text).toContain(SharedPartsFixture.STYLES)
    })
})
