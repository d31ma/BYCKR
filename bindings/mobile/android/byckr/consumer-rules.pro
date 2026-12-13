# The JNI functions are found by name: keep ByckrNative and its native methods,
# and the ByckrKeystore functions that BYCKR's native code calls.
-keep class io.github.d31ma.byckr.ByckrNative { native <methods>; }
-keep class io.github.d31ma.byckr.ByckrKeystore { public static byte[] *(...); }
