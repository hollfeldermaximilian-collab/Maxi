import AppKit
import LeoGeraet
import LeoKern

/// Liest und legt Fenster ganzer Arbeitsplätze: `anordnung.lesen`, `anordnung.legen`. Titel und Inhalte nennt er nicht, gemerkt wird auf der Seite.
/// Bewegt werden nur Fenster, die schon offen sind. Geöffnet wird mit `programm.oeffnen`, geschlossen nie.
@MainActor
final class Anordnungsdienst {
    init(_ h: Huelle) {
        h.biete("anordnung.lesen") { _ in
            let schirme = Self.schirme()
            let l = Self.offen().map { Self.beschreibe($0, schirme) }
            return ["schirme": .zahl(Double(schirme.count)), "fenster": .liste(l)]
        }
        h.biete("anordnung.legen") { a in try await Self.lege(a) }
    }

    private struct Schirm { let ganz: CGRect, frei: CGRect }
    private struct Fenster { let programm: NSRunningApplication, nr: Int, rahmen: CGRect }

    /// Von links nach rechts, gezählt von oben links wie die Bedienungshilfen.
    private static func schirme() -> [Schirm] {
        let hoehe = Double(NSScreen.screens.first?.frame.height ?? 0)
        let l = NSScreen.screens.map { Schirm(ganz: Fensterplatz.gespiegelt($0.frame, hoehe: hoehe), frei: Fensterplatz.gespiegelt($0.visibleFrame, hoehe: hoehe)) }
        return l.sorted { ($0.ganz.minX, $0.ganz.minY) < ($1.ganz.minX, $1.ganz.minY) }
    }
    /// Was gerade zu sehen ist, das vorderste zuerst. Dafür braucht macOS keine Erlaubnis, Titel gibt es so auch keine.
    private static func offen() -> [Fenster] {
        let roh = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        var zahl: [pid_t: Int] = [:], l: [Fenster] = []
        for d in roh {
            guard d[kCGWindowLayer as String] as? Int == 0, let pid = d[kCGWindowOwnerPID as String] as? pid_t, let b = d[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b as CFDictionary), r.width >= 120, r.height >= 80 else { continue }
            guard let p = NSRunningApplication(processIdentifier: pid), p != .current, p.activationPolicy == .regular, p.bundleIdentifier != nil else { continue }
            let n = zahl[pid] ?? 0
            zahl[pid] = n + 1
            l.append(Fenster(programm: p, nr: n, rahmen: r))
        }
        return l
    }
    private static func wie(_ r: CGRect, _ s: Schirm) -> String {
        if r.width >= s.ganz.width - 2, r.maxY >= s.ganz.maxY - 2, r.minY < s.frei.minY - 2 || r.height > s.frei.height + 4 { return "vollbild" }
        return abs(r.width - s.frei.width) < 6 && abs(r.height - s.frei.height) < 6 ? "gross" : "normal"
    }
    private static func beschreibe(_ f: Fenster, _ schirme: [Schirm]) -> Wert {
        guard !schirme.isEmpty else { return [:] }
        let i = Anordnung.schirm(f.rahmen, schirme.map(\.ganz)), a = Anordnung.anteil(f.rahmen, schirme[i].frei)
        return ["name": .text(f.programm.localizedName ?? ""), "programm": .text(f.programm.bundleIdentifier ?? ""), "nr": .zahl(Double(f.nr)), "schirm": .zahl(Double(i)), "wie": .text(wie(f.rahmen, schirme[i])),
                "x": .zahl(Double(a.minX)), "y": .zahl(Double(a.minY)), "b": .zahl(Double(a.width)), "h": .zahl(Double(a.height))]
    }

