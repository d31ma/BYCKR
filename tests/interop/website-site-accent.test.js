import { describe, expect, test } from 'bun:test'
import path from 'node:path'

class AccentContrast {
    static ROOT = path.resolve(import.meta.dir, '../..')
    static WHITE = '#ffffff'
    static NIGHT = '#07090d'
    static AA_TEXT = 4.5
    static LIGHT = 1
    static DARK = 2

    /** @returns {Promise<string>} */
    static async block() {
        const file = path.join(AccentContrast.ROOT, 'website/client/components/site/layout/tac.css')
        const css = await Bun.file(file).text()
        const start = css.indexOf('[data-site="byckr"] {')
        return css.slice(start, css.indexOf('}', start))
    }

    /** @param {string} block @param {string} name @param {number} side @returns {string} */
    static value(block, name, side) {
        const pattern = new RegExp(`${name}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\)`)
        return block.match(pattern)[side]
    }

    /** @param {string} hex @returns {number} */
    static luminance(hex) {
        const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
        const linear = channels.map((channel) =>
            channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
        )
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
    }

    /** @param {string} first @param {string} second @returns {number} */
    static ratio(first, second) {
        const values = [AccentContrast.luminance(first), AccentContrast.luminance(second)]
        const [light, dark] = values.sort((left, right) => right - left)
        return (light + 0.05) / (dark + 0.05)
    }
}

describe('website site identity', () => {
    test('marks BYCKR as this site in the family', async () => {
        const site = await Bun.file(
            path.join(AccentContrast.ROOT, 'website/client/shared/data/site.json')
        ).json()
        const family = await Bun.file(
            path.join(AccentContrast.ROOT, 'website/client/shared/data/family.json')
        ).json()

        expect(site).toEqual({ id: 'byckr', name: 'BYCKR' })
        expect(family.tools.find((tool) => tool.id === 'byckr').href).toBe('https://b.yckr.dev')
    })
})

describe('website violet accent meets WCAG AA', () => {
    test('light accent and primary text', async () => {
        const block = await AccentContrast.block()
        const light = AccentContrast.LIGHT
        const primary = AccentContrast.value(block, '--w-primary', light)

        expect(AccentContrast.ratio(primary, AccentContrast.WHITE)).toBeGreaterThanOrEqual(
            AccentContrast.AA_TEXT
        )
        expect(
            AccentContrast.ratio(
                AccentContrast.value(block, '--site-from', light),
                AccentContrast.WHITE
            )
        ).toBeGreaterThanOrEqual(AccentContrast.AA_TEXT)
        expect(
            AccentContrast.ratio(
                AccentContrast.value(block, '--site-to', light),
                AccentContrast.WHITE
            )
        ).toBeGreaterThanOrEqual(AccentContrast.AA_TEXT)
        expect(
            AccentContrast.ratio(AccentContrast.value(block, '--w-on-primary', light), primary)
        ).toBeGreaterThanOrEqual(AccentContrast.AA_TEXT)
        expect(
            AccentContrast.ratio(
                AccentContrast.value(block, '--w-selected-text', light),
                AccentContrast.WHITE
            )
        ).toBeGreaterThanOrEqual(AccentContrast.AA_TEXT)
    })

    test('dark accent and primary text', async () => {
        const block = await AccentContrast.block()
        const dark = AccentContrast.DARK
        const primary = AccentContrast.value(block, '--w-primary', dark)

        expect(AccentContrast.ratio(primary, AccentContrast.NIGHT)).toBeGreaterThanOrEqual(
            AccentContrast.AA_TEXT
        )
        expect(
            AccentContrast.ratio(
                AccentContrast.value(block, '--site-from', dark),
                AccentContrast.NIGHT
            )
        ).toBeGreaterThanOrEqual(AccentContrast.AA_TEXT)
        expect(
            AccentContrast.ratio(
                AccentContrast.value(block, '--site-to', dark),
                AccentContrast.NIGHT
            )
        ).toBeGreaterThanOrEqual(AccentContrast.AA_TEXT)
        expect(
            AccentContrast.ratio(AccentContrast.value(block, '--w-on-primary', dark), primary)
        ).toBeGreaterThanOrEqual(AccentContrast.AA_TEXT)
        expect(
            AccentContrast.ratio(
                AccentContrast.value(block, '--w-selected-text', dark),
                AccentContrast.NIGHT
            )
        ).toBeGreaterThanOrEqual(AccentContrast.AA_TEXT)
    })
})
