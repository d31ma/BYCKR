// BYCKR client: the same client as fylo.mjs under its new name. It starts the
// `byckr` program unless `binary` names another one. `Fylo` stays exported
// from fylo.mjs for code that still uses the old name.
import { Fylo } from './fylo.mjs'

export class Byckr extends Fylo {
    /**
     * @param {string} root
     * @param {ConstructorParameters<typeof Fylo>[1]} [opts]
     */
    constructor(root, opts = {}) {
        super(root, { ...opts, binary: opts.binary ?? 'byckr' })
    }
}

export { Fylo }
