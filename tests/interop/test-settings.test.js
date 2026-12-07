import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TestSettings } from '../setup/test-settings.js'
import { LocalTestSettings } from '../../scripts/ci/test-settings-local.mjs'

class Folder {
    /** @param {Record<string, unknown>} files @returns {string} */
    static with(files) {
        const folder = mkdtempSync(join(tmpdir(), 'byckr-test-settings-'))
        Object.entries(files).forEach(([name, body]) =>
            writeFileSync(join(folder, name), JSON.stringify(body))
        )
        return folder
    }
}

describe('test settings', () => {
    test('the committed application.test.json allows the system disk', () => {
        const settings = JSON.parse(
            readFileSync(new URL('../../application.test.json', import.meta.url), 'utf8')
        )
        expect(settings.byckr).toEqual({ allowSystemDisk: true })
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

    test('an allowed system disk gives the program flag', () => {
        const folder = Folder.with({
            'application.test.json': { byckr: { allowSystemDisk: true } }
        })
        expect(TestSettings.programFlags(folder)).toEqual(['--allow-system-disk'])
        rmSync(folder, { recursive: true })
    })

    test('a refused system disk gives no program flag', () => {
        const folder = Folder.with({
            'application.test.json': { byckr: { allowSystemDisk: false } }
        })
        expect(TestSettings.programFlags(folder)).toEqual([])
        rmSync(folder, { recursive: true })
    })

    test('the local file is ignored by git', () => {
        const ignore = readFileSync(new URL('../../.gitignore', import.meta.url), 'utf8')
        expect(ignore.split('\n')).toContain('application.test.local.json')
    })

    test('a local key wins and keeps the other committed keys', () => {
        const folder = Folder.with({
            'application.test.json': { test: { e2e: { port: 4173, plainPort: 4174 } } },
            'application.test.local.json': { test: { e2e: { port: 5000 } } }
        })
        expect(TestSettings.number(['test', 'e2e', 'port'], folder)).toBe(5000)
        expect(TestSettings.number(['test', 'e2e', 'plainPort'], folder)).toBe(4174)
        rmSync(folder, { recursive: true })
    })

    test('an absent switch is off', () => {
        const folder = Folder.with({})
        expect(TestSettings.switch(['test', 'skip', 'binaryBuild'], folder)).toBe(false)
        rmSync(folder, { recursive: true })
    })

    test('a missing number is an error that names the key', () => {
        const folder = Folder.with({})
        expect(() => TestSettings.number(['test', 'e2e', 'port'], folder)).toThrow(
            'test.e2e.port must be a number'
        )
        rmSync(folder, { recursive: true })
    })

    test('a list must be a JSON list', () => {
        const folder = Folder.with({
            'application.test.json': { test: { require: { languageClients: 'node,go' } } }
        })
        expect(() => TestSettings.list(['test', 'require', 'languageClients'], folder)).toThrow(
            'must be a list'
        )
        rmSync(folder, { recursive: true })
    })

    test('the committed defaults are present', () => {
        expect(TestSettings.number(['test', 'e2e', 'port'])).toBe(4173)
        expect(TestSettings.number(['test', 'e2e', 'plainPort'])).toBe(4174)
        expect(TestSettings.number(['test', 'browser', 'soakSeconds'])).toBe(45)
        expect(TestSettings.list(['test', 'require', 'languageClients'])).toEqual([
            'node',
            'python',
            'ruby',
            'php',
            'go',
            'java'
        ])
    })

    test('CI writes the local file from key assignments', () => {
        const folder = Folder.with({})
        LocalTestSettings.write(
            ['test.require.nativeRelease=true', 'test.require.windowsNative=true'],
            folder
        )
        expect(TestSettings.switch(['test', 'require', 'nativeRelease'], folder)).toBe(true)
        expect(TestSettings.switch(['test', 'require', 'windowsNative'], folder)).toBe(true)
        rmSync(folder, { recursive: true })
    })

    test('an assignment without a value is refused', () => {
        expect(() => LocalTestSettings.parsed('test.skip.binaryBuild')).toThrow(
            'expected <key.path>=<json value>'
        )
    })
})
