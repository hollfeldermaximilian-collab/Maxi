import AppKit
import IonGeraet
import IonKern

/// Spotify und Musik. Gesteuert wird, was gerade spielt, sonst was zuletzt lief.
@MainActor
final class Musikdienst {
    private enum Spieler: String, CaseIterable {
        case spotify = "com.spotify.client", musik = "com.apple.Music"
        var name: String { self == .spotify ? "Spotify" : "Musik" }
        @MainActor var laeuft: Bool { Skript.laeuft(rawValue) }
        @MainActor var da: Bool { Skript.da(rawValue) }
    }
    private let huelle: Huelle
    private var schlaf: Task<Void, Never>?
    private static let nichts: Wert = ["titel": "", "von": "", "laeuft": false]
    private var letztes = Musikdienst.nichts
    private var beobachter: [NSObjectProtocol] = []

    init(_ h: Huelle) {
        huelle = h
        h.biete("musik.stand") { [self] _ in await stand() }
        h.biete("musik.tu") { [self] a in
            try await tu(try a.pflicht("aktion", "was ich tun soll"), a.feld("suche"), a["wert"].alsZahl)
            return [:]
        }
        // Beide sagen von selbst Bescheid, wenn ein neuer Titel beginnt.
        for (n, s) in [("com.spotify.client.PlaybackStateChanged", Spieler.spotify), ("com.apple.Music.playerInfo", .musik)] {
            beobachter.append(DistributedNotificationCenter.default().addObserver(forName: Notification.Name(n), object: nil, queue: .main) { [weak self] m in
                let d = m.userInfo ?? [:], titel = d["Name"] as? String ?? "", von = d["Artist"] as? String ?? "", an = (d["Player State"] as? String)?.lowercased() == "playing"
                MainActor.assumeIsolated {
                    if an { Merker.setze("musik", s.rawValue) }
                    let w: Wert = ["titel": .text(titel), "von": .text(von), "laeuft": .ja(an)]
                    self?.letztes = w
                    self?.huelle.melde("musik.neu", w)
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
        // Von selbst fragt Ion nicht um Erlaubnis. Bis zum ersten Musikbefehl genügt, was der Spieler von sich aus meldet.
        guard Skript.darf(s.rawValue) else { return letztes }
        let f = ((try? await Skript.lauf(Self.lage(s), fuer: s.name, frist: 8)) ?? "").split(separator: "\u{1F}", omittingEmptySubsequences: false).map(String.init)
        guard f.count >= 4 else { return letztes }
        return .aus(["titel": .text(f[2]), "von": .text(f[3]), "laeuft": .ja(f[0] == "playing"), "lautstaerke": Double(f[1]).map { .zahl($0) }, "wo": .text(s.name)])
    }
    static let skripte = Spieler.allCases.map { ("Lage " + $0.name, $0.rawValue, lage($0)) } + [("Mediathek", Spieler.musik.rawValue, mediathek)]
    private static func lage(_ s: Spieler) -> String {
        """
        tell application id "\(s.rawValue)"
            set z to player state as text
            set l to sound volume as text
            set f to character id 31
            if z is "stopped" then return z & f & l & f & f
            try
                return z & f & l & f & (name of current track) & f & (artist of current track)
            end try
            return z & f & l & f & f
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
        guard let s = await wer() else { throw IonFehler.nichtDa("Auf diesem Mac ist weder Spotify noch Musik da.") }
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
            guard let w = wert else { throw IonFehler.fehler("Wie laut, fehlt noch.") }
            befehl = "set sound volume to (item 1 of argv) as integer"
            argumente = [String(Int(min(100, max(0, w))))]
        case "spulen":
            // Null heißt von vorn, sonst Sekunden vor oder zurück.
            befehl = wert == nil || wert == 0 ? "set player position to 0" : "set player position to (player position + ((item 1 of argv) as integer))"
            argumente = [String(Int(wert ?? 0))]
        case "speichern" where !spotify: befehl = "set favorited of current track to true"
        default: throw IonFehler.nichtDa("Das lässt \(s.name) von außen nicht zu.")
        }
        _ = try await Skript.lauf("on run argv\n  tell application id \"\(s.rawValue)\"\n    \(befehl)\n  end tell\nend run", argumente, fuer: s.name)
        Merker.setze("musik", s.rawValue)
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
            throw IonFehler.nichtDa("„\(was)“ ist nicht in Ihrer Mediathek.")
        }
        guard let u = await Musiksuche.spotify(was) else {
            if let u = URL(string: "spotify:search:" + Adressen.kodiert(was)) { NSWorkspace.shared.open(u) }
            throw IonFehler.fehler("Spotify zeigt die Suche nach „\(was)“. Von selbst starten kann ich nur Titel, deren Kennung ich finde.")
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
