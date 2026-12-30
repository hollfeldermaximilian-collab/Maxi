import Foundation

/// Teilstücke einer Datei, wie sie der Browserkern bei Ton verlangt.
public enum Teilstueck {
    /// - Returns: der Bereich, `nil` für die ganze Datei. Unerfüllbares wirft.
    public static func lies(_ kopf: String?, von zahl: Int) throws -> Range<Int>? {
        guard let kopf, let k = kopf.wholeMatch(of: #/\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*/#.ignoresCase()) else { return nil }
        let a = Int(k.1), z = Int(k.2)
        let r: Range<Int>
        switch (a, z) {
        case (let a?, let z?): guard a <= z else { return nil }; r = a..<min(z + 1, max(a, zahl))
        case (let a?, nil): r = a..<max(a, zahl)
        // „bytes=-500“: die letzten 500.
        case (nil, let z?): r = max(0, zahl - z)..<zahl
        case (nil, nil): return nil
        }
        guard !r.isEmpty, r.lowerBound < zahl else { throw IonFehler.nichtDa("So viel ist nicht da.") }
        return r
    }
}