    private static func lege(_ a: Wert) async throws -> Wert {
        let soll = try a["fenster"].elemente.prefix(60).map { try Anordnung.Eintrag($0) }
        guard !soll.isEmpty else { throw LeoFehler.fehler("Es gibt nichts anzuordnen.") }
        try Bedienung.verlange()
        let schirme = Self.schirme()
        guard !schirme.isEmpty else { throw LeoFehler.nichtDa("Ich finde keinen Bildschirm.") }
        // Die Reihenfolge der Fenster ändert sich beim Bewegen. Also erst alle nehmen, dann legen.
        var fenster: [String: [AXUIElement]] = [:], name: [String: String] = [:]
        for k in Set(soll.map(\.programm)) {
            guard let p = NSRunningApplication.runningApplications(withBundleIdentifier: k).first(where: { $0 != .current && !$0.isTerminated }) else { continue }
            name[k] = p.localizedName ?? k
            let alle = Bedienung.lies(Bedienung.programm(p.processIdentifier), kAXWindowsAttribute) as? [AXUIElement] ?? []
            fenster[k] = alle.filter { ["", "AXStandardWindow"].contains(Bedienung.text($0, kAXSubroleAttribute)) }
        }
        var da: [Wert] = [], vorher: [Wert] = []
        for s in soll {
            guard let l = fenster[s.programm], s.nr < l.count else {
                da.append(["programm": .text(s.programm), "nr": .zahl(Double(s.nr)), "stand": "fehlt"])
                continue
            }
            let f = l[s.nr], n = name[s.programm] ?? ""
            var stand = "nein", grund: String?
            if let r = Bedienung.rahmen(f) {
                let i = Anordnung.schirm(r, schirme.map(\.ganz)), v = Anordnung.anteil(r, schirme[i].frei)
                let klein = Bedienung.lies(f, kAXMinimizedAttribute) as? Bool == true, voll = Bedienung.lies(f, "AXFullScreen") as? Bool == true
                vorher.append(["programm": .text(s.programm), "nr": .zahl(Double(s.nr)), "schirm": .zahl(Double(i)), "wie": .text(klein ? "klein" : voll ? "vollbild" : "normal"),
                               "x": .zahl(Double(v.minX)), "y": .zahl(Double(v.minY)), "b": .zahl(Double(v.width)), "h": .zahl(Double(v.height))])
                do { stand = try await setze(f, s, schirme[Anordnung.gibt(s.schirm, schirme.count)].frei) ? "da" : "ungefaehr" } catch let e as LeoFehler { grund = e.satz }
            } else { grund = "\(n) verrät nicht, wo sein Fenster liegt." }
            da.append(.aus(["programm": .text(s.programm), "nr": .zahl(Double(s.nr)), "name": .text(n), "stand": .text(stand), "grund": grund.map { .text($0) }]))
        }
        return ["schirme": .zahl(Double(schirme.count)), "fenster": .liste(da), "vorher": .liste(vorher)]
    }
    private static func setze(_ f: AXUIElement, _ s: Anordnung.Eintrag, _ frei: CGRect) async throws -> Bool {
        if s.wie == "klein" { return Bedienung.setze(f, kAXMinimizedAttribute, kCFBooleanTrue) }
        if Bedienung.lies(f, kAXMinimizedAttribute) as? Bool == true { _ = Bedienung.setze(f, kAXMinimizedAttribute, kCFBooleanFalse) }
        if Bedienung.lies(f, "AXFullScreen") as? Bool == true {
            if s.wie == "vollbild" { return true }
            _ = Bedienung.setze(f, "AXFullScreen", kCFBooleanFalse)
            // Der Übergang aus dem Vollbild dauert; vorher nimmt das Fenster keinen Platz an.
            try await Task.sleep(for: .milliseconds(1100))
        }
        let vor = Bedienung.rahmen(f)
        let ziel = s.wie == "normal" ? Anordnung.rahmen(s.anteil, frei) : frei
        Bedienung.setzeRahmen(f, ziel)
        try await Task.sleep(for: .milliseconds(120))
        guard let nun = Bedienung.rahmen(f), nun != vor || nun == ziel else { throw LeoFehler.fehler("Es lässt sein Fenster nicht bewegen.") }
        if s.wie == "vollbild" { return Bedienung.setze(f, "AXFullScreen", kCFBooleanTrue) }
        return abs(nun.minX - ziel.minX) < 24 && abs(nun.minY - ziel.minY) < 24 && abs(nun.width - ziel.width) < 40 && abs(nun.height - ziel.height) < 40
    }
}
