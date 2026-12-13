@Service
export default class DocumentationRecoveryService {
    rebuildCliCode = `byckr rebuild posts --root /Volumes/Data/byckr --json`

    statusCode = `const status = await db.recoveryStatus('posts')
// {
//   collection: 'posts',
//   generation: 7,
//   state: 'stable',            // or 'writing' / 'corrupt'
//   activity: { status: 'idle', lastAction: 'recovery', ... }
// }`

    journalCode = `<root>/.fylo-transactions/<namespace>/<collection>/
  state.json               # stable/writing generation marker
  <transaction-id>/
    transaction.json       # operation, commit phase, before-image manifest
    before/                # linked or copied files needed for rollback`
}
