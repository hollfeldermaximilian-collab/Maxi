import CallKit
import IonGeraet
import IonKern
import MessageUI
import UIKit

/// Anrufe und Nachrichten vom iPhone aus, nur auf Befehl. Mit dem Kurzbefehl „Ion“ ohne weiteres Zutun, sonst fehlt der letzte Fingertipp.
@MainActor
final class Rufdienst: NSObject {
    private let kurz: Kurzbefehldienst
    private let anrufe = CXCallObserver()
    private let huelle: Huelle
    private var fertig: CheckedContinuation<MessageComposeResult, Never>?
    /// Der letzte ausgehende Anruf und seit wann er verbunden ist. Wer angerufen wurde, verrät das System nicht.
    private struct Gespraech { let wer: UUID; var seit: Date? }
    private var gespraech: Gespraech?

    init(_ h: Huelle, _ k: Kurzbefehldienst) {
        kurz = k
        huelle = h
        super.init()
        anrufe.setDelegate(self, queue: .main)
        h.biete("telefon.stand") { [self] _ in ["laeuft": .ja(gespraech != nil), "abgenommen": .ja(gespraech?.seit != nil)] }
        h.biete("telefon.anrufen") { [self] a in try await rufe(a) }
        h.biete("nachricht.senden") { [self] a in try await sende(a) }
    }

    private func rufe(_ a: Wert) async throws -> Wert {
        let roh = try a.pflicht("nummer", "die Nummer"), weg = a.feld("weg") ?? "telefon"
        if weg == "whatsapp" {
            // Einen Anruf kann WhatsApp von außen nicht beginnen, nur das Gespräch öffnen.
            try await oeffne(try Adressen.whatsapp(try Adressen.nummer(roh), ""), sonst: "WhatsApp ist auf diesem iPhone nicht installiert.")
            return ["stand": "tippen"]
        }
        let u: URL, ziel: String
        if weg == "facetime" {
            ziel = roh.contains("@") ? roh : try Adressen.nummer(roh).waehlbar
            u = try Adressen.facetime(ziel, bild: a["bild"].alsJa ?? true)
        } else {
            let n = try Adressen.nummer(roh)
            ziel = n.waehlbar
            u = Adressen.telefon(n)
            // Einen Notruf bestätigt immer der Mensch.
            if n.art == .notruf { try await oeffne(u, sonst: "Dieses Gerät kann nicht telefonieren."); return ["stand": "tippen"] }
        }
        if kurz.bereit {
            do {
                _ = try await kurz.auftrag(weg == "facetime" ? "facetime" : "anrufen", nummer: ziel)
                return ["stand": .text(await laeuftAnruf() ? "laeuft" : "tippen")]
            } catch let f as IonFehler where f.code == "nicht_da" {}
        }
        try await oeffne(u, sonst: "Dieses Gerät kann nicht telefonieren.")
        return ["stand": .text(await laeuftAnruf() ? "laeuft" : "tippen")]
    }
    /// Ob wirklich ein Anruf hinausgeht, sagt das System, nicht der Kurzbefehl.
    private func laeuftAnruf() async -> Bool {
        for _ in 0..<16 {
            if anrufe.calls.contains(where: { $0.isOutgoing && !$0.hasEnded }) { return true }
            try? await Task.sleep(for: .milliseconds(500))
        }
        return false
    }

    private func sende(_ a: Wert) async throws -> Wert {
        let n = try Adressen.nummer(try a.pflicht("nummer", "die Nummer")), text = try a.pflicht("text", "der Text")
        guard n.art == .normal else { throw IonFehler.nichtErlaubt("An diese Nummer schreibe ich nicht.") }
        if a.feld("weg") == "whatsapp" {
            try await oeffne(try Adressen.whatsapp(n, text), sonst: "WhatsApp ist auf diesem iPhone nicht installiert.")
            return ["stand": "tippen"]
        }
        if kurz.bereit {
            do {
                // Der Kurzbefehl kam ohne Fehler zurück. Ob die Nachricht ankam, erfährt keine App.
                if try await kurz.auftrag("nachricht", nummer: n.waehlbar, text: text) == "gesendet" { return ["stand": "uebergeben"] }
                throw IonFehler.fehler("Der Kurzbefehl hat die Nachricht nicht abgeschickt.")
            } catch let f as IonFehler where f.code == "nicht_da" {}
        }
        guard MFMessageComposeViewController.canSendText() else { throw IonFehler.nichtDa("Dieses Gerät kann keine Nachrichten senden.") }
        try await Vorn.hole("Antippen, dann liegt die Nachricht bereit.")
        guard fertig == nil, let oben = Oben.ansicht() else { throw IonFehler.nichtErlaubt("Dafür muss Ion geöffnet sein.") }
        let v = MFMessageComposeViewController()
        v.recipients = [n.waehlbar]
        v.body = text
        v.messageComposeDelegate = self
        switch await withCheckedContinuation({ f in fertig = f; oben.present(v, animated: true) }) {
        case .sent: return ["stand": "gesendet"]
        case .cancelled: return ["stand": "abgebrochen"]
        default: throw IonFehler.fehler("Die Nachricht ließ sich nicht senden.")
        }
    }

    private func oeffne(_ u: URL, sonst: String) async throws {
        try await Vorn.hole("Antippen, dann geht es weiter.")
        guard await UIApplication.shared.open(u) else { throw IonFehler.nichtDa(sonst) }
    }
}

