import { describe, expect, test } from 'bun:test'
import path from 'node:path'

const pin = await Bun.file('scripts/kwyckr-pin.json').json()
const settingsModule = path.resolve('scripts/site-tool-settings.mjs')
const pinModule = path.resolve('scripts/kwyckr-pin.mjs')

function evaluated(code) {
    const result = Bun.spawnSync([process.execPath, '-e', code], { stdout: 'pipe', stderr: 'pipe' })
    return {
        code: result.exitCode,
        stdout: result.stdout.toString().trim(),
        stderr: result.stderr.toString()
    }
}

function checked(commit) {
    return evaluated(
        `const { KwyckrPin } = await import(${JSON.stringify(pinModule)}); console.log(KwyckrPin.checked(${JSON.stringify(commit)}))`
    )
}

function settings(values) {
    return evaluated(
        `const { SiteToolSettings } = await import(${JSON.stringify(settingsModule)}); console.log(JSON.stringify(SiteToolSettings.read(${JSON.stringify(values)})))`
    )
}

describe('KwyckrPin', () => {
    test('pins a full KWYCKR commit', () => {
        expect(pin.commit).toMatch(/^[0-9a-f]{40}$/)
    })

    test('accepts the pinned commit', () => {
        expect(checked(pin.commit).stdout).toBe(pin.commit)
    })

    test('refuses another commit', () => {
        const result = checked('0000000000000000000000000000000000000000')
        expect(result.code).not.toBe(0)
        expect(result.stderr).toContain(`pins KWYCKR commit ${pin.commit}`)
    })
})

describe('SiteToolSettings', () => {
    test('reads the launcher flags and keeps the tool arguments', () => {
        const result = settings([
            '--yckr',
            '/opt/yckr',
            '--kw-path',
            '/opt/kwyckr',
            '--kw-commit',
            pin.commit,
            '--port',
            '9'
        ])
        expect(JSON.parse(result.stdout)).toEqual({
            yckr: '/opt/yckr',
            kwPath: '/opt/kwyckr',
            kwCommit: pin.commit,
            rest: ['--port', '9']
        })
    })

    test('refuses a launcher flag without a value', () => {
        const result = settings(['--kw-path'])
        expect(result.code).not.toBe(0)
        expect(result.stderr).toContain('--kw-path needs a value')
    })
})
