import SwiftUI
import WidgetKit

// Monolith-Bausteine der Widgets: schwarzer Grund, weiße Schrift, Ampel-Ringe wie in der App
// (wenig = grün, Mitte = gelb, kurz vor dem Ziel oder drüber = rot), gestrichelt ohne Ziel.

enum Farbe {
    static let grund = Color.black
    static let text = Color.white
    static let leise = Color.white.opacity(0.58)
    static let spur = Color.white.opacity(0.14)
    static let flaeche = Color.white.opacity(0.10)
    static let gruen = Color(red: 0x22 / 255, green: 0xC5 / 255, blue: 0x5E / 255)
    static let gelb = Color(red: 0xFA / 255, green: 0xCC / 255, blue: 0x15 / 255)
    static let rot = Color(red: 0xEF / 255, green: 0x44 / 255, blue: 0x44 / 255)
    static let wasser = Color(red: 0x38 / 255, green: 0xBD / 255, blue: 0xF8 / 255)

    static func ampel(_ anteil: Double) -> Color {
        anteil >= 0.8 ? rot : anteil >= 0.4 ? gelb : gruen
    }
}

enum Format {
    private static let zahl: NumberFormatter = {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.numberStyle = .decimal
        f.maximumFractionDigits = 0
        return f
    }()

    static func ganz(_ v: Double) -> String {
        zahl.string(from: NSNumber(value: v.rounded())) ?? "\(Int(v.rounded()))"
    }

    static func liter(_ ml: Double) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.numberStyle = .decimal
        f.minimumFractionDigits = 0
        f.maximumFractionDigits = 2
        return (f.string(from: NSNumber(value: ml / 1000)) ?? "0") + " l"
    }

    static func dauer(_ min: Double) -> String {
        let m = Int(min.rounded())
        return m >= 60 ? "\(m / 60) h \(String(format: "%02d", m % 60)) min" : "\(m) min"
    }
}

enum Ziel {
    static func url(_ ziel: String) -> URL {
        URL(string: "strivon://oeffnen/\(ziel)") ?? URL(string: "strivon://oeffnen/start")!
    }
    static let start = url("start")
    static let essen = url("essen")
    static let training = url("training")
    static let kalender = url("kalender")
    static let fortschritt = url("fortschritt")
    static let essenScannen = URL(string: "strivon://oeffnen/kamera?modus=essen")!
    static let barcode = URL(string: "strivon://oeffnen/kamera?modus=barcode")!
}

extension View {
    /// Schwarzer Hintergrund: ab iOS 17 als Widget-Hintergrund (mit Systemrändern), davor mit eigenem Rand.
    @ViewBuilder func monolith() -> some View {
        if #available(iOS 17.0, *) {
            self.containerBackground(for: .widget) { Farbe.grund }
        } else {
            self.padding(16).background(Farbe.grund)
        }
    }
}

/// Ring: anteil = nil → gestrichelt (kein Ziel); sonst Füllung in der übergebenen Farbe.
struct Ring: View {
    var anteil: Double?
    var farbe: Color
    var dicke: CGFloat

    var body: some View {
        ZStack {
            if let a = anteil {
                Circle().stroke(Farbe.spur, lineWidth: dicke)
                if a > 0 {
                    Circle()
                        .trim(from: 0, to: CGFloat(min(1, max(0.001, a))))
                        .stroke(farbe, style: StrokeStyle(lineWidth: dicke, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                }
            } else {
                Circle().stroke(Color.white.opacity(0.32), style: StrokeStyle(lineWidth: max(1.5, dicke * 0.28), dash: [3, 4]))
            }
        }
        .padding(dicke / 2)
    }
}

/// Waagrechter Balken; ohne Ziel nur die Spur.
struct Balken: View {
    var anteil: Double?
    var farbe: Color
    var hoehe: CGFloat = 6

    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(Farbe.spur)
                if let a = anteil, a > 0 {
                    Capsule().fill(farbe).frame(width: max(hoehe, g.size.width * CGFloat(min(1, a))))
                }
            }
        }
        .frame(height: hoehe)
    }
}

/// Kopfzeile: kleines Symbol, Titel in Großbuchstaben, rechts optional ein Hinweis (z. B. „Stand 14:32“).
struct Kopf: View {
    var titel: String
    var symbol: String
    var rechts: String = ""

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: symbol).font(.system(size: 10, weight: .bold))
            Text(titel).textCase(.uppercase).font(.system(size: 11, weight: .bold)).tracking(0.6)
            Spacer(minLength: 4)
            if !rechts.isEmpty {
                Text(rechts).font(.system(size: 10, weight: .medium)).lineLimit(1)
            }
        }
        .foregroundStyle(Farbe.leise)
    }
}

