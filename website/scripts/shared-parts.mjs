import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export class SharedParts {
    static website = fileURLToPath(new URL('..', import.meta.url))
    static PARTS = [
        'client/components/site/family',
        'client/shared/styles/site.css',
        'client/components/site/layout',
        'client/shared/assets/duvay',
        'scripts/build-duvay.mjs',
        'duvay.project.json',
        'vendor/duvay',
        'ui'
    ]
    static RECORD_FILE = 'shared-parts.json'
    static ALGORITHM = 'sha256'
    static INDENT = 4
    static CHECK = '--check'
    static RECORD = '--record'
    static USAGE = 'usage: bun scripts/shared-parts.mjs --check [other website folder] | --record'

    /** @param {string} root @returns {Record<string, string>} */
    static checksums(root) {
        return Object.fromEntries(
            SharedParts.PARTS.map((part) => [part, SharedParts.#checksum(root, part)])
        )
    }

    /** @returns {Record<string, string>} */
    static recorded() {
        return JSON.parse(readFileSync(SharedParts.#recordPath(), 'utf8'))
    }

    /** @param {string} root @param {Record<string, string>} recorded @returns {string[]} */
    static changed(root, recorded) {
        const present = SharedParts.checksums(root)
        return SharedParts.PARTS.filter((part) => present[part] !== recorded[part])
    }

    /** @param {string} root @returns {string[]} */
    static missing(root) {
        return SharedParts.PARTS.filter((part) => SharedParts.#files(root, part).length === 0)
    }

    /** @param {string} source @param {string} target @returns {string[]} */
    static differences(source, target) {
        const names = [source, target].flatMap((root) =>
            SharedParts.PARTS.flatMap((part) => SharedParts.#files(root, part))
        )
        const unique = [...new Set(names)].sort()
        return unique.filter((name) => !SharedParts.#same(source, target, name))
    }

    /** @param {string[]} words @returns {number} */
    static run(words) {
        const [mode, folder] = words
        if (mode === SharedParts.RECORD) return SharedParts.#record()
        if (mode !== SharedParts.CHECK) return SharedParts.#fail(SharedParts.USAGE)
        return folder ? SharedParts.#checkOther(path.resolve(folder)) : SharedParts.#checkRecord()
    }

    /** @returns {number} */
    static #record() {
        const checksums = SharedParts.checksums(SharedParts.website)
        writeFileSync(
            SharedParts.#recordPath(),
            `${JSON.stringify(checksums, null, SharedParts.INDENT)}\n`
        )
        return SharedParts.#succeed(`Recorded ${SharedParts.PARTS.length} shared parts.`)
    }

    /** @returns {number} */
    static #checkRecord() {
        const changed = SharedParts.changed(SharedParts.website, SharedParts.recorded())
        if (changed.length === 0) {
            return SharedParts.#succeed('The shared parts match the recorded checksums.')
        }
        return SharedParts.#fail(
            `These shared parts do not match the recorded checksums:\n${changed.join('\n')}`
        )
    }

    /** @param {string} target @returns {number} */
    static #checkOther(target) {
        const changed = SharedParts.differences(SharedParts.website, target)
        if (changed.length === 0) {
            return SharedParts.#succeed(`The shared parts in ${target} match.`)
        }
        return SharedParts.#fail(`These shared files differ in ${target}:\n${changed.join('\n')}`)
    }

    /** @param {string} message @returns {number} */
    static #succeed(message) {
        process.stdout.write(`${message}\n`)
        return 0
    }

    /** @param {string} message @returns {number} */
    static #fail(message) {
        process.stderr.write(`${message}\n`)
        return 1
    }

    /** @returns {string} */
    static #recordPath() {
        return path.join(SharedParts.website, SharedParts.RECORD_FILE)
    }

    /** @param {string} root @param {string} part @returns {string} */
    static #checksum(root, part) {
        const hash = createHash(SharedParts.ALGORITHM)
        for (const name of SharedParts.#files(root, part).sort()) {
            hash.update(`${name}\0`)
                .update(readFileSync(path.join(root, name)))
                .update('\0')
        }
        return hash.digest('hex')
    }

    /** @param {string} root @param {string} part @returns {string[]} */
    static #files(root, part) {
        const full = path.join(root, part)
        if (!existsSync(full)) return []
        if (statSync(full).isFile()) return [part]
        return readdirSync(full, { recursive: true, withFileTypes: true })
            .filter((entry) => entry.isFile())
            .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
            .map((name) => name.replaceAll(path.sep, '/'))
    }

    /** @param {string} source @param {string} target @param {string} name @returns {boolean} */
    static #same(source, target, name) {
        const [left, right] = [path.join(source, name), path.join(target, name)]
        if (!existsSync(left) || !existsSync(right)) return false
        return readFileSync(left).equals(readFileSync(right))
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    process.exitCode = SharedParts.run(process.argv.slice(2))
}
