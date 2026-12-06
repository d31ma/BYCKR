@Service
export default class DocumentationSecurityService {
    schemaCode = `{
    "$encrypted": ["ssn", "email", "payload/verifier"],
    "id": "^[0-9]+$",
    "name": "^.+$",
    "email": "^.+$",
    "ssn?": "^[0-9-]+$",
    "payload?": { "verifier?": "^.+$" }
}`

    identityCode = `byckr identity create --store file:admin.pem
byckr identity create --store file:app.pem
byckr identity show file:app.pem --json
byckr create app.vdbx --admin file:admin.pem`

    grantCode = `byckr access grant app.vdbx --grantee web --key fpk1:p256:... \\
    --actions read --collection users \\
    --identity file:admin.pem --trust-anchor fid1:p256:...
byckr access list app.vdbx --identity file:app.pem --trust-anchor fid1:p256:...`

    configCode = `{
    "byckr": {
        "root": "./app.vdbx",
        "identity": "file:app.pem",
        "trustAnchor": "fid1:p256:..."
    }
}`

    migrateCode = `byckr access report ./old-root
byckr pack ./old-root --out app.vdbx --protect --admin file:admin.pem --drop-record-access`
}
