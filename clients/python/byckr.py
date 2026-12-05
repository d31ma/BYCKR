"""BYCKR client: the same client as fylo.py under its new name.

It starts the `byckr` program unless `binary` names another one. `Fylo` and
`FyloError` stay in fylo.py for code that still uses the old names.
"""

from fylo import Fylo, FyloError

ByckrError = FyloError


class Byckr(Fylo):
    def __init__(self, root, binary="byckr", config=None):
        super().__init__(root, binary=binary, config=config)


__all__ = ["Byckr", "ByckrError", "Fylo", "FyloError"]
