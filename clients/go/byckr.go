package fylo

// Byckr is the client under its new name. The package keeps the import name
// fylo until the module path moves with the client rename.
type Byckr = Fylo

// ByckrBinary is the program OpenByckr starts.
const ByckrBinary = "byckr"

// OpenByckr starts a warm byckr process rooted at root.
func OpenByckr(root string) (*Byckr, error) {
	return Open(root, ByckrBinary)
}
