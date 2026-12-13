package io.github.d31ma.byckr

import org.json.JSONObject

/** One answer of [ByckrNative]: its status byte, then its JSON. */
internal class ByckrAnswer(bytes: ByteArray) {
    val status: ByckrStatus = ByckrStatus.of(bytes.first().toInt())
    private val json: String = String(bytes, 1, bytes.size - 1, Charsets.UTF_8)

    /** The JSON text of a call that worked. */
    fun text(): String {
        requireOk()
        return json
    }

    /** The JSON object of a call that worked. */
    fun objectValue(): JSONObject = JSONObject(text())

    /** The JSON object, or `null` when BYCKR answered [ByckrStatus.NOT_FOUND]. */
    fun objectOrNull(): JSONObject? {
        if (status == ByckrStatus.NOT_FOUND) return null
        return objectValue()
    }

    private fun requireOk() {
        if (status != ByckrStatus.OK) throw failure()
    }

    private fun failure(): ByckrException {
        val error = JSONObject(json)
        return ByckrException(status, error.optString(CODE), error.optString(MESSAGE))
    }

    private companion object {
        const val CODE = "code"
        const val MESSAGE = "message"
    }
}
