import { afterAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dir, '../..')
const installer = path.join(root, 'website/client/shared/assets/install.ps1')
const powershell = Bun.which('pwsh') ?? Bun.which('powershell.exe') ?? Bun.which('powershell')
const behaviorTest = powershell ? test : test.skip
/** @type {string[]} */
const roots = []

class InstallerRun {
    static ASSET = 'byckr-windows-x64.exe'
    static LEGACY_ASSET = 'fylo-windows-x64.exe'
    static BINARY = 'application/octet-stream'
    static TEXT = 'text/plain'
    static PATH_SCOPE = "[Environment]::GetEnvironmentVariable('Path', 'User')"
    static SET_PATH = "[Environment]::SetEnvironmentVariable('Path', $env:NEW_USER_PATH, 'User')"

    static async folder() {
        const temp = await mkdtemp(path.join(os.tmpdir(), 'byckr-windows-installer-'))
        roots.push(temp)
        return temp
    }

    static release(asset, bytes, checksums, checksumsType = InstallerRun.BINARY) {
        return Bun.serve({
            hostname: '127.0.0.1',
            port: 0,
            fetch(request) {
                const pathname = new URL(request.url).pathname
                if (pathname === `/${asset}`) return new Response(bytes)
                if (pathname === '/SHA256SUMS') {
                    return new Response(checksums, { headers: { 'Content-Type': checksumsType } })
                }
                return new Response('not found', { status: 404 })
            }
        })
    }

    static checksumLine(asset, bytes) {
        const digest = new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
        return `${digest}  ${asset}\n`
    }

    static async install(localAppData, port) {
        return InstallerRun.#powershell(
            [
                '-ExecutionPolicy',
                'Bypass',
                '-File',
                installer,
                '-BaseUrl',
                `http://127.0.0.1:${port}`
            ],
            { LOCALAPPDATA: localAppData }
        )
    }

    static async userPath() {
        const result = await InstallerRun.#powershell(['-Command', InstallerRun.PATH_SCOPE], {})
        return result.output.trim()
    }

    static async setUserPath(value) {
        await InstallerRun.#powershell(['-Command', InstallerRun.SET_PATH], {
            NEW_USER_PATH: value
        })
    }

    static async #powershell(args, env) {
        if (!powershell) throw new Error('PowerShell executable is unavailable')
        const proc = Bun.spawn([powershell, '-NoLogo', '-NoProfile', '-NonInteractive', ...args], {
            env: { ...process.env, ...env },
            stdout: 'pipe',
            stderr: 'pipe'
        })
        const [exitCode, stdout, stderr] = await Promise.all([
            proc.exited,
            new Response(proc.stdout).text(),
            new Response(proc.stderr).text()
        ])
        return { exitCode, output: `${stdout}\n${stderr}` }
    }
}

