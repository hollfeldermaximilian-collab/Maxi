import AppKit
import LeoGeraet
import LeoKern

/// Spotify und Musik. Gesteuert wird, was gerade spielt, sonst was zuletzt lief.
@MainActor
final class Musikdienst {
    private enum Spieler: String, CaseIterable {
        case spotify = "com.spotify.client", musik = "com.apple.Music"
        var name: String { self == .spotify ? "Spotify" : "Musik" }
        @MainActor var laeuft: Bool { Skript.laeuft(rawValue) }
        @MainActor var da: Bool { Skript.da(rawValue) }
    }
    private var schlaf: Task<Void, Never>?
    private static let nichts: Wert = ["titel": "", "von": "", "laeuft": false]
    private var letztes = Musikdienst.nichts
    private var beobachter: [NSObjectProtocol] = []
    /// Was gerade läuft, so genau, wie der Spieler es sagt. `ort` und `dauer` in Sekunden, `um` ist der Augenblick dazu.
    private struct Stueck: Equatable {
        var spieler: Spieler, titel: String, von: String, album = "", laeuft: Bool, dauer: Double?, ort: Double?, um = Date(), bild: String?
        var jetzt: Double? { ort.map { o in min(dauer ?? .infinity, o + (laeuft ? max(0, -um.timeIntervalSinceNow) : 0)) } }
    }
    private var stueck: Stueck?
    /// Bekommt Titel und Bild für den lebendigen Hintergrund, solange sie dort jemand sieht.
    var beiWand: (Wert) -> Void = { _ in }
    private var wand: Task<Void, Never>?

    init(_ h: Huelle) {
        h.biete("musik.stand") { [self] _ in await stand() }
        h.biete("musik.tu") { [self] a in
            try await tu(try a.pflicht("aktion", "was ich tun soll"), a.feld("suche"), a["wert"].alsZahl)
            return [:]
        }
        // Beide sagen von selbst Bescheid, wenn ein neuer Titel beginnt.
        for (n, s) in [("com.spotify.client.PlaybackStateChanged", Spieler.spotify), ("com.apple.Music.playerInfo", .musik)] {
            beobachter.append(DistributedNotificationCenter.default().addObserver(forName: Notification.Name(n), object: nil, queue: .main) { [weak self] m in
                let d = m.userInfo ?? [:], titel = d["Name"] as? String ?? "", von = d["Artist"] as? String ?? "", album = d["Album"] as? String ?? "", an = (d["Player State"] as? String)?.lowercased() == "playing"
                let dauer = ((d["Duration"] ?? d["Total Time"]) as? NSNumber)?.doubleValue, ort = (d["Playback Position"] as? NSNumber)?.doubleValue
                MainActor.assumeIsolated {
                    if an { Merker.setze("musik", s.rawValue) }
                    guard let self else { return }
                    self.letztes = ["titel": .text(titel), "von": .text(von), "laeuft": .ja(an)]
                    // Hält der eine an, während der andere spielt, gilt weiter der andere.
                    if let st = self.stueck, st.spieler != s, st.laeuft, !an { return }
                    let bild = self.stueck.flatMap { $0.titel == titel && $0.spieler == s ? $0.bild : nil }
                    self.stueck = titel.isEmpty ? nil : Stueck(spieler: s, titel: titel, von: von, album: album, laeuft: an, dauer: dauer.map { $0 / 1000 }, ort: ort, bild: bild)
                    guard self.wand != nil else { return }
                    self.zeige()
                    // Stelle und Bild nennt nur das Programm selbst.
                    if ort == nil || bild == nil { Task { await self.frage() } }
                }
            })
        }
    }

    /// Das Programm, das gemeint ist. Wer spielt, geht vor.
    private func wer() async -> Spieler? {
        let offen = Spieler.allCases.filter(\.laeuft)
        for s in offen where Skript.darf(s.rawValue) { if (try? await Skript.lauf("tell application id \"\(s.rawValue)\" to set z to player state as text\nreturn z", fuer: s.name, frist: 5)) == "playing" { return s } }
        let zuletzt = Merker.text("musik").flatMap(Spieler.init(rawValue:))
        if let z = zuletzt, z.da { return z }
        return offen.first ?? Spieler.allCases.first(where: \.da)
    }

