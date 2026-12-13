export {
    default,
    BrowserDirectCollection,
    BrowserByckrClient,
    createBrowserClient
} from './client.js'
export { ByckrBrowser, BrowserCollectionFacade, createBrowserByckr } from './byckr.js'
export { OpfsFilesystem, createOpfsFilesystem } from './opfs-filesystem.js'
export {
    FsaFilesystem,
    createOverlayFilesystem,
    pickByckrRoot,
    listRecentRoots,
    forgetRecentRoot,
    ensureRootPermission
} from './fsa-filesystem.js'
export { ByckrWorkerClient, createWorkerClient } from './worker/client.js'
export {
    SingleFileDatabase,
    VDBX_MEDIA_TYPE,
    databaseFromDrop,
    hasVdbxMagic,
    listWorkingCopies,
    pickDatabaseFile,
    removeWorkingCopy,
    saveDatabase,
    workingCopyName
} from './vdbx-client.mjs'
export {
    createWebCryptoIdentity,
    describeIdentity,
    loadWebCryptoIdentity
} from './identity-bridge.mjs'
export { WasmIndexScannerFactory, createWasmIndexScannerFactory } from './wasm/index-scanner.js'
export { BrowserCore } from './core/engine.js'
export { createMemoryFilesystem, MemoryFilesystem } from './core/memory-filesystem.js'
export { CollectionNotFoundError } from '../core/collection.js'
export { queryFromSearch } from '../query/postgrest.js'
export { default as TTID } from './vendor/ttid.mjs'
