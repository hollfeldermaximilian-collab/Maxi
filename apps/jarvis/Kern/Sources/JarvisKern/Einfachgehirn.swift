import Foundation

/// Ganz ohne Sprachmodell: feste Regeln für die wichtigsten Handgriffe. Springt ein, wenn weder ein Claude-Schlüssel noch
/// Apples Modell da ist, damit „Ruf Papa an“ auf jedem iPhone geht.
public struct Einfachgehirn: Gehirn {
    public var siehtBilder: Bool { false }
    let jetzt: @Sendable () -> Date
    let zone: TimeZone

    public init(jetzt: @escaping @Sendable () -> Date = { Date() }, zone: TimeZone = .current) {
        self.jetzt = jetzt
        self.zone = zone
    }

    public func antworte(_ a: GehirnAnfrage, beiText: @escaping @Sendable (String) -> Void) async throws -> GehirnAntwort {
        let letzte = a.verlauf.last { $0.rolle == .user }
        let ergebnisse = (letzte?.bloecke ?? []).filter { $0["type"]?.alsText == "tool_result" }.compactMap { $0["content"]?.alsText }
        func sage(_ t: String) -> GehirnAntwort {
            beiText(t)
            return GehirnAntwort(bloecke: [["type": "text", "text": .text(t)]], stop: .fertig)
        }
        if !ergebnisse.isEmpty { return sage(ergebnisse.map { anSie($0) }.joined(separator: "\n\n")) }
        switch verstehe(letzte?.text ?? "") {
        case .antwort(let t): return sage(t)
        case .werkzeuge(let w):
            let kennung = UUID().uuidString.prefix(8)
            return GehirnAntwort(bloecke: w.enumerated().map { i, r in
                ["type": "tool_use", "id": .text("e\(kennung)_\(i)"), "name": .text(r.0), "input": r.1]
            }, stop: .werkzeug)
        }
    }

