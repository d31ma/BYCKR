// BYCKR client: opens the same client as Fylo.cs under its new name. It starts
// the `byckr` program unless binary names another one. Fylo stays in Fylo.cs
// for code that still uses the old name.
namespace Fylo
{
    public static class Byckr
    {
        public static Fylo Open(string root, string binary = "byckr") => new Fylo(root, binary);
    }
}
