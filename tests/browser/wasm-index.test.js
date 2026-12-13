import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { BrowserCore } from '../../src/browser/core/engine.js'
import { createMemoryFilesystem } from '../../src/browser/core/memory-filesystem.js'
import { ByckrWasmError, WasmIndexScanner } from '../../src/browser/wasm/index-scanner.js'
import { TestSettings } from '../setup/test-settings.js'

const DECODER = new TextDecoder()

class TestIndexScanner {
    constructor() {
        this.loads = 0
        this.snapshot = new Uint8Array(0)
    }

    loadSnapshot(snapshot) {
        this.loads++
        this.snapshot = snapshot.slice()
    }

    scanQueries(queries) {
        let candidates = null
        const keys = DECODER.decode(this.snapshot).split('\n').filter(Boolean)
        for (const query of queries) {
            const next = new Set()
            for (const key of keys) {
                if (!key.startsWith(query.prefix)) continue
                if (!includeRange(key, query.range)) continue
                next.add(key.slice(key.lastIndexOf('/') + 1))
            }
            candidates =
                candidates === null
                    ? next
                    : new Set([...candidates].filter((docId) => next.has(docId)))
        }
        return [...(candidates ?? [])]
    }
}

class TestIndexScannerFactory {
    constructor(error) {
        this.error = error
        this.scanners = []
    }

    async ready() {
        if (this.error) throw this.error
    }

    async create() {
        if (this.error) throw this.error
        const scanner = new TestIndexScanner()
        this.scanners.push(scanner)
        return scanner
    }
}