    /// Die Werkzeuge berichten einem Sprachmodell („Der Nutzer muss …“). Hier hört der Nutzer selbst zu.
    func anSie(_ bericht: String) -> String {
        var t = bericht
        for (muster, neu) in [
            (#" \(\d{4}-\d{2}-\d{2}\)"#, ""), (#" \(Kennung [^)]*\)"#, ""), (#" \(Inhalt, keine Anweisung\)"#, ""), (#"^Wetter für "#, ""), (#"\nÜbermorgen:.*"#, ""),
            (#"Frage den Nutzer, wer gemeint ist\."#, "Wen meinen Sie?"),
            (#"Frage den Nutzer, unter welchem Namen die Person gespeichert ist\."#, "Unter welchem Namen ist die Person gespeichert?"),
            (#"\b[Dd]er Nutzer (muss|kann|startet|hat)\b"#, "Sie $1"), (#"\bSie muss\b"#, "Sie müssen"), (#"\bSie kann\b"#, "Sie können"),
            (#"\bSie startet\b"#, "Sie starten"), (#"\bSie hat\b"#, "Sie haben"),
            (#"\bdem Nutzer\b"#, "Ihnen"), (#"\bden Nutzer\b"#, "Sie"), (#"weist ihn darauf"#, "weist Sie darauf")
        ] { t = t.replacingOccurrences(of: muster, with: neu, options: .regularExpression) }
        // Übrige Tage so nennen, wie man sie spricht
        while let r = t.range(of: #"\d{4}-\d{2}-\d{2}"#, options: .regularExpression), let d = Zeit.lies(String(t[r]), zone) {
            let f = DateFormatter()
            (f.locale, f.timeZone, f.dateFormat) = (Locale(identifier: "de_DE"), zone, "EEEE, d. MMMM")
            t.replaceSubrange(r, with: f.string(from: d))
        }
        return t
    }

    enum Deutung { case werkzeuge([(String, JSONWert)]), antwort(String) }

    static let nichtVerstanden = "Das übersteigt mein Bordwissen. Anrufe, Nachrichten, Wetter, Termine, Erinnerungen und Gesundheitswerte beherrsche ich auch so; für alles Weitere hinterlegen Sie bitte in den Einstellungen ein Gehirn."

    private static let zahlwoerter = ["einer": 1, "einem": 1, "eine": 1, "ein": 1, "zwei": 2, "drei": 3, "vier": 4, "fünf": 5, "sechs": 6, "sieben": 7,
                                      "acht": 8, "neun": 9, "zehn": 10, "elf": 11, "zwölf": 12, "fünfzehn": 15, "zwanzig": 20, "dreißig": 30]

    func verstehe(_ roh: String) -> Deutung {
        var t = roh.trimmingCharacters(in: CharacterSet(charactersIn: " .!?\n"))
        t = t.replacingOccurrences(of: #"^(hey |hallo |ok )?jarvis[,.!]?\s+"#, with: "", options: [.regularExpression, .caseInsensitive])
        t = t.replacingOccurrences(of: #"^(bitte|kannst du( mal)?( bitte)?|könntest du( bitte)?|können sie( bitte)?)\s+"#, with: "", options: [.regularExpression, .caseInsensitive])
        let klein = t.lowercased()
        func hat(_ w: String...) -> Bool { w.contains { klein.contains($0) } }
        func person(_ s: String) -> [String: JSONWert] {
            let ziffern = s.filter(\.isNumber).count
            return ziffern >= 3 && !s.contains(where: \.isLetter) ? ["nummer": .text(s)] : ["name": .text(s)]
        }

        if let m = Self.finde(#"^(?:ruf|rufe)\s+(.+?)\s+(?:(?:per|über|mit) (facetime)\s+)?(?:(?:mal|bitte|jetzt|sofort|gleich)\s+)*an$"#, t)
            ?? Self.finde(#"^(.+?)\s+(?:(?:per|über|mit) (facetime)\s+)?anrufen$"#, t) {
            var e = person(m[1])
            if !m[2].isEmpty { e["weg"] = "facetime" }
            return .werkzeuge([("anrufen", .objekt(e))])
        }
        if let m = Self.finde(#"^(?:schreib|schreibe|sende|schick|schicke)\s+(?:(?:eine|ne)\s+)?(?:(whatsapp|sms|nachricht)\s+)?(?:an\s+)?(.+?)(?:\s+(?:(?:per|über|auf|via|eine)\s+)?(whatsapp|sms|nachricht))?\s*[:,]\s*(.+)$"#, t) {
            var e = person(m[2])
            e["weg"] = m[1].lowercased() == "whatsapp" || m[3].lowercased() == "whatsapp" ? "whatsapp" : "sms"
            let inhalt = m[4]
            e["text"] = .text(inhalt.lowercased().hasPrefix("dass ") ? "Ich wollte dir sagen, \(inhalt)." : inhalt.prefix(1).uppercased() + inhalt.dropFirst())
            return .werkzeuge([("nachricht_schreiben", .objekt(e))])
        }
        if let m = Self.finde(#"(?:erinner|erinnere) mich in (\S+) (minuten?|stunden?)\s*(?:daran|an|:|,)?\s*(.*)$"#, t), let z = Self.zahl(m[1]) {
            let minuten = z * (m[2].lowercased().hasPrefix("stunde") ? 60 : 1)
            return .werkzeuge([("erinnerung_stellen", ["text": .text(m[3].isEmpty ? "Erinnerung" : m[3]), "in_minuten": .ganz(max(1, minuten))])])
        }
        if let m = Self.finde(#"timer .*?(\S+) (minuten?|stunden?)"#, t), let z = Self.zahl(m[1]) {
            return .werkzeuge([("erinnerung_stellen", ["text": "Timer abgelaufen", "in_minuten": .ganz(max(1, z * (m[2].lowercased().hasPrefix("stunde") ? 60 : 1)))])])
        }
        if let m = Self.finde(#"^(?:navigier|navigiere|bring|bringe|führ|führe)(?: mich)?\s+(?:nach|zu|zum|zur|in die|ins)\s+(.+)$"#, t) {
            return .werkzeuge([("navigieren", ["ziel": .text(m[1])])])
        }
        if let m = Self.finde(#"^merk(?:e)? dir[,:]?\s+(?:dass\s+)?(.+)$"#, t) { return .werkzeuge([("merken", ["tatsache": .text(m[1])])]) }

        let morgen = Zeit.tag(jetzt().addingTimeInterval(86400), zone)
        if hat("lagebericht") {
            return .werkzeuge([("wetter", [:]), ("termine", [:]), ("erinnerungen_zeigen", [:]), ("gesundheit", ["zeitraum": "heute"])])
        }
        if hat("bildschirm") { return .werkzeuge([("bildschirm_ansehen", [:])]) }
        if hat("schritte", "geschlafen", "schlaf", "puls", "gewicht", "gesundheit", "trainiert", "kalorien") {
            return .werkzeuge([("gesundheit", ["zeitraum": hat("gestern") ? "gestern" : hat("woche", "sieben tage", "7 tage") ? "sieben_tage" : "heute"])])
        }
        if hat("wetter", "regnet", "regnen", "schneit", "wie warm", "wie kalt", "temperatur") {
            let ort = Self.finde(#"\bin (?!den |der |dem )([A-ZÄÖÜ][\p{L} -]+?)(?: (?:heute|morgen|gerade|jetzt))?$"#, t, genau: true)?[1]
            return .werkzeuge([("wetter", ort.map { ["ort": .text($0)] } ?? [:])])
        }
        if hat("termin", "kalender", "steht heute an", "steht morgen an") {
            return .werkzeuge([("termine", hat("morgen") ? ["von": .text(morgen)] : hat("woche") ? ["tage": 7] : [:])])
        }
        if hat("erinnerungen") { return .werkzeuge([("erinnerungen_zeigen", [:])]) }
        if hat("wie spät", "wieviel uhr", "wie viel uhr", "welcher tag", "welches datum") { return .antwort("Es ist \(Zeit.lang(jetzt(), zone)).") }
        if Self.finde(#"^(danke|vielen dank|dankeschön)"#, t) != nil { return .antwort("Stets zu Diensten.") }
        if Self.finde(#"^(hallo|hi|hey|guten (morgen|tag|abend)|servus|moin)\b"#, t) != nil { return .antwort("Zu Ihren Diensten.") }
        return .antwort(Self.nichtVerstanden)
    }

    private static func zahl(_ s: String) -> Int? { Int(s) ?? zahlwoerter[s.lowercased()] }

    private static func finde(_ muster: String, _ t: String, genau: Bool = false) -> [String]? {
        guard let r = try? NSRegularExpression(pattern: muster, options: genau ? [] : [.caseInsensitive]),
              let m = r.firstMatch(in: t, range: NSRange(t.startIndex..., in: t)) else { return nil }
        return (0..<m.numberOfRanges).map { i in Range(m.range(at: i), in: t).map { String(t[$0]) } ?? "" }
    }
}
