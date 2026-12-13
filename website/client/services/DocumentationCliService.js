@Service
export default class DocumentationCliService {
    queryCode = `byckr "SELECT * FROM posts WHERE published = true"
byckr sql "SELECT * FROM posts" --page-size 25
byckr sql "EXPLAIN SELECT * FROM posts WHERE published = true" --root /Volumes/Data/byckr`

    adminCode = `byckr inspect posts   --root /Volumes/Data/byckr --json
byckr rebuild posts   --root /Volumes/Data/byckr
byckr verify  assets  --root /Volumes/Data/byckr --json   # integrity audit; exits 1 on corruption
byckr get     posts 4UUB32VGUDW --root /Volumes/Data/byckr --json
byckr deleted posts   --root /Volumes/Data/byckr --json
byckr restore posts 4UUB32VGUDW --root /Volumes/Data/byckr --json`

    versionControlCode = `byckr checkout -b feature/docs --root /Volumes/Data/byckr
byckr commit -m "snapshot feature docs" --root /Volumes/Data/byckr
byckr branch --root /Volumes/Data/byckr
byckr log    --root /Volumes/Data/byckr
byckr status --root /Volumes/Data/byckr
byckr diff   --root /Volumes/Data/byckr
byckr restore-commit 4UUB32VGUDW --root /Volumes/Data/byckr --force
byckr merge feature/docs -m "merge feature docs" --root /Volumes/Data/byckr
byckr checkout main --root /Volumes/Data/byckr`

    schemaCode = `byckr schema inspect  article --schema-dir ./schemas --json
byckr schema doctor   article --schema-dir ./schemas
byckr schema validate article @article.json --schema-dir ./schemas --json`

    recoveryCode = `# Stop the writer or take an atomic filesystem snapshot first.
# Use the metadata-preserving copy profile qualified for this host.
cp -a /Volumes/Data/byckr /snapshots/byckr-$(date +%Y%m%d%H%M%S)

# Restore into a new path, then verify every collection before cutover.
byckr verify posts  --root /Volumes/Data/byckr-restored --json
byckr verify assets --root /Volumes/Data/byckr-restored --json`

    execCode = `# one request
echo '{"op":"inspectCollection","root":"/Volumes/Data/byckr","collection":"posts"}' | byckr exec --request -
byckr exec --request @request.json

# persistent loop
byckr exec --loop --root /Volumes/Data/byckr \\
  --max-request-bytes 1048576 \\
  --max-response-bytes 8388608 \\
  --exclusive-root`

    versionCode = `byckr --version
byckr version --output json`
}