extension Rufdienst: CXCallObserverDelegate {
    nonisolated func callObserver(_ o: CXCallObserver, callChanged c: CXCall) {
        let wer = c.uuid, hinaus = c.isOutgoing, verbunden = c.hasConnected, vorbei = c.hasEnded
        MainActor.assumeIsolated {
            // Angenommene Anrufe gehen Ion nichts an.
            guard hinaus else { return }
            if gespraech?.wer != wer { if vorbei { return }; gespraech = Gespraech(wer: wer) }
            if verbunden, gespraech?.seit == nil { gespraech?.seit = Date() }
            guard vorbei else { return }
            let seit = gespraech?.seit
            gespraech = nil
            huelle.melde("telefon.ende", ["abgenommen": .ja(seit != nil), "dauer": .zahl(seit.map { Date().timeIntervalSince($0).rounded() } ?? 0)])
        }
    }
}

extension Rufdienst: MFMessageComposeViewControllerDelegate {
    nonisolated func messageComposeViewController(_ c: MFMessageComposeViewController, didFinishWith r: MessageComposeResult) {
        MainActor.assumeIsolated {
            c.dismiss(animated: true)
            fertig?.resume(returning: r)
            fertig = nil
        }
    }
}

/// Mail auf dem iPhone: Ion schreibt vor, abgeschickt wird mit einem Fingertipp. Lesen lässt iOS keine App.
@MainActor
final class Postdienst: NSObject, MFMailComposeViewControllerDelegate {
    private var fertig: CheckedContinuation<MFMailComposeResult, Never>?

    init(_ h: Huelle) {
        super.init()
        for n in ["mail.senden", "mail.entwurf"] { h.biete(n) { [self] a in try await schreibe(a) } }
    }
    private func schreibe(_ a: Wert) async throws -> Wert {
        let (an, betreff, text) = (a.feld("an") ?? "", a.feld("betreff") ?? "", a.feld("text") ?? "")
        try await Vorn.hole("Antippen, dann liegt die Mail bereit.")
        guard MFMailComposeViewController.canSendMail() else {
            // Kein Konto in Mail: das Mailprogramm nehmen, das der Nutzer sonst benutzt.
            var c = URLComponents()
            c.scheme = "mailto"
            c.path = an
            guard let u = URL(string: (c.string ?? "mailto:") + "?subject=\(Adressen.kodiert(betreff))&body=\(Adressen.kodiert(text.replacingOccurrences(of: "\n", with: "\r\n")))"), await UIApplication.shared.open(u) else { throw IonFehler.nichtDa("Auf diesem iPhone ist kein Mailkonto eingerichtet.") }
            return ["stand": "tippen"]
        }
        guard fertig == nil, let oben = Oben.ansicht() else { throw IonFehler.nichtErlaubt("Dafür muss Ion geöffnet sein.") }
        let v = MFMailComposeViewController()
        if !an.isEmpty { v.setToRecipients([an]) }
        v.setSubject(betreff)
        v.setMessageBody(text, isHTML: false)
        v.mailComposeDelegate = self
        switch await withCheckedContinuation({ f in fertig = f; oben.present(v, animated: true) }) {
        // „Gesendet“ heißt hier: Mail hat sie übernommen, notfalls wartet sie dort auf Netz.
        case .sent: return ["stand": "gesendet"]
        case .saved: return ["stand": "tippen"]
        case .cancelled: return ["stand": "abgebrochen"]
        default: throw IonFehler.fehler("Die Mail ließ sich nicht senden.")
        }
    }
    nonisolated func mailComposeController(_ c: MFMailComposeViewController, didFinishWith r: MFMailComposeResult, error: (any Error)?) {
        MainActor.assumeIsolated {
            c.dismiss(animated: true)
            fertig?.resume(returning: r)
            fertig = nil
        }
    }
}

/// Öffnet auf Befehl Programme und Adressen. iOS lässt nur Programme öffnen, deren Adresse bekannt ist.
@MainActor
final class Oeffner {
    private static let programme: [(namen: [String], adresse: String)] = [
        (["WhatsApp"], "whatsapp://"), (["Spotify"], "spotify:"), (["Musik", "Apple Music", "Music"], "music://"), (["Karten", "Maps", "Apple Karten"], "maps://"),
        (["Kurzbefehle", "Shortcuts"], "shortcuts://"), (["Kalender", "Calendar"], "calshow:"), (["Notizen", "Notes"], "mobilenotes://"), (["Erinnerungen", "Reminders"], "x-apple-reminderkit://"),
        (["Einstellungen", "Settings"], "app-settings:"), (["Mail"], "message://"), (["Nachrichten", "Messages"], "sms:"), (["Safari"], "https://www.apple.com"), (["YouTube"], "https://www.youtube.com"), (["Instagram"], "https://www.instagram.com"), (["TikTok"], "https://www.tiktok.com")]

    init(_ h: Huelle) {
        h.biete("adresse.oeffnen") { a in
            guard await UIApplication.shared.open(try Adressen.oeffenbar(try a.pflicht("url", "die Adresse"))) else { throw IonFehler.nichtDa("Dafür ist kein Programm da.") }
            return ["ok": true]
        }
        h.biete("programm.oeffnen") { a in
            let name = try a.pflicht("name", "das Programm")
            guard let i = Namenssuche.beste(name, Self.programme.map(\.namen)), let u = URL(string: Self.programme[i].adresse), await UIApplication.shared.open(u) else { throw IonFehler.nichtDa("„\(name)“ kann ich auf dem iPhone nicht öffnen.") }
            return ["name": .text(Self.programme[i].namen[0])]
        }
    }
}
