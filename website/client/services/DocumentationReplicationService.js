@Service
export default class DocumentationReplicationService {
    hooksCode = `const byckr = new Byckr('/Volumes/Data/byckr', {
    syncMode: 'fire-and-forget',
    sync: {
        async onWrite(event) {
            await replicationQueue.push({
                operation: event.operation,
                collection: event.collection,
                id: event.docId,
                path: event.path
            })
        },
        async onDelete(event) {
            await replicationQueue.push({
                operation: 'delete',
                collection: event.collection,
                id: event.docId,
                path: event.path,
                previousPath: event.previousPath
            })
        }
    }
})`

    snapshotCode = `# Example only: choose the snapshot/copy tool qualified for your filesystem.
# Stop the BYCKR writer first when the source is not an atomic snapshot.

# macOS / POSIX metadata-preserving copy
cp -a /Volumes/Data/byckr /backups/byckr-$(date +%Y%m%d%H%M%S)

# Restore into a new directory, then verify each collection
byckr verify users --root /Volumes/Data/byckr-restored
byckr verify files --root /Volumes/Data/byckr-restored`
}
