import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'

class RetiredNames {
    static OLD_STORAGE = ['fy', 'lo'].join('')
    static OLD_TOOLS = ['tach', 'yon'].join('')
    static OLD_WORDS = [RetiredNames.OLD_STORAGE, RetiredNames.OLD_TOOLS]

    static HISTORY_PATHS = [
        { prefix: 'docs/adr/', why: 'architecture decision records are history' },
        { prefix: 'CHANGELOG.md', why: 'old changelog entries are history' }
    ]

    static KEPT_NAMES = [
        {
            pattern: `\\.${RetiredNames.OLD_STORAGE}(-(vcs|catalog|transactions|schemas|attrs|queue))?\\b`,
            why: 'dot folders inside every existing data root on disk'
        },
        {
            pattern: `user\\.${RetiredNames.OLD_STORAGE}\\.[a-z-]+`,
            why: 'extended attributes stored on existing files'
        },
        {
            pattern: `${RetiredNames.OLD_STORAGE}\\.(collection-generation|local-fs\\.index)\\.v1`,
            why: 'format ids written into stored files'
        },
        {
            pattern: `${RetiredNames.OLD_STORAGE.toUpperCase()}(LOG|SEG)`,
            why: 'file magic bytes at the start of stored segments'
        },
        {
            pattern: `@d31ma/${RetiredNames.OLD_TOOLS}`,
            why: 'KWYCKR package name: remove when KWYCKR renames'
        }
    ]

    static STILL_TO_REMOVE = [
        { prefix: '.github/', slice: 'N7', lines: 86 },
        { prefix: '.gitignore', slice: 'N4', lines: 1 },
        { prefix: 'CONTRIBUTING.md', slice: 'N2', lines: 20 },
        { prefix: 'README.md', slice: 'N2', lines: 71 },
        { prefix: 'api/', slice: 'N6', lines: 82 },
        { prefix: 'bindings/', slice: 'N9', lines: 180 },
        { prefix: 'clients/README.md', slice: 'N2', lines: 75 },
        { prefix: 'clients/', slice: 'N9', lines: 291 },
        { prefix: 'crates/', slice: 'N10', lines: 195 },
        { prefix: 'docs/', slice: 'N2', lines: 258 },
        { prefix: 'explorer/', slice: 'N7', lines: 175 },
        { prefix: 'fuzz/', slice: 'N10', lines: 11 },
        { prefix: 'ops/', slice: 'N7', lines: 15 },
        { prefix: 'package.json', slice: 'N7', lines: 1 },
        { prefix: 'scripts/', slice: 'N4', lines: 301 },
        { prefix: 'src/', slice: 'N4', lines: 269 },
        { prefix: 'tests/', slice: 'N4', lines: 1174 },
        { prefix: 'website/', slice: 'N3', lines: 63 }
    ]

    static hits() {
        const result = spawnSync(
            'git',
            ['grep', '-n', '-I', '-i', '-E', RetiredNames.OLD_WORDS.join('|')],
            {
                encoding: 'utf8',
                maxBuffer: 64 * 1024 * 1024
            }
        )
        const lines = result.stdout.split('\n').filter(Boolean)
        return lines.map(RetiredNames.#parse).filter(RetiredNames.#stillOld)
    }

    static countsByPrefix(hits) {
        const counts = {}
        for (const hit of hits) {
            const prefix = RetiredNames.#owner(hit.path)
            counts[prefix] = (counts[prefix] ?? 0) + 1
        }
        return counts
    }

    static #parse(line) {
        const first = line.indexOf(':')
        const second = line.indexOf(':', first + 1)
        return { path: line.slice(0, first), text: line.slice(second + 1) }
    }

    static #stillOld(hit) {
        const historic = RetiredNames.HISTORY_PATHS.some((entry) =>
            hit.path.startsWith(entry.prefix)
        )
        const text = RetiredNames.#withoutKeptNames(hit.text)
        return !historic && new RegExp(RetiredNames.OLD_WORDS.join('|'), 'i').test(text)
    }

    static #withoutKeptNames(text) {
        let rest = text
        for (const entry of RetiredNames.KEPT_NAMES) {
            rest = rest.replace(new RegExp(entry.pattern, 'gi'), '')
        }
        return rest
    }

    static #owner(path) {
        const entry = RetiredNames.STILL_TO_REMOVE.find((item) => path.startsWith(item.prefix))
        return entry?.prefix ?? `NEW: ${path}`
    }
}

describe('retired names', () => {
    test('old names appear only in history files, kept on-disk names and the shrinking list', () => {
        const counts = RetiredNames.countsByPrefix(RetiredNames.hits())
        const allowed = Object.fromEntries(
            RetiredNames.STILL_TO_REMOVE.map((entry) => [entry.prefix, entry.lines])
        )
        const over = Object.entries(counts).filter(
            ([prefix, lines]) => lines > (allowed[prefix] ?? 0)
        )
        expect(over).toEqual([])
    })

    test('this test file names no old word directly', async () => {
        const source = await Bun.file(import.meta.path).text()
        expect(source.toLowerCase().includes(RetiredNames.OLD_STORAGE)).toBe(false)
        expect(source.toLowerCase().includes(RetiredNames.OLD_TOOLS)).toBe(false)
    })
})
