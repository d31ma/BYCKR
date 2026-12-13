package io.github.d31ma.byckr

/**
 * A BYCKR call that did not work. [code] is a code of BYCKR's error list
 * (`api/errors/v1.json`), such as `EROOTCLOSED` or `EBADREQUEST`.
 */
class ByckrException(
    val status: ByckrStatus,
    val code: String,
    message: String,
) : RuntimeException("$code: $message")
