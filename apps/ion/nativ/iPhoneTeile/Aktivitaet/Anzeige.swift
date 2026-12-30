import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

@main
struct IonAnzeigen: WidgetBundle {
    var body: some Widget { Anzeige() }
}

/// Ion auf dem Sperrbildschirm und in der Dynamic Island: was er gerade tut, der letzte Satz, Stumm und Beenden.
struct Anzeige: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: IonAktivitaet.self) { k in
            Sperrbild(stand: k.state, alt: k.isStale)
                .activityBackgroundTint(Color(red: 0.02, green: 0.05, blue: 0.12).opacity(0.82))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { k in
            let l = Lage(k.state, alt: k.isStale)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Ball(lage: l, gross: 52).padding(.leading, 4) }
                DynamicIslandExpandedRegion(.trailing) { Knoepfe(lage: l).padding(.trailing, 2) }
                DynamicIslandExpandedRegion(.center) { Text(l.titel).font(.headline).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.8) }
                DynamicIslandExpandedRegion(.bottom) { Satz(stand: k.state, lage: l).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 6) }
            } compactLeading: {
                Ball(lage: l, gross: 22)
            } compactTrailing: {
                Image(systemName: l.zeichen).font(.system(size: 13, weight: .semibold)).foregroundStyle(l.farbe).accessibilityLabel(l.titel)
            } minimal: {
                Ball(lage: l, gross: 22)
            }
            .keylineTint(l.farbe)
        }
    }
}

enum Lage: String {
    case bereit, hoert, denkt, spricht, stumm, zu, unklar

    init(_ s: IonAktivitaet.ContentState, alt: Bool) { self = alt && s.lage != "stumm" ? .unklar : Lage(rawValue: s.lage) ?? .unklar }

    var titel: String {
        switch self {
        case .bereit: return "Bereit für „Hey Ion“"
        case .hoert: return "Hört zu"
        case .denkt: return "Denkt nach"
        case .spricht: return "Spricht"
        case .stumm: return "Stumm, Mikrofon aus"
        case .zu: return "Hört nicht zu"
        case .unklar: return "Stand unbekannt"
        }
    }
    /// Was zu tun ist, wenn es keinen Satz zu zeigen gibt.
    var hinweis: String { self == .zu ? "Einmal öffnen, dann wirkt „Hey Ion“ wieder." : self == .unklar ? "Antworte ich nicht auf „Hey Ion“, bitte einmal öffnen." : "" }
    var zeichen: String {
        switch self {
        case .bereit: return "mic.fill"
        case .hoert: return "waveform"
        case .denkt: return "ellipsis"
        case .spricht: return "speaker.wave.2.fill"
        case .stumm, .zu: return "mic.slash.fill"
        case .unklar: return "questionmark"
        }
    }
    var farbe: Color { self == .stumm || self == .zu || self == .unklar ? Color(red: 0.62, green: 0.69, blue: 0.79) : Color(red: 0.45, green: 0.82, blue: 1) }
    var hell: Double {
        switch self {
        case .bereit: return 0.72
        case .hoert, .spricht: return 1
        case .denkt: return 0.88
        case .stumm, .zu, .unklar: return 0.3
        }
    }
    var imGespraech: Bool { self == .hoert || self == .denkt || self == .spricht }
}

/// Der Ball als stilles Bild: Hülle aus Punkten, heller Kern. Bewegte Bilder lässt iOS an dieser Stelle nicht zu.
struct Ball: View {
    let lage: Lage, gross: CGFloat

    var body: some View {
        Canvas { c, g in
            let m = CGPoint(x: g.width / 2, y: g.height / 2), r = min(g.width, g.height) / 2, f = lage.farbe
            let hof = Path(ellipseIn: CGRect(x: m.x - r, y: m.y - r, width: 2 * r, height: 2 * r))
            c.fill(hof, with: .radialGradient(Gradient(colors: [f.opacity(0.42 * lage.hell), f.opacity(0)]), center: m, startRadius: 0, endRadius: r))
            let punkte = gross > 40 ? 150 : 46, dick = max(0.8, r / 24)
            for i in 0..<punkte {
                let u = (Double(i) * 0.7548776662).truncatingRemainder(dividingBy: 1), v = (Double(i) * 0.5698402910).truncatingRemainder(dividingBy: 1) * 2 * .pi
                let z = 1 - 2 * u, q = (1 - z * z).squareRoot(), tief = (q * sin(v) + 1) / 2
                let p = CGPoint(x: m.x + q * cos(v) * r * 0.9, y: m.y - z * r * 0.9)
                c.fill(Path(ellipseIn: CGRect(x: p.x - dick / 2, y: p.y - dick / 2, width: dick, height: dick)), with: .color(f.opacity((0.28 + 0.62 * tief) * (0.35 + 0.65 * lage.hell))))
            }
            let k = r * 0.44, kern = Path(ellipseIn: CGRect(x: m.x - k, y: m.y - k, width: 2 * k, height: 2 * k))
            c.fill(kern, with: .radialGradient(Gradient(colors: [.white.opacity(lage.hell), f.opacity(0.75 * lage.hell), f.opacity(0)]), center: m, startRadius: 0, endRadius: k))
        }
        .frame(width: gross, height: gross)
        .accessibilityHidden(true)
    }
}

struct Satz: View {
    let stand: IonAktivitaet.ContentState, lage: Lage

    private var text: String { !lage.hinweis.isEmpty ? lage.hinweis : stand.satz.isEmpty ? "" : stand.vonIhnen ? "„\(stand.satz)“" : stand.satz }
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            if !text.isEmpty {
                // Gesagtes verbirgt iOS bei gesperrtem Gerät, wenn der Nutzer das für Mitteilungen so eingestellt hat.
                Text(text).font(.subheadline).foregroundStyle(stand.vonIhnen ? Color.white.opacity(0.66) : .white).lineLimit(2).privacySensitive(lage.hinweis.isEmpty)
            }
            if stand.geteilt { Label("Bildschirm geteilt, Ion sieht nur auf Ruf hin", systemImage: "rectangle.inset.filled.badge.record").font(.caption2).foregroundStyle(.white.opacity(0.6)) }
        }
    }
}

struct Knoepfe: View {
    let lage: Lage

    var body: some View {
        HStack(spacing: 8) {
            Button(intent: StummKnopf()) { rund(lage == .stumm ? "mic.fill" : "mic.slash.fill", .white.opacity(0.16)) }
                .accessibilityLabel(lage == .stumm ? "Wieder zuhören" : "Stumm schalten")
            Button(intent: BeendenKnopf()) { rund("xmark", lage.imGespraech ? Color(red: 0.93, green: 0.26, blue: 0.27) : .white.opacity(0.16)) }
                .accessibilityLabel(lage.imGespraech ? "Gespräch beenden" : "Nicht mehr zuhören")
        }
        .buttonStyle(.plain)
    }
    private func rund(_ z: String, _ f: Color) -> some View {
        Image(systemName: z).font(.system(size: 16, weight: .semibold)).foregroundStyle(.white).frame(width: 40, height: 40).background(f, in: Circle())
    }
}

struct Sperrbild: View {
    let stand: IonAktivitaet.ContentState, alt: Bool

    var body: some View {
        let l = Lage(stand, alt: alt)
        HStack(spacing: 14) {
            Ball(lage: l, gross: 58)
            VStack(alignment: .leading, spacing: 4) {
                Text(l.titel).font(.headline).foregroundStyle(.white)
                Satz(stand: stand, lage: l)
            }
            Spacer(minLength: 0)
            Knoepfe(lage: l)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
    }
}
