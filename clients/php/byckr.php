<?php
// BYCKR client: the same client as fylo.php under its new name. It starts the
// `byckr` program unless $binary names another one. Fylo and FyloError stay in
// fylo.php for code that still uses the old names.

require_once __DIR__ . '/fylo.php';

class_alias(FyloError::class, 'ByckrError');

class Byckr extends Fylo
{
    public function __construct(string $root, string $binary = 'byckr', ?string $config = null)
    {
        parent::__construct($root, $binary, $config);
    }
}
