import SwiftUI
import WidgetKit

// Aktivität (mittel), Aktivität & Schlaf (groß), Tagesüberblick (groß), Nächste Termine (groß) und das Widget-Paket.

let healthAusText = "Apple Health in STRIVON verbinden"
let healthAusUnter = "Dann siehst du hier Schritte und aktive Kalorien."

/// Schrittring: weiß bis zum Ziel (mehr Schritte sind gut – keine Ampel), ohne Wert gestrichelt.
struct SchrittRing: View {
    var schritte: Double?
    var ziel: Double
    var groesse: CGFloat
    var dicke: CGFloat

    var body: some View {
        ZStack {
            Ring(anteil: schritte.map { $0 / max(1, ziel) }, farbe: Farbe.text, dicke: dicke)
            VStack(spacing: 0) {
                Text(schritte.map { Format.ganz($0) } ?? "–")
                    .font(.system(size: groesse * 0.2, weight: .bold).monospacedDigit())
                    .foregroundStyle(Farbe.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text("Schritte")
                    .font(.system(size: max(9, groesse * 0.1), weight: .semibold))
                    .foregroundStyle(Farbe.leise)
            }
            .padding(.horizontal, dicke + 4)
        }
        .frame(width: groesse, height: groesse)
    }
}

extension Tagesstand {
    var schrittziel: Double {
        let z = daten?.health?.schrittziel ?? 8000
        return z >= 1000 ? z : 8000
    }
}

// MARK: - 8 Aktivität (mittel)

struct AktivitaetAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Aktivität", "figure.walk") {
            if !t.healthAn {
                Hinweis(titel: "Aktivität", symbol: "figure.walk", text: healthAusText, unter: healthAusUnter)
            } else {
                AktivitaetInhalt(t: t)
            }
        }
    }
}

struct AktivitaetInhalt: View {
    let t: Tagesstand

    var body: some View {
        let h = t.health
        let ziel = t.schrittziel
        HStack(spacing: 16) {
            SchrittRing(schritte: h?.schritte, ziel: ziel, groesse: 96, dicke: 10)
            VStack(alignment: .leading, spacing: 6) {
                Kopf(titel: "Aktivität", symbol: "figure.walk", rechts: "Apple Health")
                Spacer(minLength: 0)
                Kennzahl(wert: h?.kcal_aktiv.map { Format.ganz($0) } ?? "–", einheit: "kcal", text: "aktiv verbrannt", groesse: 22)
                Kennzahl(wert: Format.ganz(ziel), text: h?.schritte.map { "Schrittziel · \(Int(($0 / ziel * 100).rounded())) %" } ?? "Schrittziel", groesse: 17)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(maxHeight: .infinity)
    }
}

struct AktivitaetWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonAktivitaet", provider: StrivonZeitplan()) { e in
            AktivitaetAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.start)
        }
        .configurationDisplayName("Aktivität")
        .description("Schritte und aktive Kalorien von heute aus Apple Health.")
        .supportedFamilies([.systemMedium])
    }
}

// MARK: - 9 Aktivität & Schlaf (groß)

struct AktivitaetSchlafAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Aktivität & Schlaf", "heart.fill") {
            if !t.healthAn {
                Hinweis(titel: "Aktivität & Schlaf", symbol: "heart.fill", text: healthAusText, unter: "Dann siehst du hier Schritte, aktive Kalorien und Schlaf.")
            } else {
                AktivitaetSchlafInhalt(t: t)
            }
        }
    }
}

struct AktivitaetSchlafInhalt: View {
    let t: Tagesstand

    var body: some View {
        let h = t.health
        let ziel = t.schrittziel
        VStack(alignment: .leading, spacing: 10) {
            Kopf(titel: "Aktivität & Schlaf", symbol: "heart.fill", rechts: "Apple Health")
            HStack(spacing: 18) {
                SchrittRing(schritte: h?.schritte, ziel: ziel, groesse: 104, dicke: 10)
                VStack(alignment: .leading, spacing: 7) {
                    Kennzahl(wert: h?.kcal_aktiv.map { Format.ganz($0) } ?? "–", einheit: "kcal", text: "aktiv verbrannt", groesse: 20)
                    Kennzahl(wert: h?.schlaf_min.map { Format.dauer($0) } ?? "–", text: "Schlaf letzte Nacht", groesse: 20)
                    Kennzahl(wert: h?.schlafindex.map { "\(Int($0))" } ?? "–", einheit: h?.schlafindex != nil ? "/ 100" : "", text: "Schlafindex", groesse: 20)
                }
                Spacer(minLength: 0)
            }
            Text("Schritte · letzte 7 Tage")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(Farbe.leise)
            SchrittBalken(t: t, ziel: ziel)
            Text("Schlafindex: eigene Schätzung von STRIVON, kein medizinischer Wert.")
                .font(.system(size: 10))
                .foregroundStyle(Farbe.leise)
                .lineLimit(2)
        }
    }
}

