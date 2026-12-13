package io.github.d31ma.byckr

import org.json.JSONObject

/** Application identities (ADR 0021): keys named by a key reference. */
object ByckrIdentity {
    /** Make the key [reference] names: `{"id", "publicKey"}`. */
    fun create(reference: String): JSONObject =
        ByckrAnswer(ByckrNative.identityCreate(reference.toByteArray(Charsets.UTF_8))).objectValue()

    /** Describe the identity [reference] names: `{"id", "publicKey"}`. */
    fun show(reference: String): JSONObject =
        ByckrAnswer(ByckrNative.identityShow(reference.toByteArray(Charsets.UTF_8))).objectValue()
}
