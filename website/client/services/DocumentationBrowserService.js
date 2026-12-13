@Service
export default class DocumentationBrowserService {
    loaderCode =
        `<script src="https://d31ma.github.io/BYCKR/version/26.45.07/byckr.js"></` + `script>`

    useCode = `const db = await Byckr.open()

await db.users.create()
const id = await db.users.put({ name: 'Ada', role: 'admin' })
await db.users.put(id).metadata({ source: 'browser', reviewed: false })

const metadata = await db.users.get(id).metadata()
const doc = await db.users.latest(id)`

    wasmCode = `const db = createBrowserClient({ storage: 'opfs', worker: true, wasm: true })
await db.ready()`

    fileSystemAccessCode = `const handle = await showDirectoryPicker({ mode: 'readwrite' })

const db = createBrowserClient({
    storage: { type: 'fsa', handle, access: 'readwrite' },
    worker: true,
    wasm: true
})
await db.ready()`

    explorerCode = `cd explorer && bun run seed     # optional: demo root at explorer/db
cd explorer && bun run serve    # http://localhost:8080
cd explorer && bun run bundle   # production bundle at explorer/dist/web`

    zipCode = `VERSION=26.45.07
curl -fLO "https://github.com/d31ma/BYCKR/releases/download/v\${VERSION}/byckr-explorer-\${VERSION}.zip"
mkdir "byckr-explorer-\${VERSION}"
unzip "byckr-explorer-\${VERSION}.zip" -d "byckr-explorer-\${VERSION}"
python3 -m http.server 8080 --directory "byckr-explorer-\${VERSION}"`
}
