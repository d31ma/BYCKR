package io.github.d31ma.byckr

/**
 * The JNI functions of `libbyckr_ffi.so` (byckr-ffi's `jni_calls.rs`).
 *
 * Every function takes UTF-8 bytes and answers one byte array: the first byte
 * is the [ByckrStatus], the rest is JSON. Calls block and may write to disk, so
 * never call them on the main thread.
 */
internal object ByckrNative {
    private const val LIBRARY = "byckr_ffi"

    init {
        System.loadLibrary(LIBRARY)
        install()
    }

    /** Hand BYCKR the Java VM and [ByckrKeystore], for `android-keystore:` keys. */
    @JvmStatic external fun install()

    @JvmStatic external fun abiVersion(): Int

    @JvmStatic external fun open(path: ByteArray, options: ByteArray, key: ByteArray): ByteArray

    @JvmStatic external fun close(root: Long): ByteArray

    @JvmStatic external fun createCollection(root: Long, name: ByteArray): ByteArray

    @JvmStatic external fun put(root: Long, collection: ByteArray, document: ByteArray): ByteArray

    @JvmStatic external fun get(root: Long, collection: ByteArray, id: ByteArray): ByteArray

    @JvmStatic external fun delete(root: Long, collection: ByteArray, id: ByteArray): ByteArray

    @JvmStatic external fun find(root: Long, collection: ByteArray, query: ByteArray): ByteArray

    @JvmStatic external fun findPage(root: Long, collection: ByteArray, query: ByteArray): ByteArray

    @JvmStatic external fun identityCreate(reference: ByteArray): ByteArray

    @JvmStatic external fun identityShow(reference: ByteArray): ByteArray
}
