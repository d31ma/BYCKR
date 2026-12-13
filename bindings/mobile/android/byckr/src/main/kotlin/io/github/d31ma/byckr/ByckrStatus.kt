package io.github.d31ma.byckr

/** What a BYCKR call did; the same numbers as `ByckrStatus` in `byckr.h`. */
enum class ByckrStatus(val number: Int) {
    OK(0),
    NOT_FOUND(1),
    ERROR(2),
    INVALID_ARGUMENT(3),
    CLOSED(4),
    PANIC(5);

    companion object {
        /** The status with [number]; an unknown number is [PANIC]. */
        fun of(number: Int): ByckrStatus = entries.firstOrNull { it.number == number } ?: PANIC
    }
}
