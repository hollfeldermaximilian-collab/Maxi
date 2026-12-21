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

// MARK: - 1 Kalorien (mittel)

struct KalorienAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Kalorien", "flame.fill") {
            if !t.essenAn {
                Hinweis(titel: "Kalorien", symbol: "flame.fill", text: essenAusText, unter: einschaltenText)
            } else {
                HStack(spacing: 10) {
                    KalorienRing(gegessen: t.kcal, ziel: t.kcalBudget, groesse: 90, dicke: 9)
                    VStack(alignment: .leading, spacing: 8) {
                        MakroZeile(name: "Eiweiß", gegessen: t.eiweiss, ziel: t.ziele?.eiweiss)
                        MakroZeile(name: "Kohlenhydrate", gegessen: t.kohlenhydrate, ziel: t.ziele?.kohlenhydrate)
                        MakroZeile(name: "Fett", gegessen: t.fett, ziel: t.ziele?.fett)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(spacing: 8) {
                        Schnellknopf(titel: "Essen scannen", symbol: "camera.viewfinder", ziel: Ziel.essenScannen, hell: true)
                        Schnellknopf(titel: "Barcode", symbol: "barcode.viewfinder", ziel: Ziel.barcode, hell: false)
                    }
                    .frame(width: 76)
                }
                .frame(maxHeight: .infinity)
            }
        }
    }
}

struct KalorienWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonKalorien", provider: StrivonZeitplan()) { e in
            KalorienAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.essen)
        }
        .configurationDisplayName("Kalorien")
        .description("Kalorien und Makros von heute – mit Knöpfen zum Essen-Scannen und für Barcodes.")
        .supportedFamilies([.systemMedium])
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
                        KalorienRing(gegessen: t.kcal, ziel: t.kcalBudget, groesse: 88, dicke: 9)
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
                        Schnellknopf(titel: "Essen scannen", symbol: "camera.viewfinder", ziel: Ziel.essenScannen, hell: true, waagrecht: true)
                        Schnellknopf(titel: "Barcode", symbol: "barcode.viewfinder", ziel: Ziel.barcode, hell: false, waagrecht: true)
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
        VStack(alignment: .leading, spacing: 5) {
            Kennzahl(wert: Format.ganz(t.kcal), einheit: "kcal", text: "gegessen · \(t.eintraege) \(t.eintraege == 1 ? "Eintrag" : "Einträge")", groesse: 19)
            Kennzahl(wert: ziel > 0 ? Format.ganz(budget) : "–", einheit: ziel > 0 ? "kcal" : "", text: ziel <= 0 ? "kein Tagesziel" : t.bewegung > 0 ? "Ziel \(Format.ganz(ziel)) + \(Format.ganz(t.bewegung)) Bewegung" : "Tagesziel", groesse: 19)
            if t.wasserAn {
                Kennzahl(wert: Format.liter(t.wasser), text: (t.wasserZiel ?? 0) > 0 ? "Wasser von \(Format.liter(t.wasserZiel ?? 0))" : "Wasser", groesse: 19)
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
