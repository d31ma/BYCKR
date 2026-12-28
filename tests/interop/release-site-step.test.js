import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

class SiteBuildJobs {
    static WORKFLOWS = ['.github/workflows/ci.yml', '.github/workflows/publish.yml']
    static BUILDS_SITE = /cd website\b.*bun run bundle|bun run test:interop/
    static PREPARE = 'sh ./scripts/prepare-site-tools.sh'

    static async all() {
        const workflows = await Promise.all(SiteBuildJobs.WORKFLOWS.map(SiteBuildJobs.#jobs))
        return workflows.flat()
    }

    static async #jobs(file) {
        const workflow = Bun.YAML.parse(await Bun.file(file).text())
        return Object.entries(workflow.jobs)
            .map(([name, job]) => SiteBuildJobs.#job(`${file} ${name}`, job.steps ?? []))
            .filter((job) => job.build !== -1)
    }

    static #job(name, steps) {
        return {
            name,
            prepare: SiteBuildJobs.#step(steps, (run) => run.includes(SiteBuildJobs.PREPARE)),
            build: SiteBuildJobs.#step(steps, (run) => SiteBuildJobs.BUILDS_SITE.test(run))
        }
    }

    static #step(steps, matches) {
        return steps.findIndex((step) => matches(step.run ?? ''))
    }
}

class ScriptsCopy {
    static FILES = [
        'install-vendor-bins.sh',
        'prepare-site-tools.sh',
        'kwyckr-pin.json',
        'yckr-pin.json'
    ]
    static FAKE_CARGO = `#!/bin/sh
echo "$*" >> "$CARGO_CALLS"
while [ "$1" != --root ]; do shift; done
mkdir -p "$2/bin"
version=$(sed -n 's/^ *"version": *"\\(.*\\)".*/\\1/p' "$PINS/$4-pin.json")
printf '#!/bin/sh\\necho "%s"\\n' "\${FAKE_VERSION:-$version}" > "$2/bin/$4"
`

    constructor(folder) {
        this.folder = folder
        this.programs = path.join(folder, 'bin')
        this.calls = path.join(folder, 'cargo-calls')
    }

    static async create() {
        const copy = new ScriptsCopy(await mkdtemp(path.join(tmpdir(), 'byckr-site-tools-')))
        await mkdir(path.join(copy.folder, 'fake'))
        for (const file of ScriptsCopy.FILES) {
            await copyFile(path.join('scripts', file), path.join(copy.folder, file))
        }
        const cargo = path.join(copy.folder, 'fake', 'cargo')
        await writeFile(cargo, ScriptsCopy.FAKE_CARGO)
        await chmod(cargo, 0o755)
        return copy
    }

    run(script, values = [], fakeVersion = '') {
        return spawnSync('sh', [path.join(this.folder, script), ...values], {
            encoding: 'utf8',
            env: {
                ...process.env,
                PATH: `${path.join(this.folder, 'fake')}${path.delimiter}${process.env.PATH}`,
                TMPDIR: this.folder,
                PINS: this.folder,
                CARGO_CALLS: this.calls,
                FAKE_VERSION: fakeVersion,
                BYCKR_VENDOR_BIN_DIR: this.programs
            }
        })
    }
}

describe('jobs that build the website', () => {
    test('prepare the pinned site tools in an earlier step', async () => {
        const jobs = await SiteBuildJobs.all()
        expect(jobs.map((job) => job.name)).toEqual([
            '.github/workflows/ci.yml binary-interop',
            '.github/workflows/publish.yml binary-interop',
            '.github/workflows/publish.yml release-assets'
        ])
        for (const job of jobs) {
            expect(job.prepare, job.name).toBeGreaterThan(-1)
            expect(job.prepare, job.name).toBeLessThan(job.build)
        }
    })

    test('get the launcher from one full commit of its public repository', async () => {
        const pin = await Bun.file('scripts/yckr-pin.json').json()
        expect(pin.repository).toBe('https://github.com/d31ma/YCKR')
        expect(pin.commit).toMatch(/^[0-9a-f]{40}$/)
        expect(pin.version).toMatch(/^yckr \S+$/)
    })
})

describe.skipIf(process.platform === 'win32')('site tool scripts', () => {
    /** @type {ScriptsCopy} */
    let copy

    beforeAll(async () => {
        copy = await ScriptsCopy.create()
    })

    afterAll(() => rm(copy.folder, { recursive: true, force: true }))

    test('build both pinned programs and name them for the site build', async () => {
        const kwyckr = await Bun.file('scripts/kwyckr-pin.json').json()
        const yckr = await Bun.file('scripts/yckr-pin.json').json()

        const result = copy.run('prepare-site-tools.sh')

        expect(result.stderr).toBe('')
        expect(result.status).toBe(0)
        const [first, second] = (await readFile(copy.calls, 'utf8')).trim().split('\n')
        expect(first).toStartWith(
            `install --locked --git ${kwyckr.repository} --rev ${kwyckr.commit} --root `
        )
        expect(first).toEndWith('--bin kwyckr kwyckr-cli')
        expect(second).toStartWith(
            `install --locked --git ${yckr.repository} --rev ${yckr.commit} --root `
        )
        expect(second).toEndWith('--bin yckr yckr')
        expect(await Bun.file(path.join(copy.folder, 'site-tools.local.json')).json()).toEqual({
            yckr: path.join(copy.programs, 'yckr'),
            kwPath: path.join(copy.programs, 'kwyckr'),
            kwCommit: kwyckr.commit
        })
    })

    test('refuse a program that reports another version', () => {
        const result = copy.run('install-vendor-bins.sh', ['yckr'], 'yckr 0.0.0')
        expect(result.status).toBe(1)
        expect(result.stderr).toContain('reports version yckr 0.0.0')
    })

    test('refuse a program without a pin', () => {
        const result = copy.run('install-vendor-bins.sh', ['other'])
        expect(result.status).toBe(2)
        expect(result.stderr).toContain('Unknown vendor binary other')
    })
})
