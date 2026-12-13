import { describe, expect, test } from 'bun:test'
import path from 'node:path'

const client = path.resolve(import.meta.dir, '../../website/client')

describe('website docs pages', () => {
    test('routes each new docs page to its page component', async () => {
        for (const name of ['first-database', 'data-on-disk', 'limits']) {
            const route = await Bun.file(path.join(client, `pages/docs/${name}/tac.html`)).text()
            expect(route.trim()).toBe(`<page-docs-${name} />`)
            const page = await Bun.file(
                path.join(client, `components/page/docs-${name}/tac.html`)
            ).text()
            expect(page).toContain('<site-layout>')
            expect(page).toContain('<doc-layout>')
        }
    })

    test('lists the new pages in the docs menu, closed by default on phones', async () => {
        const sidebar = await Bun.file(path.join(client, 'components/doc/sidebar/tac.html')).text()
        expect(sidebar).toContain('<details class="doc-nav-menu">')
        expect(sidebar).toContain('<summary class="doc-nav-toggle">Docs menu</summary>')
        expect(sidebar).toContain('href="/docs/first-database"')
        expect(sidebar).toContain('href="/docs/data-on-disk"')
        expect(sidebar).toContain('href="/docs/limits"')
        expect(sidebar.match(/class="doc-nav-group"/g)).toHaveLength(7)
    })

    test('names the refused root codes first on the limits page', async () => {
        const page = await Bun.file(
            path.join(client, 'components/page/docs-limits/tac.html')
        ).text()
        const order = ['EREMOTEROOT', 'ESYSTEMDISK', 'EINDEX_FULL'].map((code) =>
            page.indexOf(code)
        )
        expect(order[0]).toBeGreaterThan(0)
        expect(order[0]).toBeLessThan(order[1])
        expect(order[1]).toBeLessThan(order[2])
    })

    test('keeps the fixed format note on the data on disk page', async () => {
        const page = await Bun.file(
            path.join(client, 'components/page/docs-data-on-disk/tac.html')
        ).text()
        expect(page).toContain('id="format-names"')
        expect(page).toContain('.fylo-catalog')
    })
})
