/**
 * Public JavaScript entry for the native Rust engine.
 *
 * The JavaScript package is deliberately a thin machine-protocol client. All
 * native storage, query, permission, recovery, and versioning behavior lives
 * in the `byckr` executable; importing this module never opens a root directly.
 */
export { Byckr } from '../clients/node/byckr.mjs'
export { Byckr as default } from '../clients/node/byckr.mjs'
export { Byckr } from '../clients/node/byckr.mjs'
