import { expect, test } from 'bun:test'

class FfiSmokeScript {
    static COMMAND = [process.execPath, 'run', 'test:ffi']
    static BUILD_TIMEOUT_MS = 900_000
    static HAS_NO_LINK_LINE = process.platform === 'win32'

    /**
     * @returns {{ status: number, output: string, errors: string }}
     */
    static run() {
        const result = Bun.spawnSync(FfiSmokeScript.COMMAND, { stdout: 'pipe', stderr: 'pipe' })
        return {
            status: result.exitCode,
            output: result.stdout.toString(),
            errors: result.stderr.toString()
        }
    }
}

test.skipIf(FfiSmokeScript.HAS_NO_LINK_LINE)(
    'a C program links the C library and passes every check of test:ffi',
    () => {
        const result = FfiSmokeScript.run()
        expect(result.status, `${result.errors}\n${result.output}`).toBe(0)
        expect(result.output).toContain('byckr C smoke: all checks passed')
    },
    FfiSmokeScript.BUILD_TIMEOUT_MS
)
