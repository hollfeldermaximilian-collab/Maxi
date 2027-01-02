import Foundation

/// macOS färbt die Menüleiste nach dem Bild des Schreibtischs, nicht nach dem Fenster darüber. Läuft der lebendige Hintergrund, liegt darum ein dunkles Bild darunter, und hier steht, was vorher da war.
/// Das Bild des Nutzers darf dabei nie verloren gehen: Getauscht wird nur, was sich danach genau so zurücklegen lässt, und gemerkt wird, bevor getauscht wird.
public struct Bildtausch: Codable, Equatable, Sendable {
    /// Ein Bild auf einem Bildschirm und wie es dort liegt.
    public struct Lage: Codable, Equatable, Sendable {
        public var bild: String
        /// Skalierung, Beschnitt und Farbe daneben, so wie macOS sie nennt. `nil`, wenn es nichts dazu sagt.
        public var mass: Int?, beschnitten: Bool?, farbe: [Double]?
        public init(bild: String, mass: Int? = nil, beschnitten: Bool? = nil, farbe: [Double]? = nil) { (self.bild, self.mass, self.beschnitten, self.farbe) = (bild, mass, beschnitten, farbe) }
    }
    /// Je Bildschirm, nach dessen fester Kennung.
    private var vorher: [String: Lage] = [:]
    public init() {}
    /// Hier war schon einmal etwas getauscht. Auf einem Space, den lange niemand besucht hat, kann das dunkle Bild noch liegen.
    public var gebraucht: Bool { !vorher.isEmpty }

    /// Darf das dunkle Bild jetzt dorthin? Wenn ja, ist gemerkt, was dort lag.
    /// - Parameters:
    ///   - da: was gerade dort liegt
    ///   - dunkel: das eigene dunkle Bild. Es wird nie als Bild des Nutzers gemerkt.
    ///   - neu: Der Hintergrund geht gerade erst an, dann gilt, was jetzt da ist. Sonst ist es ein anderer Space: Liegt dort ein anderes Bild, bleibt es liegen, denn zurücklegen lässt sich je Bildschirm nur eines.
    public mutating func tausche(_ schirm: String, da: Lage, dunkel: String, neu: Bool, heim: String) -> Bool {
        guard da.bild != dunkel, Self.geeignet(da.bild, heim: heim), neu || vorher[schirm] == nil || vorher[schirm] == da else { return false }
        vorher[schirm] = da
        return true
    }
    /// Was wieder hingehört. `nil`, wenn dort gar nicht das dunkle Bild liegt: Dann hat der Nutzer inzwischen selbst gewählt.
    public func zurueck(_ schirm: String, da: String, dunkel: String) -> Lage? { da == dunkel ? vorher[schirm] : nil }

    /// Lässt sich dieses Bild später genau so zurücklegen?
    public static func geeignet(_ pfad: String, heim: String) -> Bool {
        let t = pfad as NSString
        guard ["heic", "heif", "jpg", "jpeg", "png", "tif", "tiff", "bmp", "gif", "webp"].contains(t.pathExtension.lowercased()) else { return false }
        // So heißt es auch, wenn in Wahrheit ein Film oder eine Farbe eingestellt ist. Zurück käme dann ein anderes Bild.
        guard !t.lastPathComponent.hasPrefix("DefaultDesktop") else { return false }
        // Nach diesen Ordnern müsste macOS erst fragen, und ohne ein Ja käme das Bild nicht zurück.
        return !["Desktop", "Documents", "Downloads"].contains { pfad.hasPrefix(heim + "/" + $0 + "/") } && !pfad.hasPrefix("/Volumes/")
    }
}
