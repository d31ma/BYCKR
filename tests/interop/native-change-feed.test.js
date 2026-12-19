import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { CargoArtifacts } from '../../scripts/cargo-artifacts.mjs'
import { Byckr } from '../../clients/node/byckr.mjs'
import { createBrowserClient } from '../../src/browser/client.js'
import { mockDirectoryHandle } from '../browser/helpers/fsa-mock.js'
import { createTestRoot, testFolder } from '../helpers/root.js'
import { TestSettings } from '../setup/test-settings.js'

class NativeChangeFeedSamples {
    static collection = 'notes'

    static binary = path.resolve(
        process.env.BYCKR_BINARY ??
            CargoArtifacts.path('debug', process.platform === 'win32' ? 'byckr.exe' : 'byckr')
    )

    /** @param {string} root @param {(byckr: Byckr) => Promise<void>} body */
    static async withNative(root, body) {
        const binary = NativeChangeFeedSamples.binary
        const byckr = new Byckr(root, { binary, config, exclusiveRoot: true })
        await byckr.ready
        try {
            await body(byckr)
        } finally {
            await byckr.close()
        }
    }

    /** @param {string} root */
    static async browser(root) {
        const db = createBrowserClient({
            storage: { type: 'fsa', handle: mockDirectoryHandle(root), access: 'readwrite' },
            worker: false
        })
        await db.ready()
        return db
    }

    /** @param {{ id: string, kind: string }[]} changes */
    static sorted(changes) {
        return [...changes].sort((left, right) => left.id.localeCompare(right.id))
    }

    /** @param {string} root */
    static async journal(root) {
        const collection = NativeChangeFeedSamples.collection
        const file = path.join(root, '.collections', collection, 'events', `${collection}.ndjson`)
        return await readFile(file, 'utf8')
    }
}

const root = await createTestRoot('byckr-native-feed-')
const settings = await mkdtemp(path.join(testFolder(), 'byckr-settings-'))
const config = path.join(settings, 'application.json')
await writeFile(
    config,
    JSON.stringify({ byckr: { allowSystemDisk: TestSettings.allowSystemDisk() } })
)
const collection = NativeChangeFeedSamples.collection

afterAll(async () => {
    await rm(root, { recursive: true, force: true })
    await rm(settings, { recursive: true, force: true })
})

describe('the JavaScript change feed over a root the native engine writes', () => {
    test('reports native puts, updates and deletes once, and its own writes after them', async () => {
        const ids = []
        await NativeChangeFeedSamples.withNative(root, async (byckr) => {
            await byckr.createCollection(collection)
            ids.push(await byckr.putData(collection, { title: 'first' }))
            ids.push(await byckr.putData(collection, { title: 'second' }))
            ids.push(await byckr.putData(collection, { title: 'third' }))
        })

        const browser = await NativeChangeFeedSamples.browser(root)
        const first = await browser[collection].changes(null)
        expect(NativeChangeFeedSamples.sorted(first.changes)).toEqual(
            NativeChangeFeedSamples.sorted(ids.map((id) => ({ id, kind: 'put' })))
        )
        expect(first.more).toBe(false)
        const repeated = await browser[collection].changes(first.cursor)
        expect(repeated.changes).toEqual([])
        await browser.close()

        let added = ''
        await NativeChangeFeedSamples.withNative(root, async (byckr) => {
            await byckr.patchDoc(collection, ids[1], { title: 'second, changed' })
            await byckr.delDoc(collection, ids[2])
            added = await byckr.putData(collection, { title: 'fourth' })
        })

        const reopened = await NativeChangeFeedSamples.browser(root)
        const second = await reopened[collection].changes(first.cursor)
        expect(NativeChangeFeedSamples.sorted(second.changes)).toEqual(
            NativeChangeFeedSamples.sorted([
                { id: ids[1], kind: 'put' },
                { id: ids[2], kind: 'delete' },
                { id: added, kind: 'put' }
            ])
        )
        const third = await reopened[collection].changes(second.cursor)
        expect(third.changes).toEqual([])
        expect(third.cursor).toBe(second.cursor)

        const own = await reopened[collection].put({ title: 'from the browser' })
        const fourth = await reopened[collection].changes(second.cursor)
        expect(fourth.changes).toEqual([{ id: own, kind: 'put' }])
        await reopened.close()

        const lines = (await NativeChangeFeedSamples.journal(root)).trim().split('\n')
        expect(lines).toHaveLength(7)
    })
})
