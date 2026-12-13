import CByckr

/// What a BYCKR call did; the numbers of `ByckrStatus` in `byckr.h`.
public enum ByckrCallStatus: UInt32, Sendable {
    case ok = 0
    case notFound = 1
    case error = 2
    case invalidArgument = 3
    case closed = 4
    case panic = 5

    init(_ status: ByckrStatus) {
        self = ByckrCallStatus(rawValue: status.rawValue) ?? .panic
    }
}
