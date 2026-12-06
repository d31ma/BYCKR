import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TestSettings } from '../setup/test-settings.js'

class Folder {
    /** @param {Record<string, unknown>} files @returns {string} */
    static with(files) {
        const folder = mkdtempSync(join(tmpdir(), 'byckr-test-settings-'))
        Object.entries(files).forEach(([name, body]) => writeFileSync(join(folder, name), JSON.stringify(body)))
        return folder
    }
}

describe('test settings', () => {
    test('the committed application.test.json allows the system disk', () => {
        const settings = JSON.parse(readFileSync(new URL('../../application.test.json', import.meta.url), 'utf8'))
        expect(settings).toEqual({ byckr: { allowSystemDisk: true } })
    })

    test('the local file wins over the committed file', () => {
        const folder = Folder.with({
            'application.test.json': { byckr: { allowSystemDisk: true } },
            'application.test.local.json': { byckr: { allowSystemDisk: false } }
        })
        expect(TestSettings.allowSystemDisk(folder)).toBe(false)
        rmSync(folder, { recursive: true })
    })

    test('no files leave the system disk refused', () => {
        const folder = Folder.with({})
        expect(TestSettings.allowSystemDisk(folder)).toBe(false)
        rmSync(folder, { recursive: true })
    })

    test('the switch value follows the setting', () => {
        expect(TestSettings.switchValue(true)).toBe('1')
        expect(TestSettings.switchValue(false)).toBe('0')
    })

    test('the local file is ignored by git', () => {
        const ignore = readFileSync(new URL('../../.gitignore', import.meta.url), 'utf8')
        expect(ignore.split('\n')).toContain('application.test.local.json')
    })
})
