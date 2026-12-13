import { describe, expect, test } from 'bun:test'
import path from 'node:path'
import { sampleCode, sampleLanguages } from '../../website/client/shared/scripts/samples.js'

const root = path.resolve(import.meta.dir, '../..')
const homepage = await Bun.file(
    path.join(root, 'website/client/components/home/blocks/tac.html')
).text()
const hero = await Bun.file(path.join(root, 'website/client/components/home/hero/tac.html')).text()

describe('website guided homepage', () => {
    test('offers working documentation destinations', async () => {
        const links = [...homepage.matchAll(/href="(\/[^"#]*)"/g)].map((match) => match[1])
        expect(links).toContain('/docs/first-database')
        expect(links).toContain('/docs/limitations')
        for (const link of links) {
            expect(
                await Bun.file(path.join(root, 'website/client/pages', link, 'tac.html')).exists()
            ).toBe(true)
        }
    })

    test('shows the six blocks of the approved mock-up in order', () => {
        const headings = [...homepage.matchAll(/<h2 id="[^"]+">([^<]+)<\/h2>/g)].map(
            (match) => match[1]
        )
        expect(headings).toEqual([
            'Put a document in, ask for it back',
            'Your data is files you can see',
            'Ask questions three ways',
            'Use it from your language',
            'Know the limits before you start',
            'Building a whole app?'
        ])
    })

    test('names the disk rules and links the sister sites by their public names', () => {
        expect(homepage).toContain('<code>EREMOTEROOT</code>')
        expect(homepage).toContain('<code>--allow-system-disk</code>')
        expect(homepage).toContain('href="https://k.yckr.dev"')
        expect(homepage).toContain('href="https://kw.yckr.dev"')
        expect(homepage).not.toMatch(/fylo/i)
    })

    test('opens with the promise and the first database call to action', () => {
        expect(hero).toContain('no server to run')
        expect(hero).toContain('href="/docs/first-database">Make your first database</a>')
        expect(hero).toContain('href="/download">Download BYCKR</a>')
    })

    test('reuses the documentation recipe for every language', () => {
        expect(homepage).toContain('<docs-sample topic="first-write" hydrate="load" />')
        const languages = sampleLanguages()
        expect(languages).toHaveLength(9)
        for (const language of languages) {
            const code = sampleCode(language.key, 'first-write')
            expect(code).toContain('Ada')
            expect(code).not.toContain('undefined')
        }
    })
})