describe('browser Wasm index integration', () => {
    test('executes the versioned compiled Wasm module against the golden query fixture', async () => {
        const wasmUrl = new URL('../../dist-web/byckr-index.wasm', import.meta.url)
        if (!existsSync(wasmUrl)) {
            if (TestSettings.switch(['test', 'require', 'wasm'])) {
                throw new Error('dist-web/byckr-index.wasm is required by this test run')
            }
            return
        }
        const fixture = await Bun.file(
            new URL('../fixtures/rust-query-v1.json', import.meta.url)
        ).json()
        const module = await WebAssembly.compile(readFileSync(wasmUrl))
        const instance = await WebAssembly.instantiate(module, {})
        const scanner = new WasmIndexScanner(instance)
        try {
            scanner.loadSnapshot(new TextEncoder().encode(fixture.snapshot))
            for (const testCase of fixture.cases) {
                expect(scanner.scanQueries(testCase.queries)).toEqual(testCase.expected)
            }
        } finally {
            scanner.close()
        }
    })

    test('rejects an incompatible Wasm ABI before copying memory', () => {
        const memory = new WebAssembly.Memory({ initial: 1 })
        expect(
            () =>
                new WasmIndexScanner(
                    /** @type {WebAssembly.Instance} */ ({
                        exports: {
                            memory,
                            abi_version: () => 2,
                            allocate() {},
                            deallocate() {},
                            load_snapshot() {},
                            scan_queries() {}
                        }
                    })
                )
        ).toThrow('Unsupported BYCKR Wasm index ABI 2; expected 1')
    })

    test('rejects an invalid snapshot with a stable fallback reason', async () => {
        const wasmUrl = new URL('../../dist-web/byckr-index.wasm', import.meta.url)
        if (!existsSync(wasmUrl)) return
        const module = await WebAssembly.compile(readFileSync(wasmUrl))
        const scanner = new WasmIndexScanner(await WebAssembly.instantiate(module, {}))
        try {
            expect(() => scanner.loadSnapshot(new TextEncoder().encode('z/doc\na/doc\n'))).toThrow(
                '[EWASM_SNAPSHOT]'
            )
        } finally {
            scanner.close()
        }
    })

    test('maps invalid allocator regions to a stable memory failure', () => {
        const memory = new WebAssembly.Memory({ initial: 1 })
        const scanner = new WasmIndexScanner(
            /** @type {WebAssembly.Instance} */ ({
                exports: {
                    memory,
                    abi_version: () => 1,
                    allocate: () => memory.buffer.byteLength,
                    deallocate() {},
                    load_snapshot: () => 0,
                    scan_queries: () => 0
                }
            })
        )
        expect(() => scanner.loadSnapshot(new Uint8Array([1]))).toThrow('[EWASM_MEMORY]')
    })

    test('propagates the worker build token to the default Wasm URL', async () => {
        const token = 'v=release-test'
        const module = await import(`../../src/browser/wasm/index-scanner.js?${token}`)
        const factory = new module.WasmIndexScannerFactory()

        expect(factory.url.href).toEndWith(`/byckr-index.wasm?${token}`)
    })

    test('reuses a warm snapshot, reconciles WAL changes, and reloads after compaction', async () => {
        const fs = createMemoryFilesystem()
        const factory = new TestIndexScannerFactory()
        const byckr = new BrowserCore({ fs, root: '/', indexScannerFactory: factory })
        await byckr.ready()
        await byckr.users.create()
        const low = await byckr.users.put({ name: 'Low', score: 10 })
        const high = await byckr.users.put({ name: 'High', score: 20 })
        await byckr.index.compact('users')

        expect(Object.keys(await collect(byckr, { $ops: [{ score: { $gte: 15 } }] }))).toEqual([
            high
        ])
        expect(factory.scanners).toHaveLength(1)
        expect(factory.scanners[0].loads).toBe(1)

        await byckr.users.patch(high, { score: -5 })
        await byckr.users.patch(low, { score: 30 })
        expect(Object.keys(await collect(byckr, { $ops: [{ score: { $gte: 15 } }] }))).toEqual([
            low
        ])
        expect(factory.scanners[0].loads).toBe(1)

        await byckr.index.compact('users')
        expect(Object.keys(await collect(byckr, { $ops: [{ score: { $lt: 0 } }] }))).toEqual([high])
        expect(factory.scanners[0].loads).toBe(2)
        expect(byckr.index.accelerationStatus()).toMatchObject({
            mode: 'wasm',
            state: 'active',
            metrics: {
                snapshotReads: 3,
                snapshotLoads: 2,
                scans: 3
            }
        })
    })

    test('loads a persisted snapshot again after a core restart', async () => {
        const fs = createMemoryFilesystem()
        const firstFactory = new TestIndexScannerFactory()
        const first = new BrowserCore({ fs, root: '/', indexScannerFactory: firstFactory })
        await first.users.create()
        const id = await first.users.put({ name: 'Restarted', score: 42 })
        await first.index.compact('users')
        await first.close()

        const secondFactory = new TestIndexScannerFactory()
        const second = new BrowserCore({ fs, root: '/', indexScannerFactory: secondFactory })
        await second.ready()
        expect(
            Object.keys(await collect(second, { $ops: [{ name: { $like: 'Restarted' } }] }))
        ).toEqual([id])
        expect(secondFactory.scanners).toHaveLength(1)
        expect(secondFactory.scanners[0].loads).toBe(1)
    })

    test('falls back to the JavaScript scanner when Wasm initialization fails', async () => {
        const fs = createMemoryFilesystem()
        const factory = new TestIndexScannerFactory(new Error('Wasm unavailable'))
        const byckr = new BrowserCore({ fs, root: '/', indexScannerFactory: factory })
        await byckr.ready()
        await byckr.users.create()
        const id = await byckr.users.put({ name: 'Fallback', score: 7 })
        await byckr.index.compact('users')

        expect(
            Object.keys(await collect(byckr, { $ops: [{ name: { $like: 'Fallback' } }] }))
        ).toEqual([id])
        expect(byckr.index.accelerationStatus()).toMatchObject({
            mode: 'wasm',
            state: 'fallback',
            reasonCode: 'EWASM_INSTANTIATE',
            error: 'Wasm unavailable'
        })
    })

    test('falls back with the stable memory-pressure reason code', async () => {
        const fs = createMemoryFilesystem()
        const factory = new TestIndexScannerFactory()
        factory.create = async () => ({
            loadSnapshot() {
                throw new ByckrWasmError('EWASM_MEMORY', 'simulated memory pressure')
            },
            scanQueries() {
                return []
            }
        })
        const byckr = new BrowserCore({ fs, root: '/', indexScannerFactory: factory })
        await byckr.users.create()
        const id = await byckr.users.put({ name: 'Fallback', score: 7 })
        await byckr.index.compact('users')

        expect(
            Object.keys(await collect(byckr, { $ops: [{ name: { $like: 'Fallback' } }] }))
        ).toEqual([id])
        expect(byckr.index.accelerationStatus()).toMatchObject({
            mode: 'wasm',
            state: 'fallback',
            reasonCode: 'EWASM_MEMORY'
        })
    })
})

function includeRange(key, range) {
    if (!range) return true
    const value = key.split('/').at(-2) ?? ''
    if (range.op === '$gt') return value > range.value
    if (range.op === '$gte') return value >= range.value
    if (range.op === '$lt') return value > range.value
    if (range.op === '$lte') return value >= range.value
    return false
}

async function collect(byckr, query) {
    const docs = {}
    for await (const doc of byckr.users.find(query).collect()) Object.assign(docs, doc)
    return docs
}
