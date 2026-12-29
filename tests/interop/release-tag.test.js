import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { ReleaseVersion } from '../../scripts/release/release-version.mjs'

class ReleaseSource {
    static RULE = 'scripts/release/release-version.mjs'
    static PACKAGES = ['package.json', 'explorer/package.json']

    constructor(folder, steps) {
        this.folder = folder
        this.steps = steps
        this.output = path.join(folder, 'step-output')
    }

    static async create(steps) {
        const folder = await mkdtemp(path.join(tmpdir(), 'byckr-release-tag-'))
        const source = new ReleaseSource(folder, steps)
        await mkdir(path.join(folder, 'scripts/release'), { recursive: true })
        await mkdir(path.join(folder, 'explorer'))
        await copyFile(ReleaseSource.RULE, path.join(folder, ReleaseSource.RULE))
        return source
    }

    async write(version, packages) {
        await writeFile(path.join(this.folder, 'VERSION'), `${version}\n`)
        for (const [index, file] of ReleaseSource.PACKAGES.entries()) {
            const text = JSON.stringify({ version: packages[index] })
            await writeFile(path.join(this.folder, file), text)
        }
    }

    tag(name) {
        const identity = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid']
        const unsigned = ['-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false']
        for (const command of [
            ['init', '--quiet'],
            ['commit', '--quiet', '--allow-empty', '--message', 'release'],
            ['tag', name]
        ]) {
            const result = spawnSync('git', [...identity, ...unsigned, ...command], {
                cwd: this.folder,
                encoding: 'utf8'
            })
            expect(result.status, result.stderr).toBe(0)
        }
    }

    async release() {
        const read = await this.#run('read', {})
        const version = read.values.version
        const tag = `v${version}`
        const check = await this.#run('check', { TAG: tag })
        if (check.values.exists === 'true') return { status: 0, tag, publishes: false }
        const form = await this.#run('form', { VERSION: version })
        return { ...form, tag, publishes: form.status === 0 }
    }

    async #run(id, values) {
        await writeFile(this.output, '')
        const step = this.steps.find((step) => step.id === id)
        const result = spawnSync('bash', ['-e', '-c', step?.run ?? 'true'], {
            cwd: this.folder,
            encoding: 'utf8',
            env: {
                ...process.env,
                GIT_CEILING_DIRECTORIES: path.dirname(this.folder),
                GITHUB_OUTPUT: this.output,
                ...values
            }
        })
        const lines = (await readFile(this.output, 'utf8')).trim().split('\n')
        return { ...result, values: Object.fromEntries(lines.map((line) => line.split('='))) }
    }
}

const publish = Bun.YAML.parse(await Bun.file('.github/workflows/publish.yml').text())

describe.skipIf(process.platform === 'win32')('the tag of a release', () => {
    /** @type {ReleaseSource} */
    let source

    beforeEach(async () => {
        source = await ReleaseSource.create(publish.jobs.version.steps)
    })

    afterEach(() => rm(source.folder, { recursive: true, force: true }))

    test.each([
        ['26.12.05.01', '26.12.501'],
        ['26.08.06.01', '26.8.601'],
        ['26.12.03.07-1', '26.12.307-1']
    ])('is v%s when the package files say %s', async (version, packageVersion) => {
        await source.write(version, [packageVersion, packageVersion])
        const result = await source.release()
        expect(result.status, result.stdout).toBe(0)
        expect(result.tag).toBe(`v${version}`)
        expect(result.publishes).toBe(true)
    })

    test.each([
        ['26.12.501', '26.12.501'],
        ['26.12.05.08', '26.12.508'],
        ['26.12.07.01', '26.12.701'],
        ['26.12.5.1', '26.12.501'],
        ['26.53.01', '26.53.01'],
        ['next', 'next'],
        ['', '26.12.501']
    ])('stops the release for the version "%s"', async (version, packageVersion) => {
        await source.write(version, [packageVersion, packageVersion])
        const result = await source.release()
        expect(result.status).toBe(1)
        expect(result.stdout).toContain('::error::VERSION must have the form YY.MM.WW.DD')
    })

    test.each([
        ['package.json', ['26.12.502', '26.12.501']],
        ['explorer/package.json', ['26.12.501', '26.12.05.01']]
    ])('stops the release when %s names another version', async (file, packages) => {
        await source.write('26.12.05.01', packages)
        const result = await source.release()
        expect(result.status).toBe(1)
        expect(result.stdout).toContain(`::error::${file} has the version`)
    })

    test('is not made again for the released version in the old form', async () => {
        await source.write('26.45.07', ['26.45.07', '26.45.07'])
        source.tag('v26.45.07')
        const result = await source.release()
        expect(result.status).toBe(0)
        expect(result.tag).toBe('v26.45.07')
        expect(result.publishes).toBe(false)
    })
})

test('the package files name the date of the VERSION file before a release is merged', async () => {
    const version = (await Bun.file('VERSION').text()).trim()
    const parsed = ReleaseVersion.parse(version)
    const isOldForm = /^\d{2}\.\d{2}\.\d{2}$/.test(version)
    const expected = isOldForm ? version : parsed.threePart()
    expect(isOldForm || parsed.fourPart() === version, version).toBe(true)
    for (const file of ReleaseSource.PACKAGES) {
        expect((await Bun.file(file).json()).version, file).toBe(expected)
    }
})

describe('the release workflows', () => {
    test('check the version form of every new release', () => {
        const step = publish.jobs.version.steps.find((step) => step.id === 'form')
        expect(step?.if).toBe("steps.check.outputs.exists == 'false'")
    })

    test('mark the new release as the latest one, because its number may be smaller', () => {
        const steps = publish.jobs['github-release'].steps
        const step = steps.find((step) => step.run?.includes('draft=false'))
        expect(step.run).toContain('-F draft=false -f make_latest=true')
    })

    test('name the mobile files by the VERSION file, as the release does', async () => {
        for (const file of ['build-aar.mjs', 'build-xcframework.mjs']) {
            const script = await Bun.file(path.join('scripts/mobile', file)).text()
            expect(script).toContain("readFileSync(new URL('../../VERSION', import.meta.url)")
            expect(script).not.toContain('package.json')
        }
    })

    test('publish the browser client under the version of the tag', async () => {
        const pages = Bun.YAML.parse(await Bun.file('.github/workflows/pages.yml').text())
        const steps = pages.jobs.build.steps
        const read = steps.find((step) => step.id === 'package').run
        expect(read).toContain(`version=$(tr -d '[:space:]' < VERSION)`)
        const stage = steps.find((step) => step.name === 'Stage browser assets').run
        const pattern = new RegExp(/grep -Eq '([^']+)'/.exec(stage)[1])
        for (const version of ['26.45.07', '26.12.05.01', '26.12.05.01-1']) {
            expect(version).toMatch(pattern)
        }
        for (const version of ['26.12', '26.12.05.01.1', '../26.12.05', '26.12.05.01-0', '']) {
            expect(version).not.toMatch(pattern)
        }
    })
})
