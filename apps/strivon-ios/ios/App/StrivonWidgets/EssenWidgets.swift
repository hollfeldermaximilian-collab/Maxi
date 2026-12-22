import SwiftUI
import WidgetKit

// Essen: Kalorien (mittel), Kalorien & Makros (groß), Wasser (mittel), Nahrungsergänzung (mittel).

/// Gemeinsamer Rahmen: ohne Datenstand bzw. bei zu altem Stand ein ehrlicher Hinweis statt Werten.
struct Rahmen<Inhalt: View>: View {
    let t: Tagesstand
    let titel: String
    let symbol: String
    let inhalt: () -> Inhalt

    init(_ t: Tagesstand, _ titel: String, _ symbol: String, @ViewBuilder inhalt: @escaping () -> Inhalt) {
        self.t = t
        self.titel = titel
        self.symbol = symbol
        self.inhalt = inhalt
    }

    var body: some View {
        if !t.vorhanden {
            Hinweis(titel: titel, symbol: symbol)
        } else if t.veraltet {
            Hinweis(titel: titel, symbol: symbol, text: "Datenstand zu alt – STRIVON öffnen")
        } else {
            inhalt()
        }
    }
}

extension View {
    func widgetRahmen(_ ziel: URL) -> some View {
        self.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .widgetURL(ziel)
            .monolith()
    }
}

let essenAusText = "Essen ist in STRIVON ausgeschaltet."
let einschaltenText = "Einschalten in STRIVON unter Einstellungen."

// MARK: - 1 Kalorien (klein und mittel)
// Hauptzahl ist immer, was noch übrig ist (über dem Budget rot „über“). Mittel: links der Kalorienring mit dem Budget
// darunter, in der Mitte „noch … g“ Eiweiß/Kohlenhydrate/Fett mit Buchstaben-Ringen, rechts zwei Kacheln:
// Essen fotografieren (Hauptaktion) und Barcode scannen.

struct KalorienAnsicht: View {
    let t: Tagesstand
    @Environment(\.widgetFamily) private var familie

    var body: some View {
        Rahmen(t, "Kalorien", "flame.fill") {
            if !t.essenAn {
                Hinweis(titel: "Kalorien", symbol: "flame.fill", text: essenAusText, unter: einschaltenText)
            } else if familie == .systemSmall {
                KalorienKlein(t: t)
            } else {
                HStack(spacing: 12) {
                    VStack(spacing: 5) {
                        KalorienRing(gegessen: t.kcal, ziel: t.kcalBudget, groesse: 92, dicke: 9)
                        BudgetZeile(t: t)
                    }
                    .frame(width: 96)
                    VStack(alignment: .leading, spacing: 0) {
                        MakroZeile(name: "Eiweiß", gegessen: t.eiweiss, ziel: t.ziele?.eiweiss)
                        Spacer(minLength: 2)
                        MakroZeile(name: "Kohlenhydrate", gegessen: t.kohlenhydrate, ziel: t.ziele?.kohlenhydrate)
                        Spacer(minLength: 2)
                        MakroZeile(name: "Fett", gegessen: t.fett, ziel: t.ziele?.fett)
                    }
                    .padding(.vertical, 2)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                    VStack(spacing: 6) {
                        Schnellknopf(titel: "Essen\nfotografieren", symbol: "camera.viewfinder", ziel: Ziel.essenScannen, hell: true)
                        Schnellknopf(titel: "Barcode\nscannen", symbol: "barcode.viewfinder", ziel: Ziel.barcode, hell: false)
                    }
                    .frame(width: 82)
                }
                .frame(maxHeight: .infinity)
            }
        }
    }
}

/// Klein: Kopf, großer Kalorienring (übrig), Budget darunter (Tippen öffnet „Essen“; kleine Widgets haben keine Knöpfe).
struct KalorienKlein: View {
    let t: Tagesstand

