@Service
export default class DocumentationCliService {
    queryCode = `byckr "SELECT * FROM posts WHERE published = true"
byckr sql "SELECT * FROM posts" --page-size 25
byckr sql "EXPLAIN SELECT * FROM posts WHERE published = true" --root /mnt/fylo`

    adminCode = `byckr inspect posts   --root /mnt/fylo --json
byckr rebuild posts   --root /mnt/fylo
byckr verify  assets  --root /mnt/fylo --json   # integrity audit; exits 1 on corruption
byckr get     posts 4UUB32VGUDW --root /mnt/fylo --json
byckr deleted posts   --root /mnt/fylo --json
byckr restore posts 4UUB32VGUDW --root /mnt/fylo --json`

    versionControlCode = `byckr checkout -b feature/docs --root /mnt/fylo
byckr commit -m "snapshot feature docs" --root /mnt/fylo
byckr branch --root /mnt/fylo
byckr log    --root /mnt/fylo
byckr status --root /mnt/fylo
byckr diff   --root /mnt/fylo
byckr restore-commit 4UUB32VGUDW --root /mnt/fylo --force
byckr merge feature/docs -m "merge feature docs" --root /mnt/fylo
byckr checkout main --root /mnt/fylo`

    schemaCode = `byckr schema inspect  article --schema-dir ./schemas --json
byckr schema doctor   article --schema-dir ./schemas
byckr schema validate article @article.json --schema-dir ./schemas --json`

    recoveryCode = `# Stop the writer or take an atomic filesystem snapshot first.
# Use the metadata-preserving copy profile qualified for this host.
cp -a /mnt/fylo /snapshots/fylo-$(date +%Y%m%d%H%M%S)

# Restore into a new path, then verify every collection before cutover.
byckr verify posts  --root /mnt/fylo-restored --json
byckr verify assets --root /mnt/fylo-restored --json`

    execCode = `# one request
echo '{"op":"inspectCollection","root":"/mnt/fylo","collection":"posts"}' | byckr exec --request -
byckr exec --request @request.json

# persistent loop
byckr exec --loop --root /mnt/fylo \\
  --max-request-bytes 1048576 \\
  --max-response-bytes 8388608 \\
  --exclusive-root`

    versionCode = `byckr --version
byckr version --output json`
}
