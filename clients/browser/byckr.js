;(function installByckr(global, document) {
    'use strict'

    if ('Byckr' in global) throw new Error('Byckr is already defined on this page')

    const script = document.currentScript
    if (!script?.src) throw new Error('Byckr must be loaded from an external script URL')

    const moduleUrl = new URL('./byckr-web.mjs', script.src).href
    let modulePromise

    const load = () => (modulePromise ??= import(moduleUrl))

    async function open(options = {}) {
        const module = await load()
        const client = module.createBrowserClient(options)
        await client.ready()
        return client
    }

    global.Byckr = Object.freeze({ load, open })
})(globalThis, document)