    var body: some View {
        VStack(spacing: 4) {
            Kopf(titel: "Kalorien", symbol: "flame.fill")
            Spacer(minLength: 0)
            KalorienRing(gegessen: t.kcal, ziel: t.kcalBudget, groesse: 92, dicke: 9)
            BudgetZeile(t: t)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct KalorienWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonKalorien", provider: StrivonZeitplan()) { e in
            KalorienAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.essen)
        }
        .configurationDisplayName("Kalorien")
        .description("Wie viel heute noch übrig ist – Kalorien, Eiweiß, Kohlenhydrate und Fett, mit Knöpfen zum Essen-Fotografieren und für Barcodes.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

// MARK: - 1b Kalorien auf dem Sperrbildschirm (rund, rechteckig, eine Zeile)
// Das System färbt Sperrbildschirm-Widgets selbst ein – darum Standardfarben statt der Monolith-Farben.

struct KalorienSperrAnsicht: View {
    let t: Tagesstand
    @Environment(\.widgetFamily) private var familie

    private var bereit: Bool { t.vorhanden && !t.veraltet && t.essenAn }
    private var rest: Double { (t.kcalBudget ?? 0) - t.kcal }
    private var ueber: Bool { t.kcalBudget != nil && rest < 0 }
    /// „noch 1.240 kcal“ / „320 kcal über“ / ohne Ziel „1.050 kcal gegessen“
    private var kcalText: String {
        guard t.kcalBudget != nil else { return "\(Format.ganz(t.kcal)) kcal gegessen" }
        return ueber ? "\(Format.ganz(-rest)) kcal über" : "noch \(Format.ganz(rest)) kcal"
    }
    private func makro(_ k: String, _ gegessen: Double, _ ziel: Double?) -> String {
        guard let z = ziel, z > 0 else { return "\(k) \(Format.ganz(gegessen))" }
        return gegessen > z ? "\(k) +\(Format.ganz(gegessen - z))" : "\(k) \(Format.ganz(z - gegessen))"
    }

    var body: some View {
        switch familie {
        case .accessoryCircular:
            if bereit, let b = t.kcalBudget {
                // Tank-Anzeige: voll am Morgen, leert sich mit jedem Eintrag
                Gauge(value: max(0, min(b, rest)), in: 0...b) {
                    Image(systemName: "flame.fill")
                } currentValueLabel: {
                    Text(Format.ganz(abs(rest))).monospacedDigit()
                }
                .gaugeStyle(.accessoryCircularCapacity)
            } else {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "fork.knife").font(.system(size: 18, weight: .semibold))
                }
            }
        case .accessoryInline:
            if bereit {
                Label(kcalText, systemImage: "flame.fill")
            } else {
                Label("STRIVON öffnen", systemImage: "fork.knife")
            }
        default:
            VStack(alignment: .leading, spacing: 1) {
                Label("Kalorien", systemImage: "flame.fill")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.secondary)
                if bereit {
                    Text(kcalText)
                        .font(.system(size: 17, weight: .bold).monospacedDigit())
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    Text("noch \(makro("E", t.eiweiss, t.ziele?.eiweiss)) · \(makro("K", t.kohlenhydrate, t.ziele?.kohlenhydrate)) · \(makro("F", t.fett, t.ziele?.fett)) g")
                        .font(.system(size: 12, weight: .medium).monospacedDigit())
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                } else {
                    Text(t.essenAn ? "STRIVON öffnen" : "Essen ist aus")
                        .font(.system(size: 15, weight: .semibold))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

extension View {
    /// Sperrbildschirm: ohne eigenen Hintergrund (ab iOS 17 Pflicht-Angabe, sonst Platzhalter).
    @ViewBuilder func sperrRahmen(_ ziel: URL) -> some View {
        if #available(iOS 17.0, *) {
            self.widgetURL(ziel).containerBackground(for: .widget) { Color.clear }
        } else {
            self.widgetURL(ziel)
        }
    }
}

struct KalorienSperrWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonKalorienSperre", provider: StrivonZeitplan()) { e in
            KalorienSperrAnsicht(t: Tagesstand(e)).sperrRahmen(Ziel.essen)
        }
        .configurationDisplayName("Kalorien übrig")
        .description("Wie viele Kalorien heute noch übrig sind – für den Sperrbildschirm.")
        .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

// MARK: - 2 Kalorien & Makros (groß)

struct KalorienMakrosAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Essen heute", "fork.knife") {
            if !t.essenAn {
                Hinweis(titel: "Essen heute", symbol: "fork.knife", text: essenAusText, unter: einschaltenText)
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    Kopf(titel: "Essen heute", symbol: "fork.knife", rechts: t.standText)
                    HStack(spacing: 16) {
                        VStack(spacing: 5) {
                            KalorienRing(gegessen: t.kcal, ziel: t.kcalBudget, groesse: 96, dicke: 9)
                            BudgetZeile(t: t)
                        }
                        KalorienZahlen(t: t)
                        Spacer(minLength: 0)
                    }
                    VStack(spacing: 8) {
                        MakroBalken(name: "Eiweiß", gegessen: t.eiweiss, ziel: t.ziele?.eiweiss)
                        MakroBalken(name: "Kohlenhydrate", gegessen: t.kohlenhydrate, ziel: t.ziele?.kohlenhydrate)
                        MakroBalken(name: "Fett", gegessen: t.fett, ziel: t.ziele?.fett)
                    }
                    Spacer(minLength: 0)
                    HStack(spacing: 8) {
                        Schnellknopf(titel: "Essen fotografieren", symbol: "camera.viewfinder", ziel: Ziel.essenScannen, hell: true, waagrecht: true)
                        Schnellknopf(titel: "Barcode scannen", symbol: "barcode.viewfinder", ziel: Ziel.barcode, hell: false, waagrecht: true)
                    }
                    .frame(height: 38)
                }
            }
        }
    }
}