    private func stand() async -> Wert {
        guard let s = await wer(), s.laeuft else { return Self.nichts }
        // Von selbst fragt Leo nicht um Erlaubnis. Bis zum ersten Musikbefehl genügt, was der Spieler von sich aus meldet.
        guard Skript.darf(s.rawValue), let (st, laut) = await lies(s) else { return letztes }
        let dauer: Wert? = st.dauer.map { .zahl($0.rounded()) }, ort: Wert? = st.dauer == nil ? nil : st.jetzt.map { .zahl($0.rounded()) }
        return .aus(["titel": .text(st.titel), "von": .text(st.von), "laeuft": .ja(st.laeuft), "lautstaerke": laut.map { .zahl($0) }, "wo": .text(s.name), "dauer": dauer, "stelle": ort])
    }
    private func lies(_ s: Spieler) async -> (Stueck, laut: Double?)? {
        let f = ((try? await Skript.lauf(Self.lage(s), fuer: s.name, frist: 8)) ?? "").split(separator: "\u{1F}", omittingEmptySubsequences: false).map(String.init)
        guard f.count >= 8 else { return nil }
        // AppleScript schreibt Kommazahlen so, wie der Mac eingestellt ist.
        func zahl(_ t: String) -> Double? { Double(t.replacingOccurrences(of: ",", with: ".")) }
        let bild = f[7].hasPrefix("https://") && !f[7].contains(where: { "\"\\() ".contains($0) }) ? f[7] : nil
        return (Stueck(spieler: s, titel: f[2], von: f[3], album: f[4], laeuft: f[0] == "playing", dauer: zahl(f[5]).map { s == .spotify ? $0 / 1000 : $0 }.flatMap { $0 > 0 ? $0 : nil }, ort: zahl(f[6]), bild: bild), zahl(f[1]))
    }

    // MARK: Auf dem Hintergrund

    /// Schaut mit, solange die Musik auf dem Hintergrund zu sehen ist. Den Klang selbst kann Leo auf dem Mac nicht mithören, darum gibt es dort keine Welle.
    func stelle(_ an: Bool) {
        guard an != (wand != nil) else { return }
        wand?.cancel()
        wand = nil
        guard an else { return }
        wand = Task { [weak self] in
            self?.zeige()
            while !Task.isCancelled {
                await self?.frage()
                // Wer im Lied springt, sagt das niemandem. Ein Blick ab und zu hält die Stelle richtig.
                try? await Task.sleep(for: .seconds(12))
            }
        }
    }
    /// Fragt das Programm selbst, aber nur, wenn Leo das schon darf. Von selbst bittet er nicht darum.
    private func frage() async {
        let offen = Spieler.allCases.filter(\.laeuft)
        if let st = stueck, !offen.contains(st.spieler) { stueck = nil }
        let zuerst = stueck?.spieler
        for s in offen.filter({ $0 == zuerst }) + offen.filter({ $0 != zuerst }) where Skript.darf(s.rawValue) {
            guard let (st, _) = await lies(s), !st.titel.isEmpty else { continue }
            if st.laeuft || stueck == nil || stueck?.spieler == s { stueck = st }
            if st.laeuft { break }
        }
        if wand != nil { zeige() }
    }
    private func zeige() {
        guard let s = stueck else {
            // Läuft ein Spieler, von dem noch nichts zu hören war, heißt das nicht, dass Ruhe ist.
            let offen = Spieler.allCases.first(where: { $0.laeuft && !Skript.darf($0.rawValue) })
            return beiWand(.aus(["art": "musik", "titel": "", "offen": offen.map { .text($0.name) }]))
        }
        var kann: [Wert] = ["pause", "naechstes", "vorheriges"]
        if s.dauer != nil, s.ort != nil { kann.append("stelle") }
        beiWand(.aus(["art": "musik", "titel": .text(s.titel), "von": .text(s.von), "album": .text(s.album), "laeuft": .ja(s.laeuft), "wo": .text(s.spieler.name), "kann": .liste(kann), "dauer": s.dauer.map { .zahl($0.rounded()) }, "tempo": 1,
            "stelle": s.ort.map { .zahl($0) }, "um": .zahl((s.um.timeIntervalSince1970 * 1000).rounded())]))
        beiWand(["art": "cover", "zu": .text(s.titel), "bild": .text(s.bild ?? "")])
    }
    static let skripte = Spieler.allCases.map { ("Lage " + $0.name, $0.rawValue, lage($0)) } + [("Mediathek", Spieler.musik.rawValue, mediathek)]
    /// Zustand, Lautstärke, Titel, Künstler, Album, Dauer (bei Spotify in Tausendsteln), Stelle und Adresse des Bilds.
    private static func lage(_ s: Spieler) -> String {
        """
        tell application id "\(s.rawValue)"
            set z to player state as text
            set l to sound volume as text
            set f to character id 31
            set b to ""
            if z is not "stopped" then
                \(s == .spotify ? "try\n            set b to artwork url of current track\n        end try" : "")
                try
                    return z & f & l & f & (name of current track) & f & (artist of current track) & f & (album of current track) & f & ((duration of current track) as text) & f & (player position as text) & f & b
                end try
            end if
            return z & f & l & f & f & f & f & f & f
        end tell
        """
    }

