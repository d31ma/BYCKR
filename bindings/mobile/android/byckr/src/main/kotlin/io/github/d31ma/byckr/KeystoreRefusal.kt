package io.github.d31ma.byckr

/** An expected Keystore refusal, which [ByckrKeystore] answers as its [kind] byte. */
internal class KeystoreRefusal(val kind: Byte, message: String) : Exception(message)
