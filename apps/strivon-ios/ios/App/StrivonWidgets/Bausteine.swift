import SwiftUI
import UIKit
import WidgetKit

// Monolith-Bausteine der Widgets – Farben wie in der App (css/app.css): dunkel #050505 mit heller Schrift,
// hell weiß mit fast schwarzer Schrift (folgt der Darstellung des iPhones). Ampel-Ringe wie in der App
// (wenig = grün, Mitte = gelb, kurz vor dem Ziel oder drüber = rot), gestrichelt ohne Ziel.

/// Farbe, die sich nach hell/dunkel richtet (Hex-Werte wie die CSS-Variablen der App).
private func wechsel(_ dunkel: UInt32, _ hell: UInt32, alpha: CGFloat = 1) -> Color {
    func ui(_ v: UInt32) -> UIColor {
        UIColor(red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255,
                blue: CGFloat(v & 0xFF) / 255, alpha: alpha)
    }
    let d = ui(dunkel), h = ui(hell)
    return Color(UIColor { $0.userInterfaceStyle == .light ? h : d })
}

enum Farbe {
    static let grund = wechsel(0x050505, 0xFFFFFF)
    static let text = wechsel(0xF5F5F5, 0x0A0A0B)
    static let leise = wechsel(0x9C9C9C, 0x5C5C61)
    static let spur = wechsel(0xF5F5F5, 0x0A0A0B, alpha: 0.14)
    static let flaeche = wechsel(0xF5F5F5, 0x0A0A0B, alpha: 0.08)
    static let linie = wechsel(0xF5F5F5, 0x0A0A0B, alpha: 0.10)
    static let gruen = wechsel(0x22C55E, 0x16A34A)
    static let gelb = wechsel(0xFACC15, 0xCA8A04)
    static let rot = wechsel(0xEF4444, 0xDC2626)
    static let wasser = wechsel(0x38BDF8, 0x0284C7)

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
    /// Monolith-Hintergrund (dunkel bzw. weiß): ab iOS 17 als Widget-Hintergrund (mit Systemrändern), davor mit eigenem Rand.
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
                Circle().stroke(Farbe.text.opacity(0.32), style: StrokeStyle(lineWidth: max(1.5, dicke * 0.28), dash: [3, 4]))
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
    var farbe: Color = Farbe.text

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(wert).font(.system(size: groesse, weight: .bold).monospacedDigit())
                if !einheit.isEmpty {
                    Text(einheit).font(.system(size: max(10, groesse * 0.5), weight: .semibold)).foregroundStyle(Farbe.leise)
                }
            }
            .foregroundStyle(farbe)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            Text(text).font(.system(size: 11, weight: .medium)).foregroundStyle(Farbe.leise).lineLimit(1).minimumScaleFactor(0.8)
        }
    }
}

/// Schnellknopf (eigener Link): hell = Hauptaktion (Fläche in Schriftfarbe, umgekehrt beschriftet), sonst leise Fläche.
/// Senkrecht: Symbol oben, Titel darunter (mit „\n“ zweizeilig); waagrecht: Symbol und Titel nebeneinander.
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
                        Text(titel.replacingOccurrences(of: "\n", with: " "))
                            .font(.system(size: 13, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                    }
                } else {
                    VStack(alignment: .leading, spacing: 0) {
                        Image(systemName: symbol).font(.system(size: 17, weight: .semibold))
                        Spacer(minLength: 2)
                        Text(titel)
                            .font(.system(size: 11.5, weight: .semibold))
                            .lineLimit(2)
                            .minimumScaleFactor(0.75)
                            .multilineTextAlignment(.leading)
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 7)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                }
            }
            .foregroundStyle(hell ? Farbe.grund : Farbe.text)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(RoundedRectangle(cornerRadius: 13, style: .continuous).fill(hell ? Farbe.text : Farbe.flaeche))
        }
    }
}

/// Kalorienring: große Zahl „übrig“ (Ampel) bzw. „über“ (rot); ohne Ziel gegessene kcal, gestrichelt.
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
        let ueber = hatZiel && rest < 0
        ZStack {
            Ring(anteil: hatZiel ? anteil : nil, farbe: ueber ? Farbe.rot : Farbe.ampel(anteil), dicke: dicke)
            VStack(spacing: 0) {
                Text(Format.ganz(hatZiel ? abs(rest) : gegessen))
                    .font(.system(size: groesse * 0.25, weight: .heavy).monospacedDigit())
                    .foregroundStyle(ueber ? Farbe.rot : Farbe.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text(hatZiel ? (ueber ? "kcal über" : "kcal übrig") : "kcal gegessen")
                    .font(.system(size: max(9, groesse * 0.105), weight: .semibold))
                    .foregroundStyle(ueber ? Farbe.rot : Farbe.leise)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .padding(.horizontal, dicke + 4)
        }
        .frame(width: groesse, height: groesse)
    }
}

