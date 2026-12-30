import Foundation
import IonKern
import UniformTypeIdentifiers
#if os(macOS)
import AppKit
#else
import UIKit
#endif

/// Gibt der Seite ihre Listen: dieselbe Schnittstelle wie die Datenbank auf claude.ai, nur auf diesem Gerät.
@MainActor
public final class Ablagedienst {
    public let ablage: Ablage
    /// Jede Änderung, `fremd` vom gekoppelten Gerät.
    var beiAenderung: [(_ liste: String, _ fremd: Bool) -> Void] = []

    init(_ h: Huelle, ordner: URL?) {
        let a = Ablage(ordner: ordner)
        ablage = a
        h.biete("ablage.alles") { _ in ["listen": .objekt(Dictionary(uniqueKeysWithValues: a.namen.filter { $0 != Ablage.verdraengt }.map { ($0, Wert.liste(a.lies($0))) }))] }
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
            guard let name = w.feld("name")?.replacingOccurrences(of: "/", with: "-"), let t = w["text"].alsText else { throw IonFehler.fehler("Es gibt nichts zu sichern.") }
            try await Dialoge.sichere(name, Data(t.utf8))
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
    #if os(macOS)
    public static var fenster: () -> NSWindow? = { NSApp.keyWindow ?? NSApp.mainWindow }

    static func sichere(_ name: String, _ d: Data) async throws {
        let t = NSSavePanel()
        t.nameFieldStringValue = name
        t.canCreateDirectories = true
        NSApp.activate()
        guard await t.begin() == .OK, let u = t.url else { throw IonFehler.abgebrochen }
        try d.write(to: u, options: .atomic)
    }

    static func waehle(_ arten: [UTType], _ satz: String) async throws -> URL {
        let t = NSOpenPanel()
        t.allowedContentTypes = arten
        t.message = satz
        t.prompt = "Wählen"
        NSApp.activate()
        guard await t.begin() == .OK, let u = t.url else { throw IonFehler.abgebrochen }
        return u
    }

    /// Fragt nach einem Geheimnis. Was getippt wird, bleibt verdeckt und kommt nie in die Seite.
    static func geheim(_ titel: String, _ text: String) async -> String? {
        let a = NSAlert()
        a.messageText = titel
        a.informativeText = text
        a.addButton(withTitle: "Sichern")
        a.addButton(withTitle: "Abbrechen")
        let f = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        f.placeholderString = "sk-ant-…"
        a.accessoryView = f
        a.window.initialFirstResponder = f
        a.window.level = .floating
        NSApp.activate()
        let r = a.runModal()
        let t = f.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        f.stringValue = ""
        return r == .alertFirstButtonReturn && !t.isEmpty ? t : nil
    }
    #else
    static func oben() -> UIViewController? {
        let s = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        var v = (s.first { $0.activationState == .foregroundActive } ?? s.first)?.keyWindow?.rootViewController
        while let n = v?.presentedViewController, !n.isBeingDismissed { v = n }
        return v
    }

    static func sichere(_ name: String, _ d: Data) async throws {
        guard let oben = oben() else { throw IonFehler.nichtDa("Dafür muss Ion geöffnet sein.") }
        let ordner = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: ordner, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: ordner) }
        let u = ordner.appending(path: name)
        try d.write(to: u)
        let w = Dateiwahl(), p = UIDocumentPickerViewController(forExporting: [u], asCopy: true)
        p.delegate = w
        let ziel = await withCheckedContinuation { f in w.fertig = f; oben.present(p, animated: true) }
        withExtendedLifetime(w) {}
        guard ziel != nil else { throw IonFehler.abgebrochen }
    }

    /// Das System legt eine Kopie an, auf die Ion zugreifen darf. Den Satz dazu zeigt die Auswahl auf dem iPhone nicht.
    static func waehle(_ arten: [UTType], _ satz: String) async throws -> URL {
        guard let oben = oben() else { throw IonFehler.nichtDa("Dafür muss Ion geöffnet sein.") }
        let w = Dateiwahl(), p = UIDocumentPickerViewController(forOpeningContentTypes: arten, asCopy: true)
        p.delegate = w
        let u = await withCheckedContinuation { f in w.fertig = f; oben.present(p, animated: true) }
        withExtendedLifetime(w) {}
        guard let u else { throw IonFehler.abgebrochen }
        return u
    }
    private final class Dateiwahl: NSObject, UIDocumentPickerDelegate {
        var fertig: CheckedContinuation<URL?, Never>?
        func documentPicker(_ c: UIDocumentPickerViewController, didPickDocumentsAt u: [URL]) { fertig?.resume(returning: u.first); fertig = nil }
        func documentPickerWasCancelled(_ c: UIDocumentPickerViewController) { fertig?.resume(returning: nil); fertig = nil }
    }

    static func geheim(_ titel: String, _ text: String) async -> String? {
        guard let oben = oben() else { return nil }
        return await withCheckedContinuation { f in
            let a = UIAlertController(title: titel, message: text, preferredStyle: .alert)
            a.addTextField { t in t.isSecureTextEntry = true; t.placeholder = "sk-ant-…"; t.autocorrectionType = .no; t.textContentType = .password }
            a.addAction(UIAlertAction(title: "Abbrechen", style: .cancel) { _ in f.resume(returning: nil) })
            a.addAction(UIAlertAction(title: "Sichern", style: .default) { _ in
                let t = a.textFields?.first?.text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                a.textFields?.first?.text = nil
                f.resume(returning: t.isEmpty ? nil : t)
            })
            oben.present(a, animated: true)
        }
    }
    #endif
}