struct SchrittBalken: View {
    let t: Tagesstand
    let ziel: Double

    var body: some View {
        let tage = t.letzteSieben
        let werte: [Double?] = tage.map { d in
            if d == t.datum { return t.health?.schritte }
            guard let h = t.daten?.health else { return nil }
            return h.woche?.first(where: { $0.datum == d })?.schritte
        }
        let maxi = max(ziel, werte.compactMap { $0 }.max() ?? 1)
        HStack(alignment: .bottom, spacing: 8) {
            ForEach(Array(tage.enumerated()), id: \.offset) { i, d in
                VStack(spacing: 4) {
                    GeometryReader { g in
                        VStack(spacing: 0) {
                            Spacer(minLength: 0)
                            RoundedRectangle(cornerRadius: 4, style: .continuous)
                                .fill(d == t.datum ? Farbe.text : Farbe.text.opacity((werte[i] ?? 0) >= ziel ? 0.75 : 0.4))
                                .frame(height: (werte[i] ?? 0) > 0 ? max(4, g.size.height * CGFloat((werte[i] ?? 0) / maxi)) : 3)
                        }
                    }
                    Text(Zeit.wochentag(d))
                        .font(.system(size: 10, weight: d == t.datum ? .bold : .medium))
                        .foregroundStyle(d == t.datum ? Farbe.text : Farbe.leise)
                }
            }
        }
        .frame(maxHeight: .infinity)
    }
}

struct AktivitaetSchlafWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonAktivitaetSchlaf", provider: StrivonZeitplan()) { e in
            AktivitaetSchlafAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.start)
        }
        .configurationDisplayName("Aktivität & Schlaf")
        .description("Schritte, aktive Kalorien und Schlaf aus Apple Health.")
        .supportedFamilies([.systemLarge])
    }
}

// MARK: - 10 Tagesüberblick (groß)

struct TagesueberblickAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Heute", "sun.max.fill") {
            VStack(alignment: .leading, spacing: 10) {
                Kopf(titel: "Heute", symbol: "sun.max.fill", rechts: t.standText)
                HStack(spacing: 10) {
                    Link(destination: Ziel.essen) { Kachel { KcalKachel(t: t) } }
                    Link(destination: Ziel.training) { Kachel { TrainingKachel(t: t) } }
                }
                HStack(spacing: 10) {
                    Link(destination: Ziel.essen) { Kachel { WasserKachel(t: t) } }
                    Link(destination: Ziel.start) { Kachel { SchritteKachel(t: t) } }
                }
            }
        }
    }
}

struct Kachel<Inhalt: View>: View {
    let inhalt: () -> Inhalt

    init(@ViewBuilder inhalt: @escaping () -> Inhalt) {
        self.inhalt = inhalt
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            inhalt()
        }
        .padding(12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Farbe.flaeche))
    }
}

struct KachelKopf: View {
    var titel: String
    var symbol: String

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: symbol).font(.system(size: 10, weight: .bold))
            Text(titel).font(.system(size: 11, weight: .bold)).textCase(.uppercase).lineLimit(1)
        }
        .foregroundStyle(Farbe.leise)
    }
}

struct KcalKachel: View {
    let t: Tagesstand

    var body: some View {
        KachelKopf(titel: "Kalorien", symbol: "flame.fill")
        Spacer(minLength: 0)
        if t.essenAn {
            HStack {
                Spacer(minLength: 0)
                KalorienRing(gegessen: t.kcal, ziel: t.kcalBudget, groesse: 84, dicke: 8)
                Spacer(minLength: 0)
            }
        } else {
            Text("Ausgeschaltet").font(.system(size: 14, weight: .semibold)).foregroundStyle(Farbe.leise)
        }
        Spacer(minLength: 0)
    }
}