/// Hinweis statt Werten: ohne Datenstand, veraltet oder Bereich ausgeschaltet.
struct Hinweis: View {
    var titel: String
    var symbol: String
    var text: String = "Noch keine Daten – STRIVON öffnen"
    var unter: String = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Kopf(titel: titel, symbol: symbol)
            Spacer(minLength: 0)
            Text(text)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Farbe.text)
                .lineLimit(3)
                .minimumScaleFactor(0.8)
            if !unter.isEmpty {
                Text(unter).font(.system(size: 12)).foregroundStyle(Farbe.leise).lineLimit(2)
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// Zahl mit kleiner Beschriftung darunter.
struct Kennzahl: View {
    var wert: String
    var einheit: String = ""
    var text: String
    var groesse: CGFloat = 22

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(wert).font(.system(size: groesse, weight: .bold).monospacedDigit())
                if !einheit.isEmpty {
                    Text(einheit).font(.system(size: max(10, groesse * 0.5), weight: .semibold)).foregroundStyle(Farbe.leise)
                }
            }
            .foregroundStyle(Farbe.text)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            Text(text).font(.system(size: 11, weight: .medium)).foregroundStyle(Farbe.leise).lineLimit(1).minimumScaleFactor(0.8)
        }
    }
}

/// Schnellknopf (eigener Link): hell = Hauptaktion, dunkel = zweite Aktion.
struct Schnellknopf: View {
    var titel: String
    var symbol: String
    var ziel: URL
    var hell: Bool
    var waagrecht: Bool = false

    var body: some View {
        Link(destination: ziel) {
            Group {
                if waagrecht {
                    HStack(spacing: 6) {
                        Image(systemName: symbol).font(.system(size: 14, weight: .semibold))
                        Text(titel).font(.system(size: 13, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                    }
                } else {
                    VStack(spacing: 3) {
                        Image(systemName: symbol).font(.system(size: 16, weight: .semibold))
                        Text(titel).font(.system(size: 11, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
                    }
                }
            }
            .foregroundStyle(hell ? Color.black : Farbe.text)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(hell ? Color.white : Farbe.flaeche))
        }
    }
}

/// Kalorienring mit Text in der Mitte: übrig (Ampel) bzw. drüber; ohne Ziel gegessene kcal, gestrichelt.
struct KalorienRing: View {
    var gegessen: Double
    var ziel: Double?
    var groesse: CGFloat
    var dicke: CGFloat

    var body: some View {
        let hatZiel = (ziel ?? 0) > 0
        let z = ziel ?? 0
        let anteil = hatZiel ? gegessen / z : 0
        let rest = z - gegessen
        ZStack {
            Ring(anteil: hatZiel ? anteil : nil, farbe: Farbe.ampel(anteil), dicke: dicke)
            VStack(spacing: 0) {
                Text(Format.ganz(hatZiel ? abs(rest) : gegessen))
                    .font(.system(size: groesse * 0.22, weight: .bold).monospacedDigit())
                    .foregroundStyle(Farbe.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text(hatZiel ? (rest >= 0 ? "kcal übrig" : "kcal drüber") : "kcal gegessen")
                    .font(.system(size: max(9, groesse * 0.105), weight: .semibold))
                    .foregroundStyle(Farbe.leise)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .padding(.horizontal, dicke + 4)
        }
        .frame(width: groesse, height: groesse)
    }
}

/// Makro-Zeile mit kleinem Ring: „62 g übrig“ / „12 g drüber“ / ohne Ziel „45 g gegessen“.
struct MakroZeile: View {
    var name: String
    var gegessen: Double
    var ziel: Double?

    var body: some View {
        let hatZiel = (ziel ?? 0) > 0
        let z = ziel ?? 0
        let anteil = hatZiel ? gegessen / z : 0
        let rest = z - gegessen
        HStack(spacing: 7) {
            Ring(anteil: hatZiel ? anteil : nil, farbe: Farbe.ampel(anteil), dicke: 3.5)
                .frame(width: 20, height: 20)
            VStack(alignment: .leading, spacing: 0) {
                Text(hatZiel ? "\(Format.ganz(abs(rest))) g \(rest >= 0 ? "übrig" : "drüber")" : "\(Format.ganz(gegessen)) g gegessen")
                    .font(.system(size: 13, weight: .semibold).monospacedDigit())
                    .foregroundStyle(Farbe.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Text(name).font(.system(size: 10, weight: .medium)).foregroundStyle(Farbe.leise).lineLimit(1)
            }
        }
    }
}

/// Makro als Balken (groß): Name, „80 / 150 g“, Ampel-Balken.
struct MakroBalken: View {
    var name: String
    var gegessen: Double
    var ziel: Double?

    var body: some View {
        let hatZiel = (ziel ?? 0) > 0
        let anteil = hatZiel ? gegessen / (ziel ?? 1) : 0
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(name).font(.system(size: 12, weight: .semibold)).foregroundStyle(Farbe.text)
                Spacer(minLength: 4)
                Text(hatZiel ? "\(Format.ganz(gegessen)) / \(Format.ganz(ziel ?? 0)) g" : "\(Format.ganz(gegessen)) g · kein Ziel")
                    .font(.system(size: 12, weight: .medium).monospacedDigit())
                    .foregroundStyle(Farbe.leise)
                    .lineLimit(1)
            }
            Balken(anteil: hatZiel ? anteil : nil, farbe: Farbe.ampel(anteil))
        }
    }
}

enum Trainingsart {
    static func symbol(_ typ: String?) -> String {
        switch typ ?? "" {
        case "run": return "figure.run"
        case "bike": return "bicycle"
        case "swim": return "figure.pool.swim"
        case "mobility": return "figure.flexibility"
        case "strength": return "dumbbell.fill"
        default: return "figure.mixed.cardio"
        }
    }
}
