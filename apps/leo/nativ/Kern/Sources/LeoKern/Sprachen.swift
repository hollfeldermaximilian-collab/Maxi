/// Wer welche Sprache spricht: Leos eigene Stimme oder eine von Apple.
public enum Sprachen {
    /// Was das eigene Sprachmodell kann. Dieselbe Liste steht in der Seite als `KEHLSPR`.
    public static let eigene: Set<String> = ["de", "en", "es", "fr", "it", "pt", "nl", "pl", "tr", "ru", "uk", "ar", "ja", "ko", "cs", "hr", "el", "sv", "da", "ro", "hu", "hi", "bg", "fi", "et", "lt", "lv", "sk", "sl", "id", "vi"]

    /// Das Kürzel, unter dem die Seite eine Sprache führt: „nb-NO“ wird „no“, „fil-PH“ wird „tl“ und nicht Finnisch.
    /// Kantonesisch ist etwas anderes als das, was mit Chinesisch gemeint ist, und bekommt deshalb ein eigenes.
    public static func kuerzel(_ kennung: String) -> String {
        let t = kennung.lowercased().split { $0 == "-" || $0 == "_" }.map(String.init)
        switch t.first {
        case "nb", "nn": return "no"
        case "fil": return "tl"
        case "iw": return "he"
        case "zh" where t.contains("hk") || t.contains("mo"): return "yue"
        default: return t.first ?? ""
        }
    }
}
