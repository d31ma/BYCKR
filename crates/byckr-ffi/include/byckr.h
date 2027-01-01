/*
 * BYCKR's C ABI (ADR 0026). The library is built from crates/byckr-ffi: a
 * static library for iOS and a shared library for Android.
 *
 * Inputs are a pointer and a length (UTF-8 JSON or text, no NUL needed),
 * borrowed for the call only. A pointer may be null only when its length is 0.
 * Every output is a ByckrBytes buffer that BYCKR owns; give it back to
 * byckr_bytes_free exactly once. A null output pointer means "ignore it".
 *
 * Results use the JSON of the matching machine-protocol result. Errors are
 * {"code", "message"} with the codes of api/errors/v1.json.
 *
 * A root is a handle number, never a pointer. Calls block and may flush to
 * disk: never call BYCKR on the UI thread. Calls may come from any thread.
 *
 * tests/header_matches_code.rs checks this file against src/c_abi.rs.
 */
#ifndef BYCKR_H
#define BYCKR_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define BYCKR_ABI_VERSION 1

typedef enum ByckrStatus {
    BYCKR_OK = 0,
    BYCKR_NOT_FOUND = 1,
    BYCKR_ERROR = 2,
    BYCKR_INVALID_ARGUMENT = 3,
    BYCKR_CLOSED = 4,
    BYCKR_PANIC = 5
} ByckrStatus;

typedef struct ByckrBytes {
    uint8_t *ptr;
    size_t len;
} ByckrBytes;

/* The ABI this library implements; compare with BYCKR_ABI_VERSION. */
uint32_t byckr_abi_version(void);

/*
 * Open the root or .vdbx database at path. options is JSON:
 * {"config": {...}, "identity": {...}, "create": {"mode": ...},
 *  "appId": "..."}, or empty;
 * create.mode is "plain", "protected" (with "admin") or "encrypted".
 * appId is for a desktop app only: its bundle id or package name, such as
 * "com.example.app". The database may then be in that app's own data folder
 * on the system disk. It counts for this open only.
 * key is an encrypted database's secret as bytes, at least 32 of them, or
 * empty; it is never part of the JSON. A wrong or short key answers EKEY; a
 * key beside an identity is refused. BYCKR copies the key and wipes its copy;
 * the caller wipes its own.
 */
ByckrStatus byckr_open(const uint8_t *path, size_t path_len,
                       const uint8_t *options, size_t options_len,
                       const uint8_t *key, size_t key_len,
                       uint64_t *out_root, ByckrBytes *out_error);

/* Close a root. The handle is gone afterwards, even when closing fails. */
ByckrStatus byckr_close(uint64_t root, ByckrBytes *out_error);

/* Create a document collection. */
ByckrStatus byckr_create_collection(uint64_t root,
                                    const uint8_t *name, size_t name_len,
                                    ByckrBytes *out);

/* Store a new document; the result is its TTID as a JSON string. */
ByckrStatus byckr_put(uint64_t root,
                      const uint8_t *collection, size_t collection_len,
                      const uint8_t *document, size_t document_len,
                      ByckrBytes *out);

/* Read one document: {"<id>": {...}}, or BYCKR_NOT_FOUND. */
ByckrStatus byckr_get(uint64_t root,
                      const uint8_t *collection, size_t collection_len,
                      const uint8_t *id, size_t id_len,
                      ByckrBytes *out);

/* Delete one document, keeping its tombstone: {"deleted": true}. */
ByckrStatus byckr_delete(uint64_t root,
                         const uint8_t *collection, size_t collection_len,
                         const uint8_t *id, size_t id_len,
                         ByckrBytes *out);

/* Every document a structured query matches, in TTID order. */
ByckrStatus byckr_find(uint64_t root,
                       const uint8_t *collection, size_t collection_len,
                       const uint8_t *query, size_t query_len,
                       ByckrBytes *out);

/*
 * One page of a query with $sort ($limit and $after optional):
 * {"items": [{"id", "doc"}], "nextCursor"}; nextCursor is null on the last
 * page and goes into $after for the next one.
 */
ByckrStatus byckr_find_page(uint64_t root,
                            const uint8_t *collection, size_t collection_len,
                            const uint8_t *query, size_t query_len,
                            ByckrBytes *out);

/* Make an identity's key where reference names: {"id", "publicKey"}. */
ByckrStatus byckr_identity_create(const uint8_t *reference, size_t reference_len,
                                  ByckrBytes *out);

/* Describe the identity reference names: {"id", "publicKey"}. */
ByckrStatus byckr_identity_show(const uint8_t *reference, size_t reference_len,
                                ByckrBytes *out);

/* Give back a buffer BYCKR returned. An empty buffer is ignored. */
void byckr_bytes_free(ByckrBytes bytes);

#ifdef __cplusplus
}
#endif

#endif /* BYCKR_H */
