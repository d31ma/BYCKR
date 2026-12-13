import { browserRoot, expect, test } from './engine-harness.mjs'

const NOT_IN_BROWSER = /^machine operation (\w+) is not in the browser engine; the native engine runs it$/

/** @param {{ ok: boolean, error?: { code?: string, message?: string } }} frame @param {string} operation */
function expectLeftOut(frame, operation) {
    expect(frame.ok, `${operation}: ${JSON.stringify(frame).slice(0, 300)}`).toBe(false)
    expect(frame.error?.code, operation).toBe('EUNSUPPORTEDOP')
    expect(frame.error?.message, operation).toMatch(NOT_IN_BROWSER)
    expect(frame.error?.message?.match(NOT_IN_BROWSER)?.[1], operation).toBe(operation)
}

test('the browser engine answers store and transaction operations with a clear error', async ({
    byckr
}) => {
    const root = browserRoot('left-out-store')
    try {
        const frames = await byckr.once(root, [
            { op: 'handshake' },
            { op: 'createCollection', collection: 'people' },
            { op: 'storeSave', collection: 'people', entity: { name: 'Ada' } },
            { op: 'storeFindAll', collection: 'people' },
            { op: 'transactionBegin', collection: 'people' },
            { op: 'storeTransaction', collection: 'people', operations: [] }
        ])
        expect(frames[0].result.capabilities.store).toBe(false)
        expect(frames[1].ok).toBe(true)
        expectLeftOut(frames[2], 'storeSave')
        expectLeftOut(frames[3], 'storeFindAll')
        expectLeftOut(frames[4], 'transactionBegin')
        expectLeftOut(frames[5], 'storeTransaction')
    } finally {
        await byckr.remove(root)
    }
})

test('the browser engine answers queue operations with a clear error', async ({ byckr }) => {
    const root = browserRoot('left-out-queue')
    try {
        const frames = await byckr.once(root, [
            { op: 'handshake' },
            { op: 'queuePublish', queue: 'jobs', message: { task: 'one' } },
            { op: 'queueClaim', queue: 'jobs', consumer: 'worker' },
            { op: 'queueStats', queue: 'jobs' },
            { op: 'createCollection', collection: 'people' },
            { op: 'putData', collection: 'people', data: { name: 'Ada' } }
        ])
        expect(frames[0].result.capabilities.serverlessQueue).toBe(false)
        expectLeftOut(frames[1], 'queuePublish')
        expectLeftOut(frames[2], 'queueClaim')
        expectLeftOut(frames[3], 'queueStats')
        expect(frames[4].ok, JSON.stringify(frames[4]).slice(0, 300)).toBe(true)
        expect(frames[5].ok, JSON.stringify(frames[5]).slice(0, 300)).toBe(true)
    } finally {
        await byckr.remove(root)
    }
})
