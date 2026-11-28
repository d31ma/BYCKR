// BYCKR client: the same client as fylo.dart under its new name. It starts the
// `byckr` program unless [binary] names another one. `Fylo` stays in
// fylo.dart for code that still uses the old name.
import 'fylo.dart';

export 'fylo.dart';

typedef ByckrException = FyloException;

class Byckr {
  Byckr._();

  /// Start a warm byckr process rooted at [root]. [config] is an optional application.json path.
  static Future<Fylo> open(String root,
          {String binary = 'byckr', String? config}) =>
      Fylo.open(root, binary: binary, config: config);
}