struct TrainingKachel: View {
    let t: Tagesstand

    var body: some View {
        let tg = t.tag
        let tr = tg?.ausgelassen == true ? nil : tg?.training
        let erledigt = t.erledigt(t.datum)
        KachelKopf(titel: "Training", symbol: "dumbbell.fill")
        Spacer(minLength: 0)
        Image(systemName: tr != nil ? Trainingsart.symbol(tr?.typ) : "moon.zzz.fill")
            .font(.system(size: 22, weight: .semibold))
            .foregroundStyle(Farbe.text)
        Text(tr?.titel ?? (tg?.ausgelassen == true ? "Ausgelassen" : "Ruhetag"))
            .font(.system(size: 16, weight: .bold))
            .foregroundStyle(Farbe.text)
            .lineLimit(2)
            .minimumScaleFactor(0.7)
        if erledigt > 0 {
            Status(text: "Erledigt", an: true)
        } else if let tr = tr {
            Text(trainingDetails(tr)).font(.system(size: 11, weight: .medium)).foregroundStyle(Farbe.leise).lineLimit(1)
        }
        Spacer(minLength: 0)
    }
}

struct WasserKachel: View {
    let t: Tagesstand

    var body: some View {
        let ziel = t.wasserZiel ?? 0
        KachelKopf(titel: "Wasser", symbol: "drop.fill")
        Spacer(minLength: 0)
        if t.essenAn && t.wasserAn {
            HStack(spacing: 10) {
                Ring(anteil: ziel > 0 ? t.wasser / ziel : nil, farbe: Farbe.wasser, dicke: 7)
                    .frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: 1) {
                    Text(Format.liter(t.wasser))
                        .font(.system(size: 18, weight: .bold).monospacedDigit())
                        .foregroundStyle(Farbe.text)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text(ziel > 0 ? "von \(Format.liter(ziel))" : "kein Ziel")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(Farbe.leise)
                        .lineLimit(1)
                }
            }
        } else {
            Text("Ausgeschaltet").font(.system(size: 14, weight: .semibold)).foregroundStyle(Farbe.leise)
        }
        Spacer(minLength: 0)
    }
}

struct SchritteKachel: View {
    let t: Tagesstand

    var body: some View {
        KachelKopf(titel: "Schritte", symbol: "figure.walk")
        Spacer(minLength: 0)
        if t.healthAn {
            let ziel = t.schrittziel
            let s = t.health?.schritte
            HStack(spacing: 10) {
                Ring(anteil: s.map { $0 / ziel }, farbe: Farbe.text, dicke: 7)
                    .frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: 1) {
                    Text(s.map { Format.ganz($0) } ?? "–")
                        .font(.system(size: 18, weight: .bold).monospacedDigit())
                        .foregroundStyle(Farbe.text)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text("Ziel \(Format.ganz(ziel))")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(Farbe.leise)
                        .lineLimit(1)
                }
            }
        } else {
            Text("Apple Health verbinden").font(.system(size: 13, weight: .semibold)).foregroundStyle(Farbe.leise).lineLimit(2)
        }
        Spacer(minLength: 0)
    }
}

struct TagesueberblickWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonTagesueberblick", provider: StrivonZeitplan()) { e in
            TagesueberblickAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.start)
        }
        .configurationDisplayName("Tagesüberblick")
        .description("Kalorien, Training, Wasser und Schritte von heute auf einen Blick.")
        .supportedFamilies([.systemLarge])
    }
}

// MARK: - 12 Nächste Termine (groß)

struct Termin {
    let datum: String
    let zeit: String
    let titel: String
    let unter: String
    let symbol: String
}

