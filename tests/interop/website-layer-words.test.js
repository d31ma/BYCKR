import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'

class WebsiteLayerWords {
    static OLD_WORDS = [['T', 'ac'].join(''), ['Y', 'on'].join('')]

    static VENDORED_CODE = [
        'website/vendor/duvay/',
        'website/client/shared/assets/duvay/'
    ]

    static hits() {
        const words = WebsiteLayerWords.OLD_WORDS.flatMap((word) => [word, word.toUpperCase()])
        const result = spawnSync(
            'git',
            ['grep', '-n', '-I', '-w', '-E', words.join('|'), '--', 'website/'],
            { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
        )
        const lines = result.stdout.split('\n').filter(Boolean)
        return lines.filter(WebsiteLayerWords.#notVendored)
    }

    static #notVendored(line) {
        return !WebsiteLayerWords.VENDORED_CODE.some((prefix) => line.startsWith(prefix))
    }
}

describe('website layer words', () => {
    test('site text says the client and the server, not the old layer names', () => {
        expect(WebsiteLayerWords.hits()).toEqual([])
    })
})
