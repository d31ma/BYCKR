@Service
export default class DocumentationQueryingService {
    explainCode = `const plan = await db.executeSQL(
    "EXPLAIN SELECT * FROM posts WHERE title = 'Hello'"
)
// { operation: 'SELECT', collection: 'posts', access: [...], executed: false }`

    cliSqlCode = `byckr sql "EXPLAIN SELECT * FROM posts WHERE published = true" --root /Volumes/Data/byckr`

    pageCode = `{"op":"findDocs","collection":"posts","query":{"$ops":[]},"page":{"limit":256}}
{"op":"findDocs","collection":"posts","query":{"$ops":[]},"page":{"limit":256,"cursor":"<opaque>"}}`

    postgrestCode = `role=eq.admin&age=gte.30    // translated by queryFromSearch() into a findDocs query`
}