extension Tagesstand {
    /// Training und geplante Nahrungsergänzung ab heute (höchstens 7 Tage), nach Tag und Uhrzeit sortiert
    var termine: [Termin] {
        var liste: [Termin] = []
        for i in 0..<7 {
            let d = Zeit.plus(datum, i)
            guard let tg = tagAm(d) else { continue }
            if let tr = tg.training, tg.ausgelassen != true, !(d == datum && erledigt(d) > 0) {
                let dauer = tr.minuten.map { "\(Int($0.rounded())) min" } ?? ""
                liste.append(Termin(datum: d, zeit: tr.zeit ?? "", titel: tr.titel ?? "Training", unter: dauer, symbol: Trainingsart.symbol(tr.typ)))
            }
            if ergaenzungAn && essenAn {
                for e in tg.ergaenzung ?? [] where e.geplant == true {
                    let offen = !(d == datum && istStandTag && e.genommen == true)
                    guard offen else { continue }
                    for z in e.zeiten ?? [] {
                        liste.append(Termin(datum: d, zeit: z, titel: e.name ?? "", unter: e.dosis ?? "", symbol: "pills.fill"))
                    }
                }
            }
        }
        func schluessel(_ x: Termin) -> String { x.datum + " " + (x.zeit.isEmpty ? "00:00" : x.zeit) }
        return liste.sorted { schluessel($0) < schluessel($1) }
    }
}

struct TermineAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Nächste Termine", "calendar") {
            TermineInhalt(t: t)
        }
    }
}

struct TermineInhalt: View {
    let t: Tagesstand

    var body: some View {
        let alle = t.termine
        let sichtbar = Array(alle.prefix(8))
        VStack(alignment: .leading, spacing: 6) {
            Kopf(titel: "Nächste Termine", symbol: "calendar", rechts: t.standText)
            if sichtbar.isEmpty {
                Spacer(minLength: 0)
                Text("Keine Termine in den nächsten 7 Tagen.")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Farbe.text)
                Text("Training aus deinem Plan und Nahrungsergänzung mit Erinnerung erscheinen hier.")
                    .font(.system(size: 12))
                    .foregroundStyle(Farbe.leise)
                Spacer(minLength: 0)
            } else {
                ForEach(Array(sichtbar.enumerated()), id: \.offset) { i, x in
                    if i == 0 || sichtbar[i - 1].datum != x.datum {
                        Text(Zeit.tagName(x.datum, heute: t.datum))
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(x.datum == t.datum ? Farbe.text : Farbe.leise)
                            .padding(.top, i == 0 ? 2 : 4)
                    }
                    TerminZeile(x: x)
                }
                if alle.count > sichtbar.count {
                    Text("+ \(alle.count - sichtbar.count) weitere")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(Farbe.leise)
                }
                Spacer(minLength: 0)
            }
        }
    }
}

struct TerminZeile: View {
    let x: Termin

    var body: some View {
        HStack(spacing: 10) {
            Text(x.zeit.isEmpty ? "–" : x.zeit)
                .font(.system(size: 13, weight: .semibold).monospacedDigit())
                .foregroundStyle(Farbe.leise)
                .frame(width: 42, alignment: .leading)
            Image(systemName: x.symbol)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(Farbe.text)
                .frame(width: 18)
            Text(x.titel)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(Farbe.text)
                .lineLimit(1)
            if !x.unter.isEmpty {
                Text(x.unter).font(.system(size: 12)).foregroundStyle(Farbe.leise).lineLimit(1)
            }
            Spacer(minLength: 0)
        }
    }
}

struct TermineWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonTermine", provider: StrivonZeitplan()) { e in
            TermineAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.kalender)
        }
        .configurationDisplayName("Nächste Termine")
        .description("Training und Nahrungsergänzung der nächsten Tage.")
        .supportedFamilies([.systemLarge])
    }
}

// MARK: - Widget-Paket (zwei Gruppen, damit jede unter der Grenze des Widget-Baukastens bleibt)

@main
struct StrivonWidgetPaket: WidgetBundle {
    var body: some Widget {
        EssenUndTraining().body
        TagUndGesundheit().body
        PauseLiveActivity() // Pause im Training (Live Activity; die Widget-Erweiterung setzt iOS 16.1 voraus)
    }
}

struct EssenUndTraining: WidgetBundle {
    var body: some Widget {
        KalorienWidget()
        KalorienMakrosWidget()
        KalorienSperrWidget()
        TrainingHeuteWidget()
        TrainingswocheWidget()
        WasserWidget()
        ErgaenzungWidget()
    }
}

struct TagUndGesundheit: WidgetBundle {
    var body: some Widget {
        SerieWidget()
        AktivitaetWidget()
        AktivitaetSchlafWidget()
        TagesueberblickWidget()
        WochenfortschrittWidget()
        TermineWidget()
    }
}
