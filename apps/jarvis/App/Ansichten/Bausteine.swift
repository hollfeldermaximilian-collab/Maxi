import SwiftUI

/// Farben der Rüstung: Ochsenblut, Gold, Elfenbein, dazu das Eisweiß des Reaktors.
enum Farbe {
    static let grund = Color(red: 0.165, green: 0.024, blue: 0.043)
    static let tief = Color(red: 0.071, green: 0.012, blue: 0.020)
    static let flaeche = Color(red: 0.271, green: 0.055, blue: 0.082)
    static let gold = Color(red: 0.957, green: 0.741, blue: 0.318)
    static let elfenbein = Color(red: 0.965, green: 0.929, blue: 0.863)
    static let leise = Color(red: 0.808, green: 0.690, blue: 0.631)
    static let eis = Color(red: 0.780, green: 0.933, blue: 1.0)
}

struct Hintergrund: View {
    var body: some View {
        LinearGradient(colors: [Farbe.grund, Farbe.tief], startPoint: .top, endPoint: .bottom).ignoresSafeArea()
    }
}

/// Runde Taste der Bedienleiste.
struct Rundtaste: View {
    let symbol: String
    var groesse: CGFloat = 52
    var an = false

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: groesse * 0.38, weight: .medium))
            .foregroundStyle(an ? Farbe.tief : Farbe.elfenbein)
            .frame(width: groesse, height: groesse)
            .background(an ? Farbe.gold : Farbe.flaeche, in: Circle())
            .contentShape(Circle())
    }
}

/// Die Kugel: Goldpunkte um einen weißen Kern. Sie zeigt den Zustand, nicht nur Schmuck: Beim Zuhören folgt sie der
/// Stimme, beim Denken dreht sie schneller, beim Sprechen pulsiert sie.
struct Kugel: View {
    let zustand: Zentrale.Zustand
    let pegel: () -> Float
    @Environment(\.accessibilityReduceMotion) private var ruhig

    private static let punkte: [SIMD3<Double>] = (0..<360).map { i in
        let y = 1 - 2 * (Double(i) + 0.5) / 360, r = (1 - y * y).squareRoot(), w = Double(i) * 2.399963
        return SIMD3(cos(w) * r, y, sin(w) * r)
    }

    var body: some View {
        TimelineView(.animation(minimumInterval: zustand == .ruhe ? 1 / 20 : 1 / 40, paused: ruhig && zustand != .hoert)) { zeit in
            Canvas { bild, groesse in male(&bild, groesse, zeit.date.timeIntervalSinceReferenceDate) }
        }
        .accessibilityHidden(true)
    }

    private func male(_ bild: inout GraphicsContext, _ groesse: CGSize, _ zeit: Double) {
        let t = ruhig ? 0 : zeit
        let mitte = CGPoint(x: groesse.width / 2, y: groesse.height / 2), halb = min(groesse.width, groesse.height) / 2
        var schwung = 0.02 * sin(t * 1.2), dreh = t * 0.25
        switch zustand {
        case .ruhe: break
        case .hoert: schwung = Double(pegel()) * 0.28
        case .denkt: dreh = t * 1.3
        case .spricht: schwung = 0.07 + 0.06 * sin(t * 9) * sin(t * 3.7)
        }
        let kern = halb * (0.30 + schwung * 0.6), kernfarbe = zustand == .hoert ? Farbe.eis : .white
        bild.fill(Path(ellipseIn: CGRect(x: mitte.x - halb, y: mitte.y - halb, width: halb * 2, height: halb * 2)),
                  with: .radialGradient(Gradient(stops: [
                    .init(color: Farbe.gold.opacity(0.42), location: 0), .init(color: Farbe.gold.opacity(0.10), location: 0.55),
                    .init(color: .clear, location: 1)
                  ]), center: mitte, startRadius: 0, endRadius: halb))
        bild.fill(Path(ellipseIn: CGRect(x: mitte.x - kern, y: mitte.y - kern, width: kern * 2, height: kern * 2)),
                  with: .radialGradient(Gradient(stops: [
                    .init(color: kernfarbe, location: 0), .init(color: kernfarbe.opacity(0.9), location: 0.35),
                    .init(color: Farbe.gold.opacity(0.55), location: 0.65), .init(color: Farbe.gold.opacity(0), location: 1)
                  ]), center: mitte, startRadius: 0, endRadius: kern))
        let c = cos(dreh), s = sin(dreh), radius = halb * (0.80 + schwung)
        for p in Self.punkte {
            let x = p.x * c + p.z * s, z = p.z * c - p.x * s
            // Leicht nach vorn geneigt
            let y = p.y * 0.94 - z * 0.34, tiefe = (z * 0.94 + p.y * 0.34 + 1) / 2
            let g = 0.9 + 2.0 * tiefe * halb / 150
            bild.fill(Path(ellipseIn: CGRect(x: mitte.x + x * radius - g / 2, y: mitte.y + y * radius - g / 2, width: g, height: g)),
                      with: .color(Farbe.gold.opacity(0.18 + 0.82 * tiefe * tiefe)))
        }
    }
}
