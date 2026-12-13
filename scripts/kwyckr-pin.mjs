import { readFileSync } from 'node:fs'

export class KwyckrPin {
    static PIN = JSON.parse(readFileSync(new URL('./kwyckr-pin.json', import.meta.url), 'utf8'))

    /**
     * @param {string | undefined} commit
     * @returns {string}
     */
    static checked(commit) {
        if (commit === KwyckrPin.PIN.commit) return commit
        throw new Error(
            `BYCKR's site pins KWYCKR commit ${KwyckrPin.PIN.commit}; the local build says it is ${commit ?? 'no commit'}. ` +
                'Build kwyckr from the pinned commit and pass --kw-commit with that commit.'
        )
    }
}
