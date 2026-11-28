@Service
export default class DocumentationVersioningService {
    cliCode = `byckr checkout -b feature/docs --root /mnt/fylo
byckr commit -m "snapshot feature docs" --root /mnt/fylo
byckr branch --root /mnt/fylo
byckr log    --root /mnt/fylo
byckr status --root /mnt/fylo
byckr diff   --root /mnt/fylo
byckr restore-commit 4UUB32VGUDW --root /mnt/fylo --force
byckr merge feature/docs -m "merge feature docs" --root /mnt/fylo
byckr checkout main --root /mnt/fylo`

    layoutCode = `<root>/.fylo-vcs/
  HEAD                      # active branch ref
  refs/heads/<branch>.json  # branch metadata and latest commit id
  branches/<branch>/        # hidden working tree for non-main branches
    .collections/...
  commits/<commit-id>/      # commit metadata and root tree hash
  objects/<hh>/<hash>       # verified content-addressed blobs and tree nodes
  staging/<transaction>/    # durable restore/merge recovery transactions`
}
