import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

class ReleasedSite {
    static VERSION = '26.12.05.01'
    static SETTINGS = 'ops/web-release.json'
    static ZIP = `byckr-site-${ReleasedSite.VERSION}.zip`
    static FAKE_GH = `#!/bin/sh
echo "$*" > "$GH_CALL"
printf 'site' > "site/$ZIP"
(cd site && shasum -a 256 "$ZIP" > "$ZIP.sha256")
`
    static FAKE_SHA256SUM = '#!/bin/sh\nexec shasum -a 256 "$@"\n'

    constructor(folder, script) {
        this.folder = folder
        this.script = script
        this.programs = path.join(folder, 'fake')
        this.call = path.join(folder, 'gh-call')
        this.output = path.join(folder, 'output')
        this.repository = path.join(folder, 'repository')
    }

    static async create(script) {
        const folder = await mkdtemp(path.join(tmpdir(), 'byckr-site-start-'))
        const site = new ReleasedSite(folder, script)
        await mkdir(site.programs)
        await mkdir(path.join(site.repository, 'ops'), { recursive: true })
        await site.#program('gh', ReleasedSite.FAKE_GH)
        await site.#program('sha256sum', ReleasedSite.FAKE_SHA256SUM)
        await copyFile(ReleasedSite.SETTINGS, path.join(site.repository, ReleasedSite.SETTINGS))
        site.#git('init', '--quiet')
        site.#git('add', '.')
        site.#git('commit', '--quiet', '--message', 'release')
        site.#git('tag', `v${ReleasedSite.VERSION}`)
        site.#git('remote', 'add', 'origin', site.repository)
        site.commit = site.#git('rev-parse', 'HEAD').trim()
        return site
    }

    async resolve(version) {
        await writeFile(this.output, '')
        const result = spawnSync('bash', ['-c', this.script], {
            cwd: this.repository,
            encoding: 'utf8',
            env: {
                ...process.env,
                PATH: `${this.programs}${path.delimiter}${process.env.PATH}`,
                VERSION: version,
                ZIP: ReleasedSite.ZIP,
                GH_CALL: this.call,
                GITHUB_OUTPUT: this.output,
                GITHUB_REPOSITORY: 'owner/repository'
            }
        })
        return { ...result, output: await readFile(this.output, 'utf8') }
    }

    async #program(name, text) {
        await writeFile(path.join(this.programs, name), text)
        await chmod(path.join(this.programs, name), 0o755)
    }

    #git(...values) {
        const identity = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid']
        const unsigned = ['-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false']
        const result = spawnSync('git', [...identity, ...unsigned, ...values], {
            cwd: this.repository,
            encoding: 'utf8'
        })
        expect(result.stderr).toBe('')
        return result.stdout
    }
}

const deploy = Bun.YAML.parse(await Bun.file('.github/workflows/site-deploy.yml').text())

describe('the start of a website deployment', () => {
    test('is only by hand, for a deployment and for a rollback', () => {
        expect(Object.keys(deploy.on)).toEqual(['workflow_dispatch'])
        const { action, version } = deploy.on.workflow_dispatch.inputs
        expect(action.required).toBe(true)
        expect(action.options).toEqual(['deploy', 'rollback'])
        expect(version.type).toBe('string')
        expect(deploy.jobs.resolve.if).toBe("inputs.action == 'deploy'")
        expect(deploy.jobs.rollback.if).toContain("inputs.action == 'rollback'")
        expect(deploy.jobs['deploy-production'].needs).toBe('resolve')
    })

    test('is not in the release workflow', async () => {
        const publish = await Bun.file('.github/workflows/publish.yml').text()
        expect(publish).not.toContain('site-deploy')
        expect(publish).not.toContain('gh workflow run')
        expect(publish).not.toContain('amplify-release')
    })
})

describe.skipIf(process.platform === 'win32')('the released website zip', () => {
    /** @type {ReleasedSite} */
    let site

    beforeAll(async () => {
        const step = deploy.jobs.resolve.steps.find((step) => step.id === 'release')
        expect(step.env.VERSION).toBe('${{ inputs.version }}')
        site = await ReleasedSite.create(step.run)
    })

    afterAll(() => rm(site.folder, { recursive: true, force: true }))

    test('is the one of the version that the person names', async () => {
        const result = await site.resolve(ReleasedSite.VERSION)
        expect(result.status, result.stderr).toBe(0)
        expect(await readFile(site.call, 'utf8')).toStartWith(
            `release download v${ReleasedSite.VERSION} --repo owner/repository`
        )
        expect(result.output).toContain(`version=${ReleasedSite.VERSION}\n`)
        expect(result.output).toContain(`commit=${site.commit}\n`)
        expect(result.output).toContain('production=true\n')
        expect(result.output).toMatch(/^sha256=[0-9a-f]{64}$/m)
    })

    test.each(['', '26.12.05.02', '26.12.501'])(
        'is not deployed for the version "%s"',
        async (version) => {
            const result = await site.resolve(version)
            expect(result.status).toBe(1)
            expect(result.stdout).toContain(`::error::Release tag v${version} does not exist.`)
            expect(result.output).toBe('')
        }
    )
})
