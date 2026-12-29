import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

class ReleaseFolder {
    static PROGRAMS = [
        'byckr-linux-arm64',
        'byckr-linux-x64',
        'byckr-macos-arm64',
        'byckr-macos-x64',
        'byckr-windows-x64.exe'
    ]
    static SITE = 'byckr-site-26.12.05.01.zip'
    static FAKE_SHA256SUM = '#!/bin/sh\nexec shasum -a 256 "$@"\n'

    constructor(folder, script) {
        this.folder = folder
        this.script = script
        this.programs = path.join(folder, 'fake')
        this.assets = path.join(folder, 'release-assets')
    }

    static async create() {
        const workflow = Bun.YAML.parse(await Bun.file('.github/workflows/publish.yml').text())
        const steps = workflow.jobs['release-assets'].steps
        const step = steps.find((step) => /for binary in byckr-linux-arm64/.test(step.run ?? ''))
        const folder = await mkdtemp(path.join(tmpdir(), 'byckr-checksum-files-'))
        const release = new ReleaseFolder(folder, step.run)
        await mkdir(release.programs)
        await mkdir(release.assets)
        const tool = path.join(release.programs, 'sha256sum')
        await writeFile(tool, ReleaseFolder.FAKE_SHA256SUM)
        await chmod(tool, 0o755)
        for (const name of ReleaseFolder.PROGRAMS) await release.write(name, name)
        await release.write(ReleaseFolder.SITE, ReleaseFolder.SITE)
        return release
    }

    static line(name) {
        return `${createHash('sha256').update(name).digest('hex')}  ${name}\n`
    }

    write(name, text) {
        return writeFile(path.join(this.assets, name), text)
    }

    read(name) {
        return readFile(path.join(this.assets, name), 'utf8')
    }

    run() {
        return spawnSync('bash', ['-c', this.script], {
            cwd: this.assets,
            encoding: 'utf8',
            env: {
                ...process.env,
                PATH: `${this.programs}${path.delimiter}${process.env.PATH}`
            }
        })
    }
}

test('the website zip gets its hash, two spaces and its name', async () => {
    const publish = await Bun.file('.github/workflows/publish.yml').text()
    expect(publish).toContain('echo "$checksum  $zip_name" > "release-assets/$zip_name.sha256"')
})

describe.skipIf(process.platform === 'win32')('the checksum files of a release', () => {
    /** @type {ReleaseFolder} */
    let release

    beforeAll(async () => {
        release = await ReleaseFolder.create()
    })

    afterAll(() => rm(release.folder, { recursive: true, force: true }))

    test('hold the hash, two spaces and the file name of each executable', async () => {
        const site = `${ReleaseFolder.SITE}.sha256`
        await release.write(site, ReleaseFolder.line(ReleaseFolder.SITE))
        const result = release.run()
        expect(result.status, result.stderr).toBe(0)
        for (const name of ReleaseFolder.PROGRAMS) {
            expect(await release.read(`${name}.sha256`)).toBe(ReleaseFolder.line(name))
        }
    })

    test('stop the release when one of them has another form', async () => {
        const site = `${ReleaseFolder.SITE}.sha256`
        const hash = ReleaseFolder.line(ReleaseFolder.SITE).split(' ')[0]
        await release.write(site, `${hash}\n`)
        expect(release.run().status).not.toBe(0)
    })
})
