import AppKit
import LeoGeraet
import LeoKern
import PDFKit
import UniformTypeIdentifiers

/// Drucken: Er öffnet den Druckdialog von macOS mit Vorschau. Drucker, Seiten und das Ja wählt dort der Nutzer, von selbst druckt er nie.
@MainActor
enum Druckdienst {
    /// Bleibt gehalten, solange der Dialog offen ist.
    private static var auftrag: NSPrintOperation?

    static func biete(_ h: Huelle) {
        h.biete("datei.drucken") { a in
            let name = Anhang.name(a["name"].alsText, 1)
            guard auftrag == nil else { throw LeoFehler.fehler("Ein Druckfenster ist noch offen.") }
            auftrag = try bereite(name, Data(base64Encoded: a["daten"].alsText ?? "") ?? Data())
            NSApp.activate()
            // Aus der Laufschleife, nicht aus diesem Aufruf heraus: Sonst stünde bis zum Schließen des Dialogs alles still, auch seine Stimme.
            RunLoop.main.perform(inModes: [.default]) {
                MainActor.assumeIsolated {
                    auftrag?.run()
                    auftrag = nil
                }
            }
            return ["name": .text(name), "stand": "offen"]
        }
    }

    static func bereite(_ name: String, _ d: Data) throws -> NSPrintOperation {
        guard !d.isEmpty else { throw LeoFehler.fehler("Es gibt nichts zu drucken.") }
        guard let info = NSPrintInfo.shared.copy() as? NSPrintInfo else { throw LeoFehler.fehler("Der Druckdialog ließ sich nicht öffnen.") }
        info.horizontalPagination = .fit
        info.verticalPagination = .automatic
        info.isVerticallyCentered = false
        let art = UTType(filenameExtension: (name as NSString).pathExtension) ?? .data
        let flaeche = NSRect(x: 0, y: 0, width: info.paperSize.width - info.leftMargin - info.rightMargin, height: info.paperSize.height - info.topMargin - info.bottomMargin)
        let o: NSPrintOperation
        if art.conforms(to: .pdf) {
            guard let p = PDFDocument(data: d), !p.isLocked, p.allowsPrinting, let q = p.printOperation(for: info, scalingMode: .pageScaleDownToFit, autoRotate: true) else { throw LeoFehler.nichtErlaubt("„\(name)“ lässt sich nicht drucken. Vielleicht ist es geschützt.") }
            o = q
        } else if art.conforms(to: .image), let b = NSImage(data: d) {
            let v = NSImageView(frame: flaeche)
            v.image = b
            v.imageScaling = .scaleProportionallyDown
            o = NSPrintOperation(view: v, printInfo: info)
        } else if art.conforms(to: .text), let t = String(data: d, encoding: .utf8) ?? String(data: d, encoding: .isoLatin1) {
            let v = NSTextView(frame: flaeche)
            v.font = .systemFont(ofSize: 11)
            v.textColor = .black
            v.string = t
            v.sizeToFit()
            o = NSPrintOperation(view: v, printInfo: info)
        } else {
            throw LeoFehler.nichtErlaubt("„\(name)“ kann ich nicht selbst drucken. Es gehen PDF, Bilder und Text.")
        }
        o.jobTitle = name
        o.showsPrintPanel = true
        o.showsProgressPanel = true
        return o
    }
}