describe('Windows installer integrity', () => {
    afterAll(async () => {
        await Promise.all(roots.map((target) => rm(target, { recursive: true, force: true })))
    })

    test('does not downgrade checksum failures or report success before verifying the executable', async () => {
        const script = await Bun.file(installer).text()

        expect(script).not.toContain('best-effort')
        expect(script).not.toMatch(/catch\s*\{/)
        expect(script).toContain('Checksum metadata does not contain')
        expect(script).toContain('[switch]$VerifyProvenance')
        expect(script).toContain('[string]$BaseUrl')
        expect(script).not.toMatch(/\b(BYCKR|FYLO|YCKR)_[A-Z_]+/)
        expect(script).toContain('gh attestation verify $download --repo $attestationRepo')
        expect(script).toContain("Join-Path $env:LOCALAPPDATA 'Byckr'")
        expect(script).not.toContain('Copy-Item')
        expect(script).toContain('Test-Path -LiteralPath $exe -PathType Leaf')
        expect(script.indexOf('Test-Path -LiteralPath $exe -PathType Leaf')).toBeLessThan(
            script.indexOf('Installed byckr to $exe')
        )
    })

    behaviorTest(
        'fails closed on a checksum mismatch without installing or printing success',
        async () => {
            const temp = await InstallerRun.folder()
            const checksums = InstallerRun.checksumLine(InstallerRun.ASSET, 'original')
            const server = InstallerRun.release(InstallerRun.ASSET, 'tampered', checksums)
            try {
                const result = await InstallerRun.install(temp, server.port)
                expect(result.exitCode).not.toBe(0)
                expect(result.output).toContain('Checksum mismatch')
                expect(result.output).not.toContain('Installed byckr to')
                expect(await readdir(path.join(temp, 'Byckr'))).toEqual([])
            } finally {
                server.stop(true)
            }
        }
    )

    behaviorTest('fails closed when the checksum file does not list the program', async () => {
        const temp = await InstallerRun.folder()
        const checksums = InstallerRun.checksumLine('byckr-linux-x64', 'unlisted')
        const server = InstallerRun.release(InstallerRun.LEGACY_ASSET, 'unlisted', checksums)
        try {
            const result = await InstallerRun.install(temp, server.port)
            expect(result.exitCode).not.toBe(0)
            expect(result.output).toContain('Checksum metadata does not contain')
            expect(result.output).not.toContain('Installed byckr to')
            expect(await readdir(path.join(temp, 'Byckr'))).toEqual([])
        } finally {
            server.stop(true)
        }
    })

    for (const [asset, checksumsType] of [
        [InstallerRun.ASSET, InstallerRun.BINARY],
        [InstallerRun.LEGACY_ASSET, InstallerRun.BINARY],
        [InstallerRun.ASSET, InstallerRun.TEXT]
    ]) {
        behaviorTest(`installs ${asset} with checksums sent as ${checksumsType}`, async () => {
            const temp = await InstallerRun.folder()
            const oldFolder = path.join(temp, 'Fylo')
            await mkdir(oldFolder)
            await writeFile(path.join(oldFolder, 'fylo.exe'), 'old')
            await writeFile(path.join(oldFolder, 'byckr.exe'), 'old')
            const bytes = 'verified replacement'
            const checksums = InstallerRun.checksumLine(asset, bytes)
            const server = InstallerRun.release(asset, bytes, checksums, checksumsType)
            const before = await InstallerRun.userPath()
            try {
                await InstallerRun.setUserPath(`${before};${oldFolder}`)
                const result = await InstallerRun.install(temp, server.port)
                expect(result.output).toContain('Installed byckr to')
                expect(result.exitCode).toBe(0)
                expect(await readdir(temp)).not.toContain('Fylo')
                expect(await readdir(path.join(temp, 'Byckr'))).toEqual(['byckr.exe'])
                expect(await Bun.file(path.join(temp, 'Byckr', 'byckr.exe')).text()).toBe(bytes)
                const entries = (await InstallerRun.userPath()).split(';')
                expect(entries).toContain(path.join(temp, 'Byckr'))
                expect(entries).not.toContain(oldFolder)
            } finally {
                await InstallerRun.setUserPath(before)
                server.stop(true)
            }
        })
    }

    behaviorTest('keeps a file of the user in the old folder', async () => {
        const temp = await InstallerRun.folder()
        const oldFolder = path.join(temp, 'Fylo')
        await mkdir(oldFolder)
        await writeFile(path.join(oldFolder, 'fylo.exe'), 'old')
        await writeFile(path.join(oldFolder, 'notes.txt'), 'mine')
        const checksums = InstallerRun.checksumLine(InstallerRun.ASSET, 'new')
        const server = InstallerRun.release(InstallerRun.ASSET, 'new', checksums)
        const before = await InstallerRun.userPath()
        try {
            const result = await InstallerRun.install(temp, server.port)
            expect(result.exitCode).toBe(0)
            expect(await readdir(oldFolder)).toEqual(['notes.txt'])
        } finally {
            await InstallerRun.setUserPath(before)
            server.stop(true)
        }
    })
})
