import Foundation

/// A BYCKR call that did not work. `code` is a code of BYCKR's error list
/// (`api/errors/v1.json`), such as `EROOTCLOSED`, `EBADREQUEST` or `EKEY`.
public struct ByckrError: Error, CustomStringConvertible {
    public let status: ByckrCallStatus
    public let code: String
    public let message: String

    public var description: String { "\(code): \(message)" }
}
