import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { CargoArtifacts } from '../../scripts/cargo-artifacts.mjs'
import { Byckr } from '../../clients/node/byckr.mjs'
import { createBrowserClient } from '../../src/browser/client.js'
import { mockDirectoryHandle } from './helpers/fsa-mock.js'
import { createTestRoot, testFolder } from '../helpers/root.js'
import { TestSettings } from '../setup/test-settings.js'

async function snapshotTree(dir) {
    const entries = await readdir(dir, { recursive: true })
    return entries.sort().join('\n')
}

async function collect(cursor) {
    const out = {}
    for await (const page of cursor.collect()) Object.assign(out, page)
    return out
}

const root = await createTestRoot('byckr-fsa-')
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

describe('browser engine over a desktop-written root (FSA adapter)', () => {
    test('reads, queries, and stays strictly read-only through the overlay', async () => {
        // Write the root with the desktop engine.
        const desktop = new Byckr(root, { binary, config, exclusiveRoot: true })
        await desktop.ready
        await desktop.createCollection('users')
        const adaId = await desktop.putData('users', { name: 'Ada', role: 'admin', age: 45 })
        await desktop.putData('users', { name: 'Bob', role: 'viewer', age: 30 })
        await desktop.close()

        const before = await snapshotTree(root)

        // Open it with the browser engine via the FSA adapter + overlay.
        const db = createBrowserClient({
            storage: {
                type: 'fsa',
                handle: mockDirectoryHandle(root),
                access: 'overlay'
            },
            worker: false
        })
        await db.ready()

        const inspected = await db.users.inspect()
        expect(inspected.exists).toBe(true)
        expect(inspected.docsStored).toBe(2)

        const manifest = await db.users.get(adaId).once()
        expect(manifest[adaId].name).toBe('Ada')

        // Indexes are accelerators: rebuild into the overlay (RAM), then query.
        await db.users.rebuild()
        const admins = await collect(
            db.users.find({ $ops: [{ role: { $eq: 'admin' } }, { age: { $gte: 40 } }] })
        )
        expect(Object.values(admins).map((doc) => doc.name)).toEqual(['Ada'])

        // The real root is byte-for-byte untouched.
        expect(await snapshotTree(root)).toBe(before)
        await db.close()
    })
})
