import AppKit
import LeoKern
import UniformTypeIdentifiers

/// Gibt der Seite ihre Listen: dieselbe Schnittstelle wie die Datenbank auf claude.ai, nur auf diesem Gerät.
@MainActor
public final class Ablagedienst {
    public let ablage: Ablage
    /// Jede Änderung, `fremd` aus einer Sicherung.
    var beiAenderung: [(_ liste: String, _ fremd: Bool) -> Void] = []

    init(_ h: Huelle, ordner: URL?) {
        let a = Ablage(ordner: ordner)
        ablage = a
        h.biete("ablage.alles") { _ in ["listen": .objekt(Dictionary(uniqueKeysWithValues: a.namen.map { ($0, Wert.liste(a.lies($0))) }))] }
        h.biete("ablage.lies") { .liste(a.lies(try $0.pflicht("liste", "die Liste"))) }
        h.biete("ablage.setze") { w in
            let id = try w.pflicht("id", "eine Kennung")
            try a.setze(try w.pflicht("liste", "die Liste"), id, w["daten"].felder)
            return ["id": .text(id)]
        }
        h.biete("ablage.loesche") { w in
            let id = try w.pflicht("id", "eine Kennung")
            a.loesche(try w.pflicht("liste", "die Liste"), id)
            return ["id": .text(id)]
        }
        h.biete("ablage.uebernimm") { w in
            let r = try a.uebernimm(w["daten"])
            return ["eintraege": .zahl(Double(r.eintraege)), "listen": .zahl(Double(r.listen))]
        }
        h.biete("datei.sichern") { w in
            guard let name = w.feld("name")?.replacingOccurrences(of: "/", with: "-"), let t = w["text"].alsText else { throw LeoFehler.fehler("Es gibt nichts zu sichern.") }
            try await Dialoge.sichere(name, Data(t.utf8))
            return ["name": .text(name)]
        }
        h.biete("datei.binaer") { w in
            guard let name = w.feld("name")?.replacingOccurrences(of: "/", with: "-"), let t = w["daten"].alsText, let d = Data(base64Encoded: t), !d.isEmpty else { throw LeoFehler.fehler("Es gibt nichts zu sichern.") }
            try await Dialoge.sichere(name, d)
            return ["name": .text(name)]
        }
        a.beiAenderung = { [weak self] liste, fremd in
            Task { @MainActor in
                if fremd { h.melde("ablage.neu", ["liste": .text(liste)]) }
                self?.beiAenderung.forEach { $0(liste, fremd) }
            }
        }
    }
}

/// Fenster des Systems, die über der Seite erscheinen.
@MainActor
public enum Dialoge {
    public static var fenster: () -> NSWindow? = { NSApp.keyWindow ?? NSApp.mainWindow }

    /// `fremd`: Kommt von außen. macOS ist damit dann so vorsichtig wie mit Dateien aus Mail oder Safari.
    public static func sichere(_ name: String, _ d: Data, fremd: Bool = false) async throws {
        let t = NSSavePanel()
        t.nameFieldStringValue = name
        t.canCreateDirectories = true
        NSApp.activate()
        guard await t.begin() == .OK, let u = t.url else { throw LeoFehler.abgebrochen }
        try d.write(to: u, options: .atomic)
        if fremd { vonFremden(u) }
    }
    public static func vonFremden(_ wo: URL) {
        var u = wo, v = URLResourceValues()
        v.quarantineProperties = [kLSQuarantineTypeKey as String: kLSQuarantineTypeEmailAttachment as String, kLSQuarantineAgentNameKey as String: "L.E.O."]
        do { try u.setResourceValues(v) } catch { protokoll.error("Vermerk „von außen“: \(error)") }
    }

    static func waehle(_ arten: [UTType], _ satz: String) async throws -> URL {
        let t = NSOpenPanel()
        t.allowedContentTypes = arten
        t.message = satz
        t.prompt = "Wählen"
        NSApp.activate()
        guard await t.begin() == .OK, let u = t.url else { throw LeoFehler.abgebrochen }
        return u
    }

    /// Fragt nach einem Geheimnis. Was getippt wird, bleibt verdeckt und kommt nie in die Seite.
    static func geheim(_ titel: String, _ text: String, muster: String = "sk-ant-…") async -> String? {
        let a = NSAlert()
        a.messageText = titel
        a.informativeText = text
        a.addButton(withTitle: "Sichern")
        a.addButton(withTitle: "Abbrechen")
        let f = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        f.placeholderString = muster
        a.accessoryView = f
        a.window.initialFirstResponder = f
        a.window.level = .floating
        NSApp.activate()
        let r = a.runModal()
        let t = f.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        f.stringValue = ""
        return r == .alertFirstButtonReturn && !t.isEmpty ? t : nil
    }
}