/// Unterzeile unter dem Kalorienring: Budget, mit Flamme wenn Bewegung dazukommt („von 2.320 kcal“).
struct BudgetZeile: View {
    let t: Tagesstand

    var body: some View {
        let ziel = t.ziele?.kcal ?? 0
        HStack(spacing: 3) {
            if ziel > 0 && t.bewegung > 0 {
                Image(systemName: "flame.fill").font(.system(size: 8.5, weight: .bold))
            }
            Text(ziel > 0 ? "von \(Format.ganz(t.kcalBudget ?? ziel)) kcal" : "kein Tagesziel")
                .font(.system(size: 10, weight: .medium).monospacedDigit())
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .foregroundStyle(Farbe.leise)
    }
}

/// Buchstaben-Marke der Makros (E, K, F) – eigene Typo-Zeichen statt Symbolbildern.
enum Makro {
    static func kuerzel(_ name: String) -> String { String(name.prefix(1)).uppercased() }
}

/// Makro-Zeile: kleiner Ring mit Anfangsbuchstabe, „noch 142 g“ (große Zahl) mit dem Namen darunter; über dem Ziel
/// rot „12 g über“; ohne Ziel „45 g“ mit „Eiweiß gegessen“.
struct MakroZeile: View {
    var name: String
    var gegessen: Double
    var ziel: Double?
    /// Mehr Eiweiß als das Ziel ist kein Problem (grün); bei Kohlenhydraten und Fett zeigt „über“ rot
    private var ueberFarbe: Color { name == "Eiweiß" ? Farbe.gruen : Farbe.rot }

    var body: some View {
        let hatZiel = (ziel ?? 0) > 0
        let z = ziel ?? 0
        let anteil = hatZiel ? gegessen / z : 0
        let rest = z - gegessen
        let ueber = hatZiel && rest < 0
        HStack(spacing: 8) {
            ZStack {
                Ring(anteil: hatZiel ? anteil : nil, farbe: ueber ? ueberFarbe : Farbe.ampel(anteil), dicke: 3)
                Text(Makro.kuerzel(name))
                    .font(.system(size: 10, weight: .heavy, design: .rounded))
                    .foregroundStyle(Farbe.text)
            }
            .frame(width: 26, height: 26)
            VStack(alignment: .leading, spacing: -1) {
                HStack(alignment: .firstTextBaseline, spacing: 2) {
                    if hatZiel && !ueber {
                        Text("noch").font(.system(size: 10, weight: .semibold)).foregroundStyle(Farbe.leise)
                    }
                    Text(Format.ganz(hatZiel ? abs(rest) : gegessen))
                        .font(.system(size: 17, weight: .heavy).monospacedDigit())
                    Text(ueber ? "g über" : "g").font(.system(size: 11, weight: .semibold))
                }
                .foregroundStyle(ueber ? ueberFarbe : Farbe.text)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                Text(hatZiel ? name : "\(name) gegessen")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(Farbe.leise)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
        }
    }
}

/// Makro als Balken (groß): Buchstaben-Marke, Name, „noch 70 g von 150“ bzw. „12 g über“ (rot), Ampel-Balken.
struct MakroBalken: View {
    var name: String
    var gegessen: Double
    var ziel: Double?
    /// Mehr Eiweiß als das Ziel ist kein Problem (grün); bei Kohlenhydraten und Fett zeigt „über“ rot
    private var ueberFarbe: Color { name == "Eiweiß" ? Farbe.gruen : Farbe.rot }

    var body: some View {
        let hatZiel = (ziel ?? 0) > 0
        let z = ziel ?? 0
        let anteil = hatZiel ? gegessen / z : 0
        let ueber = hatZiel && gegessen > z
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Text(Makro.kuerzel(name))
                    .font(.system(size: 9, weight: .heavy, design: .rounded))
                    .foregroundStyle(Farbe.grund)
                    .frame(width: 16, height: 16)
                    .background(Circle().fill(ueber ? ueberFarbe : Farbe.text))
                Text(name).font(.system(size: 12, weight: .semibold)).foregroundStyle(Farbe.text)
                Spacer(minLength: 4)
                Text(hatZiel ? (ueber ? "\(Format.ganz(gegessen - z)) g über" : "noch \(Format.ganz(z - gegessen)) g von \(Format.ganz(z))") : "\(Format.ganz(gegessen)) g · kein Ziel")
                    .font(.system(size: 12, weight: .medium).monospacedDigit())
                    .foregroundStyle(ueber ? ueberFarbe : Farbe.leise)
                    .lineLimit(1)
            }
            Balken(anteil: hatZiel ? anteil : nil, farbe: ueber ? ueberFarbe : Farbe.ampel(anteil))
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