struct KalorienZahlen: View {
    let t: Tagesstand

    var body: some View {
        let ziel = t.ziele?.kcal ?? 0
        let budget = t.kcalBudget ?? ziel
        let rest = budget - t.kcal
        VStack(alignment: .leading, spacing: 6) {
            if ziel > 0 {
                // Die Hauptzahl („übrig“ bzw. rot „über“) steht im Ring; hier nur, woraus sie sich ergibt
                Kennzahl(wert: Format.ganz(budget), einheit: "kcal", text: t.bewegung > 0 ? "Budget: Ziel \(Format.ganz(ziel)) + \(Format.ganz(t.bewegung)) Bewegung" : "Budget (Tagesziel)", groesse: 17)
                Kennzahl(wert: Format.ganz(t.kcal), einheit: "kcal", text: "gegessen · \(t.eintraege) \(t.eintraege == 1 ? "Eintrag" : "Einträge")", groesse: 17,
                         farbe: rest < 0 ? Farbe.rot : Farbe.text)
            } else {
                Kennzahl(wert: Format.ganz(t.kcal), einheit: "kcal", text: "gegessen · kein Tagesziel", groesse: 19)
            }
            if t.wasserAn {
                let wz = t.wasserZiel ?? 0
                Kennzahl(wert: Format.liter(wz > 0 ? max(0, wz - t.wasser) : t.wasser),
                         text: wz > 0 ? (t.wasser < wz ? "Wasser noch offen" : "Wasserziel erreicht") : "Wasser getrunken", groesse: 15)
            }
        }
    }
}

struct KalorienMakrosWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonKalorienMakros", provider: StrivonZeitplan()) { e in
            KalorienMakrosAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.essen)
        }
        .configurationDisplayName("Kalorien & Makros")
        .description("Kalorien, Eiweiß, Kohlenhydrate, Fett und Wasser von heute.")
        .supportedFamilies([.systemLarge])
    }
}

// MARK: - 5 Wasser (mittel)

struct WasserAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Wasser", "drop.fill") {
            if !t.essenAn || !t.wasserAn {
                Hinweis(titel: "Wasser", symbol: "drop.fill", text: "Wasser ist in STRIVON ausgeschaltet.", unter: einschaltenText)
            } else {
                WasserInhalt(t: t)
            }
        }
    }
}

struct WasserInhalt: View {
    let t: Tagesstand

