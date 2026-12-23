import { expect, test } from 'bun:test'
import path from 'node:path'

const script = path.resolve('scripts/ci/windows-lane.sh')
const onWindows = process.platform === 'win32'

/**
 * @param {string} disk
 * @returns {{ status: number, errors: string }}
 */
function windowsLane(disk) {
    const result = Bun.spawnSync(['bash', script, '--', 'none.ps1'], {
        env: {
            ...process.env,
            BYCKR_PRODUCTION_VOLUMES: '/Volumes/ProductionA',
            BYCKR_WINDOWS_TEST_DISK: disk
        },
        stdout: 'pipe',
        stderr: 'pipe'
    })
    return { status: result.exitCode, errors: result.stderr.toString() }
}

test.skipIf(onWindows).each([
    ['', 'BYCKR_WINDOWS_TEST_DISK is not set'],
    ['/Volumes/ProductionA/fylo-test/x.raw', 'is on a production volume'],
    ['/Volumes/TestDisk/other/x.raw', 'is not a .raw file in'],
    ['/Volumes/NoSuchTestDisk/fylo-test/x.raw', 'does not exist']
])('windows-lane.sh refuses the test disk "%s" before it starts the VM', (disk, reason) => {
    const result = windowsLane(disk)
    expect(result.status).toBe(1)
    expect(result.errors).toContain(reason)
})