    private func tu(_ aktion: String, _ suche: String?, _ wert: Double?) async throws {
        if aktion == "schlaftimer_aus" { schlaf?.cancel(); schlaf = nil; return }
        if aktion == "schlaftimer" {
            let m = min(600, max(1, wert ?? 30))
            schlaf?.cancel()
            schlaf = Task { [weak self] in
                try? await Task.sleep(for: .seconds(m * 60))
                if !Task.isCancelled { try? await self?.tu("pause", nil, nil) }
            }
            return
        }
        guard let s = await wer() else { throw LeoFehler.nichtDa("Auf diesem Mac ist weder Spotify noch Musik da.") }
        if aktion == "pause", !s.laeuft { return }
        let spotify = s == .spotify
        if aktion == "spielen", let suche { return try await spiele(suche, s) }
        let befehl: String
        var argumente: [String] = []
        switch aktion {
        case "spielen", "weiter": befehl = "play"
        case "pause": befehl = "pause"
        case "naechstes": befehl = "next track"
        case "vorheriges": befehl = "previous track"
        case "zufall_an": befehl = spotify ? "set shuffling to true" : "set shuffle enabled to true"
        case "zufall_aus": befehl = spotify ? "set shuffling to false" : "set shuffle enabled to false"
        case "lautstaerke":
            guard let w = wert else { throw LeoFehler.fehler("Wie laut, fehlt noch.") }
            befehl = "set sound volume to (item 1 of argv) as integer"
            argumente = [String(Int(min(100, max(0, w))))]
        case "spulen":
            // Null heißt von vorn, sonst Sekunden vor oder zurück.
            befehl = wert == nil || wert == 0 ? "set player position to 0" : "set player position to (player position + ((item 1 of argv) as integer))"
            argumente = [String(Int(wert ?? 0))]
        case "stelle":
            guard let w = wert, w >= 0 else { throw LeoFehler.fehler("Die Stelle im Lied fehlt noch.") }
            befehl = "set player position to ((item 1 of argv) as integer)"
            argumente = [String(Int(min(86_400, w)))]
        case "speichern" where !spotify: befehl = "set favorited of current track to true"
        default: throw LeoFehler.nichtDa("Das lässt \(s.name) von außen nicht zu.")
        }
        _ = try await Skript.lauf("on run argv\n  tell application id \"\(s.rawValue)\"\n    \(befehl)\n  end tell\nend run", argumente, fuer: s.name)
        Merker.setze("musik", s.rawValue)
        if wand != nil { Task { try? await Task.sleep(for: .milliseconds(350)); await frage() } }
    }

    private static let mediathek = """
    on run argv
        set w to item 1 of argv
        tell application id "com.apple.Music"
            try
                play (first playlist whose name is w)
                return "ja"
            end try
            set l to (search library playlist 1 for w)
            if l is {} then return "nein"
            play item 1 of l
            return "ja"
        end tell
    end run
    """
    private func spiele(_ was: String, _ s: Spieler) async throws {
        if s == .musik {
            // Erst Playlists, dann Titel, dann Künstler und Alben aus der eigenen Mediathek.
            let r = try await Skript.lauf(Self.mediathek, [was], fuer: "Musik", frist: 20)
            if r == "ja" { return }
            throw LeoFehler.nichtDa("„\(was)“ ist nicht in deiner Mediathek.")
        }
        guard let u = await Musiksuche.spotify(was) else {
            if let u = URL(string: "spotify:search:" + Adressen.kodiert(was)) { NSWorkspace.shared.open(u) }
            throw LeoFehler.fehler("Spotify zeigt die Suche nach „\(was)“. Von selbst starten kann ich nur Titel, deren Kennung ich finde.")
        }
        _ = try await Skript.lauf("on run argv\n  tell application id \"com.spotify.client\" to play track (item 1 of argv)\nend run", [u], fuer: "Spotify")
        Merker.setze("musik", s.rawValue)
    }
}

/// Findet zu einem gesprochenen Titel seine Kennung bei Spotify: über Apples offene Titelsuche und das Verzeichnis von Songlink, beide ohne Anmeldung.
/// Hinaus geht nur, wonach gesucht wird.
enum Musiksuche {
    static func spotify(_ was: String) async -> String? {
        guard let l = await hole("https://itunes.apple.com/search?media=music&entity=song&limit=1&country=DE&term=" + Adressen.kodiert(was)), let u = l["results"][0]["trackViewUrl"].alsText,
              let r = await hole("https://api.song.link/v1-alpha.1/links?userCountry=DE&songIfSingle=true&url=" + Adressen.kodiert(u)) else { return nil }
        guard let k = r["linksByPlatform"]["spotify"]["nativeAppUriDesktop"].alsText, k.range(of: #"^spotify:track:[A-Za-z0-9]{22}$"#, options: .regularExpression) != nil else { return nil }
        return k
    }
    private static func hole(_ t: String) async -> Wert? {
        guard let u = URL(string: t) else { return nil }
        var f = URLRequest(url: u)
        f.timeoutInterval = 6
        guard let (d, a) = try? await URLSession.shared.data(for: f), (a as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return try? Wert(json: d)
    }
}
