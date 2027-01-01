import AppKit
import LeoGeraet
import LeoKern
@preconcurrency import ScreenCaptureKit
import Security

/// Ob L.E.O. den Bildschirm sehen und Programme bedienen darf, wirklich ausprobiert.
///
/// Auf die Auskunft des Systems ist im laufenden Vorgang kein Verlass: Wird die Bildschirmaufnahme eingeschaltet, sagt sie bis zum Neustart „nein“.
/// Und nach einer neuen Fassung der App steht der Schalter noch auf „ein“, gilt aber nicht mehr. Beides sieht für den Nutzer aus, als könne L.E.O. nichts.
@MainActor
enum Recht {
    /// Mit diesem Argument gestartet, antwortet die App nur, was ein frischer Vorgang erfährt, und endet. Gefragt wird dabei nichts.
    nonisolated static let frage = "--recht-bildschirm"
    nonisolated static func frischeAntwort() -> String { CGPreflightScreenCaptureAccess() ? "1" : "0" }

    /// Ging es in diesem Vorgang schon, obwohl die Auskunft „nein“ sagt?
    private static var ging = false
    private static var verweigert = false
    private static var zuletzt: (um: Date, stand: Erlaubnis)?
    /// Ohne nachzusehen: für Stellen, die nicht warten können.
    static var siehtSchon: Bool { (CGPreflightScreenCaptureAccess() || ging) && !verweigert }

    static func brauchtBild() async throws {
        guard !siehtSchon else { return }
        let s = await bildschirm()
        guard s == .erlaubt else { throw LeoFehler.nichtErlaubt(satz(s)) }
    }

    static func bildschirm() async -> Erlaubnis {
        let gefragt = Merker.ja("gefragt.bildschirm"), bau = fassung
        var geht = siehtSchon, frisch: Bool?
        if !geht, gefragt {
            if let z = zuletzt, -z.um.timeIntervalSinceNow < 0.8 { return z.stand }
            frisch = await fragFrisch()
            // Erst wenn es eingeschaltet ist, wird probiert. Sonst käme die Abfrage des Systems ungebeten.
            if frisch == true, (try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true))?.displays.isEmpty == false { (geht, ging, verweigert) = (true, true, false) }
        }
        let s = Erlaubnis.stand(geht: geht, frisch: frisch, gefragt: gefragt, frueher: Merker.text("recht.bildschirm"), jetzt: bau)
        if s == .erlaubt, Merker.text("recht.bildschirm") != bau { Merker.setze("recht.bildschirm", bau); Merker.setze("gefragt.bildschirm", true) }
        zuletzt = (Date(), s)
        return s
    }
    static var bedienung: Erlaubnis {
        let geht = Bedienung.erlaubt, bau = fassung
        if geht, Merker.text("recht.bedienung") != bau { Merker.setze("recht.bedienung", bau); Merker.setze("gefragt.bedienung", true) }
        return .stand(geht: geht, frisch: nil, gefragt: Merker.ja("gefragt.bedienung"), frueher: Merker.text("recht.bedienung"), jetzt: bau)
    }

    /// Hat das System den Zugriff inzwischen zurückgenommen, merkt es erst der Versuch.
    static func geprueft<T>(_ f: @MainActor () async throws -> T) async throws -> T {
        do { let w = try await f(); verweigert = false; return w } catch let e as NSError where e.domain == SCStreamErrorDomain && e.code == SCStreamError.Code.userDeclined.rawValue {
            (ging, verweigert, zuletzt) = (false, true, nil)
            throw LeoFehler.nichtErlaubt(satz(.abgelehnt))
        }
    }

    private static func fragFrisch() async -> Bool? {
        guard let p = Bundle.main.executablePath, let t = try? await Programm.lauf(p, [frage], frist: 4) else { return nil }
        return t.trimmingCharacters(in: .whitespacesAndNewlines) == "1"
    }
    /// Kennung genau dieser Fassung. Daran hängt das System die Erlaubnis, solange die App kein festes Zertifikat hat.
    static let fassung: String = {
        var c: SecCode?, s: SecStaticCode?, w: CFDictionary?
        guard SecCodeCopySelf([], &c) == errSecSuccess, let c, SecCodeCopyStaticCode(c, [], &s) == errSecSuccess, let s, SecCodeCopySigningInformation(s, [], &w) == errSecSuccess,
              let d = (w as? [String: Any])?[kSecCodeInfoUnique as String] as? Data else { return "" }
        return d.map { String(format: "%02x", $0) }.joined()
    }()

    static func satz(_ s: Erlaubnis) -> String {
        switch s {
        case .neustart: "Die Erlaubnis ist da, gilt aber erst nach einem Neustart von L.E.O."
        case .veraltet: "Die Erlaubnis für die Bildschirmaufnahme gehört noch zur vorigen Fassung. Der Schalter für L.E.O. muss einmal aus- und wieder eingeschaltet werden."
        default: "Den Bildschirm darf ich noch nicht sehen. Der Schalter steht in den Systemeinstellungen unter Datenschutz & Sicherheit, Bildschirmaufnahme."
        }
    }
    static let bedienungSatz = "Andere Programme darf ich noch nicht bedienen. Der Schalter steht in den Systemeinstellungen unter Datenschutz & Sicherheit, Bedienungshilfen."

    // MARK: Aufrufe

    static func biete(_ h: Huelle) {
        h.biete("recht.stand") { _ in ["bildschirm": .text(await bildschirm().rawValue), "bedienung": .text(bedienung.rawValue)] }
        // Entfernt nur den eigenen, wirkungslosen Eintrag. Einschalten kann ihn allein der Nutzer.
        h.biete("recht.neu") { a in
            let art = try a.pflicht("art", "welche Erlaubnis"), k = Bundle.main.bundleIdentifier ?? ""
            guard let dienst = ["bildschirm": "ScreenCapture", "bedienung": "Accessibility"][art], !k.isEmpty else { throw LeoFehler.nichtDa("Das gibt es auf diesem Gerät nicht.") }
            guard await (art == "bildschirm" ? bildschirm() : bedienung) == .veraltet else { return ["neu": false] }
            _ = try await Programm.lauf("/usr/bin/tccutil", ["reset", dienst, k], frist: 10)
            Merker.setze("recht.\(art)", "")
            Merker.setze("gefragt.\(art)", false)
            zuletzt = nil
            return ["neu": true]
        }
        h.biete("app.neustart") { _ in
            let p = Process()
            p.executableURL = URL(filePath: "/bin/sh")
            // Erst wenn der alte Vorgang weg ist, sonst beendete sich der neue gleich wieder.
            p.arguments = ["-c", "i=0; while kill -0 \"$1\" 2>/dev/null && [ $i -lt 100 ]; do sleep 0.1; i=$((i+1)); done; exec /usr/bin/open \"$2\"", "leo", "\(getpid())", Bundle.main.bundlePath]
            try p.run()
            Task { @MainActor in try? await Task.sleep(for: .milliseconds(300)); NSApp.terminate(nil) }
            return [:]
        }
    }
}
