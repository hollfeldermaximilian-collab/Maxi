import Contacts
import Foundation
import LeoKern

/// Liest das Adressbuch. Schreibt nie hinein.
@MainActor
public final class Kontaktdienst {
    nonisolated(unsafe) private let lager = CNContactStore()
    private var alle: [Eintrag]?
    private struct Eintrag: Sendable { let name: String, suche: [String], wert: Wert }

    public init(_ h: Huelle) {
        h.biete("kontakte.suchen") { [self] a in
            // Gefragt wird, sobald ein Name gebraucht wird, nicht schon beim Einrichten.
            if a.feld("name") != nil, Self.stand() == "offen" { _ = await frage() }
            guard Self.stand() == "erlaubt" else { throw LeoFehler.nichtErlaubt("Ich darf deine Kontakte noch nicht lesen.") }
            let l = try await lade()
            guard let n = a.feld("name") else { return .liste(l.prefix(3000).map(\.wert)) }
            return .liste(Self.treffer(n, l).prefix(12).map(\.wert))
        }
        NotificationCenter.default.addObserver(forName: .CNContactStoreDidChange, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.alle = nil; h.melde("kontakte.neu") } }
    }

    public static func stand() -> String {
        switch CNContactStore.authorizationStatus(for: .contacts) {
        case .authorized: return "erlaubt"
        case .notDetermined: return "offen"
        case .denied, .restricted: return "abgelehnt"
        // Nur ausgewählte Kontakte: Damit lässt sich arbeiten.
        default: return "erlaubt"
        }
    }
    public func frage() async -> String { _ = try? await lager.requestAccess(for: .contacts); alle = nil; return Self.stand() }

    nonisolated private static func glatt(_ t: String) -> String {
        t.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "de_DE")).replacingOccurrences(of: "ß", with: "ss")
            .components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }.joined(separator: " ")
    }

    /// Genaues vor Teilweisem: ganzer Name oder Spitzname, dann alle Wörter, dann Wortanfänge.
    private static func treffer(_ name: String, _ l: [Eintrag]) -> [Eintrag] {
        let n = glatt(name), w = n.split(separator: " ")
        guard !w.isEmpty else { return [] }
        let genau = l.filter { $0.suche.contains(n) }
        if !genau.isEmpty { return genau }
        let ganz = l.filter { e in w.allSatisfy { x in e.suche.contains { $0.split(separator: " ").contains(x) } } }
        return ganz.isEmpty ? l.filter { e in w.allSatisfy { x in e.suche.contains { $0.split(separator: " ").contains { $0.hasPrefix(x) } } } } : ganz
    }

    private func lade() async throws -> [Eintrag] {
        if let alle { return alle }
        let l: [Eintrag] = try await Task.detached(priority: .userInitiated) { [lager] in
            var l: [Eintrag] = []
            let felder = [CNContactGivenNameKey, CNContactFamilyNameKey, CNContactNicknameKey, CNContactOrganizationNameKey, CNContactPhoneNumbersKey, CNContactEmailAddressesKey, CNContactBirthdayKey] as [CNKeyDescriptor]
            try lager.enumerateContacts(with: CNContactFetchRequest(keysToFetch: felder)) { c, _ in
                let voll = [c.givenName, c.familyName].filter { !$0.isEmpty }.joined(separator: " ")
                let name = voll.isEmpty ? (c.nickname.isEmpty ? c.organizationName : c.nickname) : voll
                guard !name.isEmpty else { return }
                func art(_ s: String?) -> Wert { .text(s.map { CNLabeledValue<NSString>.localizedString(forLabel: $0) } ?? "") }
                let nummern = c.phoneNumbers.map { Wert.objekt(["art": art($0.label), "nummer": .text($0.value.stringValue)]) }
                let mails = c.emailAddresses.map { Wert.text($0.value as String) }
                var g: Wert = .nichts
                if let b = c.birthday, let m = b.month, let t = b.day { g = .text(String(format: "%@-%02d-%02d", b.year.map { String(format: "%04d", $0) } ?? "-", m, t)) }
                l.append(Eintrag(name: name, suche: [name, c.nickname, c.organizationName].map(Self.glatt).filter { !$0.isEmpty },
                                 wert: .aus(["name": .text(name), "spitz": c.nickname.isEmpty ? .nichts : .text(c.nickname), "nummern": .liste(nummern), "mails": .liste(mails), "geburtstag": g])))
            }
            return l.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        }.value
        alle = l
        return l
    }
}
