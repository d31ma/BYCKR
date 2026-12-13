import { spawn } from 'node:child_process'
import { SiteArtifacts } from './site-artifacts.mjs'
import { KwyckrPin } from './kwyckr-pin.mjs'
import { SiteToolSettings } from './site-tool-settings.mjs'

class SiteCommand {
    static async run() {
        const [command, ...values] = process.argv.slice(2)
        if (!['bundle', 'preview'].includes(command)) {
            throw new Error(
                'Usage: run-site.mjs <bundle|preview> [--yckr <file>] [--kw-path <file> --kw-commit <sha>] [options]'
            )
        }
        const settings = SiteToolSettings.read(values)
        const output = settings.rest.some(
            (value) => value === '--out-dir' || value.startsWith('--out-dir=')
        )
            ? []
            : ['--out-dir', SiteArtifacts.web()]
        const child = spawn(
            settings.yckr,
            [...SiteCommand.launcher(settings), command, ...output, ...settings.rest],
            { stdio: 'inherit', env: process.env }
        )
        for (const signal of ['SIGINT', 'SIGTERM']) {
            process.on(signal, () => child.kill(signal))
        }
        child.once('error', (error) => {
            throw error
        })
        child.once('exit', (code) => process.exit(code ?? 1))
    }

    /**
     * @param {{kwPath: string | undefined, kwCommit: string | undefined}} settings
     * @returns {string[]}
     */
    static launcher(settings) {
        if (settings.kwPath === undefined) return ['--kw']
        KwyckrPin.checked(settings.kwCommit)
        return ['--kw', '--kw-path', settings.kwPath]
    }
}

await SiteCommand.run()
