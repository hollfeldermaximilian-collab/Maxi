import Foundation

/// Wie es um eine Erlaubnis des Systems steht, so genau, dass L.E.O. dem Nutzer den nächsten Handgriff nennen kann.
public enum Erlaubnis: String, Sendable {
    /// Es geht jetzt, wirklich ausprobiert.
    case erlaubt
    /// Danach wurde noch nie gefragt.
    case offen
    case abgelehnt
    /// Eingeschaltet, aber der laufende Vorgang weiß davon nichts: Erst nach einem Neustart der App gilt sie.
    case neustart
    /// Der Schalter steht noch da, gehört aber zu einer früheren Fassung der App und wirkt nicht mehr.
    case veraltet

    /// - Parameters:
    ///   - geht: im laufenden Vorgang ausprobiert
    ///   - frisch: was ein neu gestarteter Vorgang derselben App erfährt; `nil`, wenn nicht nachgesehen wurde
    ///   - frueher: Kennung der Fassung, mit der es zuletzt ging
    public static func stand(geht: Bool, frisch: Bool?, gefragt: Bool, frueher: String?, jetzt: String) -> Erlaubnis {
        if geht { return .erlaubt }
        if frisch == true { return .neustart }
        if let frueher, !frueher.isEmpty, !jetzt.isEmpty, frueher != jetzt { return .veraltet }
        return gefragt ? .abgelehnt : .offen
    }
}
