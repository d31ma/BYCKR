@Service
export default class DocumentationVersioningService {
    cliCode = `byckr checkout -b feature/docs --root /Volumes/Data/byckr
byckr commit -m "snapshot feature docs" --root /Volumes/Data/byckr
byckr branch --root /Volumes/Data/byckr
byckr log    --root /Volumes/Data/byckr
byckr status --root /Volumes/Data/byckr
byckr diff   --root /Volumes/Data/byckr
byckr restore-commit 4UUB32VGUDW --root /Volumes/Data/byckr --force
byckr merge feature/docs -m "merge feature docs" --root /Volumes/Data/byckr
byckr checkout main --root /Volumes/Data/byckr`

    layoutCode = `<root>/.fylo-vcs/
  HEAD                      # active branch ref
  refs/heads/<branch>.json  # branch metadata and latest commit id
  branches/<branch>/        # hidden working tree for non-main branches
    .collections/...
  commits/<commit-id>/      # commit metadata and root tree hash
  objects/<hh>/<hash>       # verified content-addressed blobs and tree nodes
  staging/<transaction>/    # durable restore/merge recovery transactions`
}
