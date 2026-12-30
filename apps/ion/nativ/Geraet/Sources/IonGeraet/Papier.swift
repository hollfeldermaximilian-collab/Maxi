import ImageIO
import IonKern
import PDFKit
import UniformTypeIdentifiers

/// Liest PDFs mit dem, was das Gerät mitbringt. Nachgeladen wird nichts, und das Dokument verlässt das Gerät hier nicht.
/// Heraus kommen nur Text und Seitenbilder. Was darin steht, bleibt für die Seite fremder Inhalt: Auskunft, nie Anweisung.
@MainActor
enum Papier {
    nonisolated private static let hoechstens = 40_000_000
    private static var ankunft = (id: "", daten: Data())

    /// `papier.lesen {id, teil, mehr?, seiten?, zeichen?, bilder?}`: Die Datei kommt in Stücken, das letzte ohne `mehr`.
    /// → `{seiten, texte: [je Seite], bilder: [JPEG in Base64]}` oder `{grund: 'kennwort' | 'kaputt'}`. Bilder nur, wenn kaum Text darin steht.
    static func melde(_ h: Huelle) {
        h.biete("papier.lesen") { a in
            let id = try a.pflicht("id", "eine Kennung")
            guard let teil = Data(base64Encoded: a["teil"].alsText ?? "") else { throw IonFehler.fehler("Das Dokument kam nicht vollständig an.") }
            if ankunft.id != id { ankunft = (id, Data()) }
            guard ankunft.daten.count + teil.count <= hoechstens else { ankunft = ("", Data()); throw IonFehler.fehler("Das Dokument ist zu groß für mich.") }
            ankunft.daten.append(teil)
            if a["mehr"].alsJa == true { return [:] }
            let d = ankunft.daten
            ankunft = ("", Data())
            func zahl(_ k: String, _ sonst: Double, _ bis: Double) -> Int { Int(min(bis, max(0, a[k].alsZahl ?? sonst))) }
            let seiten = zahl("seiten", 40, 200), zeichen = zahl("zeichen", 48000, 200_000), bilder = zahl("bilder", 0, 8)
            return await Task.detached(priority: .userInitiated) { lies(d, seiten: seiten, zeichen: zeichen, bilder: bilder) }.value
        }
    }

    nonisolated private static func lies(_ d: Data, seiten: Int, zeichen: Int, bilder: Int) -> Wert {
        guard let p = PDFDocument(data: d) else { return ["grund": "kaputt"] }
        if p.isLocked { return ["grund": "kennwort"] }
        guard p.pageCount > 0 else { return ["grund": "kaputt"] }
        var texte: [String] = [], voll = 0
        for i in 0..<min(p.pageCount, seiten) where voll < zeichen {
            autoreleasepool {
                let t = p.page(at: i)?.string ?? ""
                texte.append(String(t.prefix(zeichen)))
                voll += t.filter { !$0.isWhitespace }.count
            }
        }
        var fotos: [Wert] = []
        // Unter dreißig Zeichen je Seite ist es ein Scan.
        if voll < 30 * texte.count {
            for i in 0..<min(p.pageCount, bilder) { autoreleasepool { if let b = p.page(at: i).flatMap(bild) { fotos.append(.text(b.base64EncodedString())) } } }
        }
        return ["seiten": .zahl(Double(p.pageCount)), "texte": .liste(texte.map { .text($0) }), "bilder": .liste(fotos)]
    }

    nonisolated private static func bild(_ s: PDFPage) -> Data? {
        let r = s.bounds(for: .cropBox), lang = max(r.width, r.height)
        guard lang > 0 else { return nil }
        let k = min(3, 1700 / lang), quer = s.rotation % 180 != 0
        let b = s.thumbnail(of: CGSize(width: (quer ? r.height : r.width) * k, height: (quer ? r.width : r.height) * k), for: .cropBox)
        #if os(macOS)
        let c = b.cgImage(forProposedRect: nil, context: nil, hints: nil)
        #else
        let c = b.cgImage
        #endif
        let aus = NSMutableData()
        guard let c, let z = CGImageDestinationCreateWithData(aus, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(z, c, [kCGImageDestinationLossyCompressionQuality: 0.85, kCGImageDestinationImageMaxPixelSize: 1700] as [CFString: Any] as CFDictionary)
        return CGImageDestinationFinalize(z) ? aus as Data : nil
    }
}
