import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { CargoArtifacts } from '../../scripts/cargo-artifacts.mjs'
import { Byckr } from '../../clients/node/byckr.mjs'
import { createBrowserClient } from '../../src/browser/client.js'
import { mockDirectoryHandle } from './helpers/fsa-mock.js'
import { createTestRoot, testFolder } from '../helpers/root.js'
import { TestSettings } from '../setup/test-settings.js'

const root = await createTestRoot('byckr-fsa-write-')
const settings = await mkdtemp(path.join(testFolder(), 'byckr-settings-'))
const config = path.join(settings, 'application.json')
await writeFile(
    config,
    JSON.stringify({ byckr: { allowSystemDisk: TestSettings.allowSystemDisk() } })
)
const binary = path.resolve(
    process.env.BYCKR_BINARY ??
        CargoArtifacts.path('debug', process.platform === 'win32' ? 'byckr.exe' : 'byckr')
)

afterAll(async () => {
    await rm(root, { recursive: true, force: true })
    await rm(settings, { recursive: true, force: true })
})

describe('desktop engine over a browser-written root (Explorer write mode)', () => {
    test('documents put/patched/deleted by the browser engine read back on desktop', async () => {
        // Browser engine writes directly into the real root (no overlay) —
        // exactly what the Explorer's opt-in write mode does.
        const db = createBrowserClient({
            storage: {
                type: 'fsa',
                handle: mockDirectoryHandle(root),
                access: 'readwrite'
            },
            worker: false
        })
        await db.ready()
        await db.users.create()
        const adaId = await db.users.put({ name: 'Ada', role: 'admin', age: 45 })
        const bobId = await db.users.put({ name: 'Bob', role: 'viewer', age: 30 })
        await db.users.patch(adaId, { role: 'owner' })
        await db.users.delete(bobId)
        await db.close()

        // The desktop engine opens the same root cold.
        const desktop = new Byckr(root, { binary, config, exclusiveRoot: true })
        await desktop.ready
        const inspected = await desktop.inspectCollection('users')
        expect(inspected.exists).toBe(true)

        const ada = (await desktop.getDoc('users', adaId))[adaId]
        expect(ada).toMatchObject({ name: 'Ada', role: 'owner', age: 45 })

        // Browser soft-delete lands in .deleted/ where desktop restore finds it.
        expect((await desktop.getDoc('users', bobId))[bobId]).toBeUndefined()
        await desktop.restoreDoc('users', bobId)
        expect((await desktop.getDoc('users', bobId))[bobId].name).toBe('Bob')

        // Desktop queries over the browser-written data (desktop rebuilds its
        // own index from the documents — files are truth).
        await desktop.rebuildCollection('users')
        const owners = await desktop.findDocs('users', {
            $ops: [{ role: { $eq: 'owner' } }]
        })
        expect(owners[adaId]).toBeDefined()
        await desktop.close()
    })
})
