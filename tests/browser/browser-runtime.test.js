import { describe, expect, test } from 'bun:test'
import { shardOf } from '../../src/core/shard.js'
import path from 'node:path'
import TTID from '../../src/browser/vendor/ttid.mjs'
import byckr, {
    CollectionNotFoundError,
    createBrowserClient,
    createBrowserByckr
} from '../../src/browser/index.js'
import { createMemoryFilesystem } from '../../src/browser/core/memory-filesystem.js'
import { runBrowserRequest } from '../../src/browser/core/protocol.js'
import { readableBridgePath, relativeBridgePath } from '../../src/browser/opfs-bridge.mjs'
import { runBrowserConformance } from './helpers/conformance.js'

describe('browser runtime', () => {
    test('browser engine host paths stay inside the granted root', () => {
        expect(relativeBridgePath('/byckr/root/docs/record.json', '/byckr/root')).toBe(
            'docs/record.json'
        )
        expect(relativeBridgePath('/byckr/root', '/byckr/root')).toBe('')
        expect(relativeBridgePath('/byckr/.root.fylo-root-owner.lock.json', '/byckr/root')).toBe(
            '.root.fylo-root-owner.lock.json'
        )
        expect(relativeBridgePath('/byckr/.root.fylo-root-owner.lock', '/byckr/root')).toBe(
            '.root.fylo-root-owner.lock'
        )
        expect(relativeBridgePath('/byckr/.root.fylo-root-owner.claim.12', '/byckr/root')).toBe(
            '.root.fylo-root-owner.claim.12'
        )
        expect(() =>
            relativeBridgePath('/byckr/.root.fylo-root-owner.claim.x', '/byckr/root')
        ).toThrow('escapes the granted root')
        expect(() =>
            relativeBridgePath('/byckr/.other.fylo-root-owner.lock', '/byckr/root')
        ).toThrow('escapes the granted root')
        expect(() => relativeBridgePath('/byckr', '/byckr/root')).toThrow(
            'escapes the granted root'
        )
        expect(() => relativeBridgePath('/byckr/root-other/record.json', '/byckr/root')).toThrow(
            'escapes the granted root'
        )
        expect(() => relativeBridgePath('/byckr/root/../other', '/byckr/root')).toThrow(
            'traversal component'
        )
    })

    test('the root lease folder reads as the root, for open, stat and readDir only', () => {
        expect(readableBridgePath('/byckr', '/byckr/root')).toBe('')
        expect(readableBridgePath('/', '/byckr')).toBe('')
        expect(readableBridgePath('/byckr/root/docs', '/byckr/root')).toBe('docs')
        expect(readableBridgePath('/', '/')).toBe('')
        expect(() => readableBridgePath('/byckr/other', '/byckr/root')).toThrow(
            'escapes the granted root'
        )
    })

    test('reference browser runtime satisfies the browser conformance contract', async () => {
        const result = await runBrowserConformance(() => createBrowserByckr({ worker: false }))
        expect(result.userId).toBeString()
        expect(result.orderId).toBeString()
    })

    test('browser export bundles for browser target without Bun or Node builtins', async () => {
        const result = await Bun.build({
            entrypoints: [path.resolve('src/browser/index.js')],
            target: 'browser',
            format: 'esm'
        })
        expect(result.success).toBe(true)
        const combined = (await Promise.all(result.outputs.map((output) => output.text()))).join(
            '\n'
        )
        expect(combined).not.toContain('Bun.')
        expect(combined).not.toContain('node:')
        expect(combined).not.toContain('node:fs')
        expect(combined).not.toContain('node:path')
        expect(combined).not.toContain('process.env')
        expect(combined).not.toContain('Cipher.configure')
    })

    test('strict WORM mode remains write-once in the browser runtime', async () => {
        const byckr = createBrowserByckr({ worker: false, worm: { mode: 'strict' } })
        await byckr['worm-docs'].create()
        const id = await byckr['worm-docs'].put({ title: 'Immutable' })

        await expect(byckr['worm-docs'].patch(id, { title: 'Changed' })).rejects.toThrow(
            'Update is not allowed in WORM mode'
        )
        await expect(byckr['worm-docs'].delete(id)).rejects.toThrow(
            'Delete is not allowed in WORM mode'
        )
        expect((await byckr['worm-docs'].latest(id))[id].title).toBe('Immutable')
    })

    test('browser facade can use an injected per-document filesystem', async () => {
        const fs = createMemoryFilesystem()
        const byckr = createBrowserByckr({ worker: false, fs })
        await byckr.users.create()
        const id = await byckr.users.put({ name: 'Lin' })

        expect(await fs.exists(`/.collections/users/docs/${shardOf(id)}/${id}.json`)).toBe(true)
        expect(await fs.exists('/.collections/users/collection.json')).toBe(false)
    })

    test('File System Access storage requires a directory handle', () => {
        expect(() =>
            createBrowserByckr({
                worker: false,
                storage: /** @type {any} */ ({ type: 'fsa', handle: { kind: 'file' } })
            })
        ).toThrow('requires a directory handle')
    })

    test('browser SQL supports non-executing EXPLAIN plans', async () => {
        const local = createBrowserByckr({ worker: false })
        await local.people.create()
        await local.people.put({ name: 'Ada' })

        const plan = await local._sql("EXPLAIN SELECT * FROM people WHERE name = 'Ada'")
        expect(plan).toMatchObject({
            operation: 'SELECT',
            collection: 'people',
            executed: false
        })
        expect(plan.access.some((step) => step.kind === 'prefix-index')).toBe(true)
    })

    test('browser collection facades fail closed when the collection does not exist', async () => {
        const byckr = createBrowserByckr({ worker: false })
        const missing = `missing${Date.now()}`
        const id = TTID.generate()

        expect((await byckr[missing].inspect()).exists).toBe(false)
        await expect(byckr[missing].put({ name: 'No collection' })).rejects.toBeInstanceOf(
            CollectionNotFoundError
        )
        await expect(byckr[missing].get(id).once()).rejects.toBeInstanceOf(CollectionNotFoundError)
        await expect(Array.fromAsync(byckr[missing].find({}).collect())).rejects.toBeInstanceOf(
            CollectionNotFoundError
        )
        await expect(byckr[missing].delete(id)).rejects.toBeInstanceOf(CollectionNotFoundError)
        await byckr[missing].create()
        expect((await byckr[missing].inspect()).exists).toBe(true)
    })

    test('worker protocol rejects present non-object initial metadata atomically', async () => {
        const local = createBrowserByckr({ worker: false })
        await local.people.create()
        const id = TTID.generate()
        const response = await runBrowserRequest(local.core, {
            op: 'putData',
            collection: 'people',
            data: { [id]: { name: 'Must not persist' } },
            meta: /** @type {any} */ ([])
        })

        expect(response.ok).toBe(false)
        expect(response.error?.message).toContain('field "meta" must be an object')
        expect(await local.people.get(id).once()).toEqual({})

        const undefinedId = TTID.generate()
        const undefinedResponse = await runBrowserRequest(local.core, {
            op: 'putData',
            collection: 'people',
            data: { [undefinedId]: { name: 'Must not persist either' } },
            meta: /** @type {any} */ (undefined)
        })
        expect(undefinedResponse.ok).toBe(false)
        expect(await local.people.get(undefinedId).once()).toEqual({})
    })

    test('direct browser runtime exposes collection subscriptions', async () => {
        const byckr = createBrowserByckr({ worker: false })
        await byckr.users.create()
        const events = []
        const unsubscribe = byckr.users.subscribe((event) => events.push(event))

        const id = await byckr.users.put({ name: 'Sub' })
        unsubscribe()

        expect(events).toHaveLength(1)
        expect(events[0]).toMatchObject({ action: 'insert', id })
    })

    test('top-level browser default exposes direct collection facades', async () => {
        const collection = `users${Date.now()}`
        await byckr.collection(collection).create()
        const id = await byckr[collection].put({ name: 'Default browser import' })

        const found = await byckr[collection].get(id).once()
        expect(found[id].name).toBe('Default browser import')
    })

    test('top-level browser factory defaults to memory when OPFS is unavailable', async () => {
        const local = createBrowserClient({ worker: false })
        await local.users.create()
        const id = await local.users.put({ name: 'Memory fallback' })

        expect(local.options.storage).toBe('memory')
        expect((await local.users.latest(id))[id].name).toBe('Memory fallback')
    })
})
