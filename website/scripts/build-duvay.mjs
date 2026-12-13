#!/usr/bin/env node
// @ts-check
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** @typedef {{commit: string, source: string, bundler: string, flags: string[], modules: string[], inputs: Record<string, string>, output: string, styles: string[], styleOutput: string}} SiteBuild */
/** @typedef {{build: SiteBuild, assets: Record<string, {sha256: string}>}} Provenance */
/** @typedef {{inputs: Record<string, unknown>}} Metafile */

class DuvayBuild {
  /** @type {string} */
  static _website = fileURLToPath(new URL('..', import.meta.url))
  /** @type {string} */
  static _provenance = path.join(DuvayBuild._website, 'client/shared/assets/duvay/PROVENANCE.json')
  /** @type {string} */
  static _manifest = path.join(DuvayBuild._website, 'client/manifest.json')
  /** @type {string} */
  static _pinFlag = '--pin'
  /** @type {string} */
  static _client = path.join(DuvayBuild._website, 'client')

  /** @returns {void} */
  static run() {
    const pin = process.argv.includes(DuvayBuild._pinFlag)
    const provenance = /** @type {Provenance} */ (JSON.parse(readFileSync(DuvayBuild._provenance, 'utf8')))
    const build = provenance.build
    const used = DuvayBuild._bundle(build)
    DuvayBuild._joinStyles(build)
    DuvayBuild._finish(pin, provenance, used)
  }

  /** @param {boolean} pin @param {Provenance} provenance @param {Record<string, string>} used @returns {void} */
  static _finish(pin, provenance, used) {
    if (pin) return DuvayBuild._pin(provenance, used)
    DuvayBuild._verifyInputs(provenance.build.inputs, used)
    DuvayBuild._verifyAsset(provenance, provenance.build.output)
    DuvayBuild._verifyAsset(provenance, provenance.build.styleOutput)
    console.log(`${provenance.build.output} and ${provenance.build.styleOutput} rebuilt from DuVay ${provenance.build.commit}`)
  }

  /** @param {SiteBuild} build @returns {Record<string, string>} */
  static _bundle(build) {
    const folder = mkdtempSync(path.join(tmpdir(), 'duvay-build-'))
    try {
      const entry = path.join(folder, 'entry.mjs')
      const metafile = path.join(folder, 'meta.json')
      writeFileSync(entry, build.modules.map(module => `import ${JSON.stringify(path.join(DuvayBuild._website, module))}\n`).join(''))
      const output = path.join(DuvayBuild._client, build.output)
      const result = spawnSync('bun', ['build', entry, ...build.flags, `--metafile=${metafile}`, '--outfile', output], { encoding: 'utf8' })
      if (result.status !== 0) throw new Error(result.stderr || result.stdout || 'bun build failed')
      return DuvayBuild._usedInputs(/** @type {Metafile} */ (JSON.parse(readFileSync(metafile, "utf8"))))
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }

  /** @param {Metafile} metafile @returns {Record<string, string>} */
  static _usedInputs(metafile) {
    const files = Object.keys(metafile.inputs).map(file => path.resolve(file))
    const kept = files.filter(file => file.startsWith(DuvayBuild._website))
    return Object.fromEntries(kept.map(file => [path.relative(DuvayBuild._website, file), DuvayBuild._sha(readFileSync(file))]).sort())
  }

  /** @param {SiteBuild} build @returns {void} */
  static _joinStyles(build) {
    const parts = build.styles.map(file => readFileSync(path.join(DuvayBuild._website, file), 'utf8'))
    writeFileSync(path.join(DuvayBuild._client, build.styleOutput), parts.join('\n'))
  }

  /** @param {Record<string, string>} pinned @param {Record<string, string>} used @returns {void} */
  static _verifyInputs(pinned, used) {
    const expected = JSON.stringify(pinned)
    const actual = JSON.stringify(used)
    if (expected !== actual) throw new Error(`The bundle inputs differ from PROVENANCE.json build.inputs. Run with ${DuvayBuild._pinFlag} after a deliberate change.\npinned: ${expected}\nused:   ${actual}`)
  }

  /** @param {Provenance} provenance @param {string} output @returns {void} */
  static _verifyAsset(provenance, output) {
    const actual = DuvayBuild._sha(readFileSync(path.join(DuvayBuild._client, output)))
    const expected = provenance.assets['/' + output].sha256
    if (actual !== expected) throw new Error(`${output} is ${actual}; PROVENANCE.json and manifest.json expect ${expected}. Check the bundler version (${provenance.build.bundler}).`)
  }

  /** @param {Provenance} provenance @param {Record<string, string>} used @returns {void} */
  static _pin(provenance, used) {
    provenance.build.inputs = used
    const manifest = JSON.parse(readFileSync(DuvayBuild._manifest, 'utf8'))
    for (const output of [provenance.build.output, provenance.build.styleOutput]) {
      const sha = DuvayBuild._sha(readFileSync(path.join(DuvayBuild._client, output)))
      provenance.assets['/' + output].sha256 = sha
      DuvayBuild._pinManifest(manifest.tac, '/' + output, sha)
    }
    writeFileSync(DuvayBuild._provenance, JSON.stringify(provenance, null, 2) + '\n')
    writeFileSync(DuvayBuild._manifest, JSON.stringify(manifest, null, 2) + '\n')
    console.log(`Pinned ${Object.keys(used).length} inputs and the two outputs.`)
  }

  /** @param {Record<string, Record<string, {sha256: string}>>} build @param {string} asset @param {string} sha @returns {void} */
  static _pinManifest(build, asset, sha) {
    const table = build.scriptSources[asset] ? build.scriptSources : build.styleSources
    table[asset].sha256 = sha
  }

  /** @param {Uint8Array} bytes @returns {string} */
  static _sha(bytes) {
    return createHash('sha256').update(bytes).digest('hex')
  }
}

DuvayBuild.run()
