// BYCKR client: opens the same client as Fylo.java under its new name. It
// starts the `byckr` program unless binary names another one. Fylo stays in
// Fylo.java for code that still uses the old name.
import java.io.IOException;

public final class Byckr {
    public static final String BINARY = "byckr";

    private Byckr() {}

    public static Fylo open(String root) throws IOException {
        return new Fylo(root, BINARY);
    }

    public static Fylo open(String root, String binary) throws IOException {
        return new Fylo(root, binary);
    }
}
