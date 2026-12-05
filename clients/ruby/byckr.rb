# BYCKR client: the same client as fylo.rb under its new name. It starts the
# `byckr` program unless `binary:` names another one. `Fylo` and `FyloError`
# stay in fylo.rb for code that still uses the old names.
require_relative "fylo"

ByckrError = FyloError

class Byckr < Fylo
  def self.open(root, binary: "byckr", config: nil)
    super(root, binary: binary, config: config)
  end

  def initialize(root, binary: "byckr", config: nil)
    super(root, binary: binary, config: config)
  end
end