    var body: some View {
        let ziel = t.wasserZiel ?? 0
        let anteil: Double? = ziel > 0 ? t.wasser / ziel : nil
        HStack(spacing: 16) {
            ZStack {
                Ring(anteil: anteil, farbe: Farbe.wasser, dicke: 10)
                VStack(spacing: 1) {
                    Image(systemName: "drop.fill").font(.system(size: 16, weight: .semibold)).foregroundStyle(Farbe.wasser)
                    Text(anteil.map { "\(Int(($0 * 100).rounded())) %" } ?? "–")
                        .font(.system(size: 15, weight: .bold).monospacedDigit())
                        .foregroundStyle(Farbe.text)
                }
            }
            .frame(width: 92, height: 92)
            VStack(alignment: .leading, spacing: 4) {
                Kopf(titel: "Wasser", symbol: "drop.fill")
                Spacer(minLength: 0)
                Text(Format.liter(t.wasser))
                    .font(.system(size: 32, weight: .bold).monospacedDigit())
                    .foregroundStyle(Farbe.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(ziel > 0 ? (t.wasser < ziel ? "von \(Format.liter(ziel)) · noch \(Format.liter(ziel - t.wasser))" : "Tagesziel \(Format.liter(ziel)) erreicht") : "kein Tagesziel")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Farbe.leise)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(maxHeight: .infinity)
    }
}

struct WasserWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonWasser", provider: StrivonZeitplan()) { e in
            WasserAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.essen)
        }
        .configurationDisplayName("Wasser")
        .description("Wie viel du heute getrunken hast – im Verhältnis zu deinem Tagesziel.")
        .supportedFamilies([.systemMedium])
    }
}

// MARK: - 6 Nahrungsergänzung (mittel)

struct ErgaenzungAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Nahrungsergänzung", "pills.fill") {
            if !t.essenAn || !t.ergaenzungAn {
                Hinweis(titel: "Nahrungsergänzung", symbol: "pills.fill", text: "Nahrungsergänzung ist in STRIVON ausgeschaltet.", unter: einschaltenText)
            } else if t.ergaenzung.isEmpty {
                Hinweis(titel: "Nahrungsergänzung", symbol: "pills.fill", text: "Noch nichts eingetragen.", unter: "Einträge legst du in STRIVON unter Essen an.")
            } else {
                ErgaenzungListe(t: t)
            }
        }
    }
}

struct ErgaenzungListe: View {
    let t: Tagesstand

    var body: some View {
        let liste = t.ergaenzung
        let genommen = liste.filter { $0.genommen == true }.count
        let sichtbar = Array(liste.prefix(3))
        VStack(alignment: .leading, spacing: 6) {
            Kopf(titel: "Nahrungsergänzung", symbol: "pills.fill", rechts: "\(genommen) von \(liste.count) genommen")
            Spacer(minLength: 0)
            ForEach(Array(sichtbar.enumerated()), id: \.offset) { _, e in
                ErgaenzungZeile(e: e)
            }
            if liste.count > sichtbar.count {
                Text("+ \(liste.count - sichtbar.count) weitere")
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(Farbe.leise)
            }
            Spacer(minLength: 0)
        }
    }
}

struct ErgaenzungZeile: View {
    let e: WErgaenzung

    var body: some View {
        let ab = e.genommen == true
        HStack(spacing: 8) {
            Image(systemName: ab ? "checkmark.circle.fill" : "circle")
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(ab ? Farbe.gruen : Farbe.leise)
            Text(e.name ?? "")
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(Farbe.text)
                .strikethrough(ab, color: Farbe.leise)
                .lineLimit(1)
            if let d = e.dosis, !d.isEmpty {
                Text(d).font(.system(size: 12)).foregroundStyle(Farbe.leise).lineLimit(1)
            }
            Spacer(minLength: 4)
            if let z = e.zeiten?.first {
                Text(z).font(.system(size: 12, weight: .medium).monospacedDigit()).foregroundStyle(Farbe.leise)
            }
        }
    }
}

struct ErgaenzungWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonErgaenzung", provider: StrivonZeitplan()) { e in
            ErgaenzungAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.essen)
        }
        .configurationDisplayName("Nahrungsergänzung")
        .description("Was du heute nehmen willst und was schon abgehakt ist.")
        .supportedFamilies([.systemMedium])
    }
}
