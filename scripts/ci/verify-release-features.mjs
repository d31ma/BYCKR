import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export class ReleaseFeatures {
    static FORBIDDEN_FEATURE = 'test-support'
    static FORBIDDEN_CRATE = 'byckr-test-support'
    static DEFAULT_PACKAGES = ['byckr-cli', 'byckr-ffi']
    static TREE_ARGUMENTS = [
        'tree',
        '--locked',
        '-e',
        'normal,build,features',
        '--target',
        'all',
        '--prefix',
        'none'
    ]

    /** @param {string[]} packages @returns {string[]} */
    static treeArguments(packages) {
        return [...ReleaseFeatures.TREE_ARGUMENTS, ...packages.flatMap((name) => ['-p', name])]
    }

    /** @param {string} tree @returns {string[]} */
    static forbiddenLines(tree) {
        return tree.split('\n').filter((line) => ReleaseFeatures.#isForbidden(line))
    }

    /** @param {string[]} packages @returns {string} */
    static tree(packages) {
        const result = spawnSync('cargo', ReleaseFeatures.treeArguments(packages), {
            encoding: 'utf8'
        })
        ReleaseFeatures.#requireSuccess(result)
        return result.stdout
    }

    /** @param {string[]} packages @returns {void} */
    static verify(packages) {
        const lines = ReleaseFeatures.forbiddenLines(ReleaseFeatures.tree(packages))
        ReleaseFeatures.#requireNone(lines, packages)
    }

    /** @param {string} line @returns {boolean} */
    static #isForbidden(line) {
        const crate = line.trim().split(' ')[0]
        if (crate === ReleaseFeatures.FORBIDDEN_CRATE) return true
        return line.includes(`feature "${ReleaseFeatures.FORBIDDEN_FEATURE}"`)
    }

    /** @param {import('node:child_process').SpawnSyncReturns<string>} result @returns {void} */
    static #requireSuccess(result) {
        if (result.status === 0) return
        throw new Error(`cargo tree failed (${result.status}): ${result.stderr}`)
    }

    /** @param {string[]} lines @param {string[]} packages @returns {void} */
    static #requireNone(lines, packages) {
        if (lines.length === 0) return
        throw new Error(
            `A release build of ${packages.join(', ')} would contain test-only code:\n${lines.join('\n')}`
        )
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const packages = process.argv.slice(2)
    ReleaseFeatures.verify(packages.length > 0 ? packages : ReleaseFeatures.DEFAULT_PACKAGES)
    console.log('release features: no test-support feature and no byckr-test-support crate')
}
