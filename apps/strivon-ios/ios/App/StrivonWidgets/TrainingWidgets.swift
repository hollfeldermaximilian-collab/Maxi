import SwiftUI
import WidgetKit

// Training: Heutiges Training (mittel), Trainingswoche (groß), Wochenfortschritt (mittel), Serie & Level (mittel).

/// Text wie „45 min · 6 Übungen · 18:00 Uhr“
func trainingDetails(_ tr: WTraining) -> String {
    var teile: [String] = []
    if let m = tr.minuten, m > 0 { teile.append("\(Int(m.rounded())) min") }
    if let u = tr.uebungen, u > 0 { teile.append("\(Int(u)) \(Int(u) == 1 ? "Übung" : "Übungen")") }
    if let z = tr.zeit, !z.isEmpty { teile.append("\(z) Uhr") }
    return teile.joined(separator: " · ")
}

extension Tagesstand {
    /// Geplante Einheiten in der aktuellen Woche (Mo–So) und davon erledigte Tage
    var wochenPlan: (geplant: Int, erledigt: Int, minuten: Int) {
        var geplant = 0, fertig = 0, zeit = 0
        for d in woche {
            let tg = tagAm(d)
            if tg?.training != nil, tg?.ausgelassen != true { geplant += 1 }
            fertig += self.erledigt(d)
            zeit += self.minuten(d)
        }
        return (geplant, fertig, zeit)
    }

    var hatPlan: Bool {
        (daten?.einheiten_pro_woche ?? 0) > 0 || (daten?.tage ?? []).contains { $0.training != nil }
    }

    /// Nächster geplanter Trainingstag nach heute (innerhalb der Vorschau)
    var naechstesTraining: (datum: String, training: WTraining)? {
        for i in 1...7 {
            let d = Zeit.plus(datum, i)
            if let tg = tagAm(d), let tr = tg.training, tg.ausgelassen != true { return (d, tr) }
        }
        return nil
    }
}

// MARK: - 3 Heutiges Training (mittel)

struct TrainingHeuteAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Training heute", "dumbbell.fill") {
            if !t.hatPlan && t.erledigt(t.datum) == 0 {
                Hinweis(titel: "Training heute", symbol: "dumbbell.fill", text: "Noch kein Trainingsplan.", unter: "In STRIVON unter Training erstellen.")
            } else {
                TrainingHeuteInhalt(t: t)
            }
        }
    }
}

struct TrainingHeuteInhalt: View {
    let t: Tagesstand

    var body: some View {
        let tg = t.tag
        let woche = t.wochenPlan
        let erledigt = t.erledigt(t.datum)
        VStack(alignment: .leading, spacing: 8) {
            Kopf(titel: "Training heute", symbol: "dumbbell.fill", rechts: woche.geplant > 0 ? "\(woche.erledigt) / \(woche.geplant) diese Woche" : "")
            Spacer(minLength: 0)
            if let tr = tg?.training, tg?.ausgelassen != true {
                HStack(spacing: 12) {
                    Image(systemName: Trainingsart.symbol(tr.typ))
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(erledigt > 0 ? Color.black : Farbe.text)
                        .frame(width: 46, height: 46)
                        .background(Circle().fill(erledigt > 0 ? Color.white : Farbe.flaeche))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(tr.titel ?? "Training")
                            .font(.system(size: 19, weight: .bold))
                            .foregroundStyle(Farbe.text)
                            .lineLimit(2)
                            .minimumScaleFactor(0.7)
                        Text(trainingDetails(tr))
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(Farbe.leise)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
                Status(text: erledigt > 0 ? "Erledigt" : "Noch offen", an: erledigt > 0)
            } else {
                Text(tg?.ausgelassen == true ? "Heute ausgelassen" : "Ruhetag")
                    .font(.system(size: 24, weight: .bold))
                    .foregroundStyle(Farbe.text)
                if erledigt > 0 {
                    Status(text: "\(erledigt) \(erledigt == 1 ? "Einheit" : "Einheiten") erfasst", an: true)
                } else if let n = t.naechstesTraining {
                    Text("Nächstes Training: \(Zeit.tagName(n.datum, heute: t.datum)) · \(n.training.titel ?? "Training")")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Farbe.leise)
                        .lineLimit(1)
                }
                Spacer(minLength: 0)
            }
        }
    }
}

struct Status: View {
    var text: String
    var an: Bool

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: an ? "checkmark.circle.fill" : "circle")
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(an ? Farbe.gruen : Farbe.leise)
            Text(text).font(.system(size: 12, weight: .semibold)).foregroundStyle(an ? Farbe.text : Farbe.leise)
        }
    }
}

struct TrainingHeuteWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonTrainingHeute", provider: StrivonZeitplan()) { e in
            TrainingHeuteAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.training)
        }
        .configurationDisplayName("Heutiges Training")
        .description("Was heute laut Plan ansteht – oder ob Ruhetag ist.")
        .supportedFamilies([.systemMedium])
    }
}

// MARK: - 4 Trainingswoche (groß)

struct TrainingswocheAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Trainingswoche", "calendar") {
            if !t.hatPlan && t.wochenPlan.erledigt == 0 {
                Hinweis(titel: "Trainingswoche", symbol: "calendar", text: "Noch kein Trainingsplan.", unter: "In STRIVON unter Training erstellen.")
            } else {
                TrainingswocheInhalt(t: t)
            }
        }
    }
}

struct TrainingswocheInhalt: View {
    let t: Tagesstand

    var body: some View {
        let w = t.wochenPlan
        VStack(alignment: .leading, spacing: 8) {
            Kopf(titel: "Trainingswoche", symbol: "calendar", rechts: t.standText)
            HStack(spacing: 22) {
                Kennzahl(wert: w.geplant > 0 ? "\(w.erledigt) / \(w.geplant)" : "\(w.erledigt)", text: "Einheiten", groesse: 22)
                Kennzahl(wert: "\(w.minuten)", einheit: "min", text: "trainiert", groesse: 22)
                Spacer(minLength: 0)
            }
            VStack(spacing: 3) {
                ForEach(t.woche, id: \.self) { d in
                    WochenZeile(t: t, d: d)
                }
            }
            Spacer(minLength: 0)
        }
    }
}

struct WochenZeile: View {
    let t: Tagesstand
    let d: String

    var body: some View {
        let tg = t.tagAm(d)
        let heute = d == t.datum
        let erledigt = t.erledigt(d)
        let tr = tg?.ausgelassen == true ? nil : tg?.training
        HStack(spacing: 10) {
            Text(Zeit.wochentag(d))
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(heute ? Farbe.text : Farbe.leise)
                .frame(width: 26, alignment: .leading)
            Text(tr?.titel ?? (tg?.ausgelassen == true ? "Ausgelassen" : "Ruhetag"))
                .font(.system(size: 13, weight: tr != nil ? .semibold : .regular))
                .foregroundStyle(tr != nil ? Farbe.text : Farbe.leise)
                .lineLimit(1)
            Spacer(minLength: 4)
            if erledigt > 0 {
                Text("\(t.minuten(d)) min").font(.system(size: 12, weight: .medium).monospacedDigit()).foregroundStyle(Farbe.leise)
                Image(systemName: "checkmark.circle.fill").font(.system(size: 15)).foregroundStyle(Farbe.gruen)
            } else if tr != nil {
                if let z = tr?.zeit, !z.isEmpty {
                    Text(z).font(.system(size: 12, weight: .medium).monospacedDigit()).foregroundStyle(Farbe.leise)
                }
                Image(systemName: "circle").font(.system(size: 15)).foregroundStyle(Farbe.leise)
            } else {
                Image(systemName: "minus").font(.system(size: 12)).foregroundStyle(Farbe.spur)
            }
        }
        .padding(.horizontal, 8)
        .frame(height: 27)
        .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(heute ? Farbe.flaeche : Color.clear))
    }
}

struct TrainingswocheWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonTrainingswoche", provider: StrivonZeitplan()) { e in
            TrainingswocheAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.kalender)
        }
        .configurationDisplayName("Trainingswoche")
        .description("Dein Plan von Montag bis Sonntag mit erledigten Einheiten.")
        .supportedFamilies([.systemLarge])
    }
}

// MARK: - 11 Wochenfortschritt (mittel)

struct WochenfortschrittAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Letzte 7 Tage", "chart.bar.fill") {
            WochenfortschrittInhalt(t: t)
        }
    }
}

struct WochenfortschrittInhalt: View {
    let t: Tagesstand

    var body: some View {
        let tage = t.letzteSieben
        let minuten = tage.map { t.minuten($0) }
        let einheiten = tage.map { t.erledigt($0) }.reduce(0, +)
        let summe = minuten.reduce(0, +)
        let maxi = max(1, minuten.max() ?? 1)
        HStack(alignment: .bottom, spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                Kopf(titel: "Letzte 7 Tage", symbol: "chart.bar.fill")
                Spacer(minLength: 0)
                Kennzahl(wert: "\(einheiten)", text: einheiten == 1 ? "Einheit" : "Einheiten", groesse: 24)
                Kennzahl(wert: "\(summe)", einheit: "min", text: "trainiert", groesse: 24)
            }
            .frame(width: 112, alignment: .leading)
            HStack(alignment: .bottom, spacing: 6) {
                ForEach(Array(tage.enumerated()), id: \.offset) { i, d in
                    VStack(spacing: 4) {
                        GeometryReader { g in
                            VStack(spacing: 0) {
                                Spacer(minLength: 0)
                                RoundedRectangle(cornerRadius: 4, style: .continuous)
                                    .fill(d == t.datum ? Color.white : Color.white.opacity(minuten[i] > 0 ? 0.55 : 0.14))
                                    .frame(height: minuten[i] > 0 ? max(6, g.size.height * CGFloat(minuten[i]) / CGFloat(maxi)) : 4)
                            }
                        }
                        Text(Zeit.wochentag(d))
                            .font(.system(size: 10, weight: d == t.datum ? .bold : .medium))
                            .foregroundStyle(d == t.datum ? Farbe.text : Farbe.leise)
                    }
                }
            }
            .frame(maxWidth: .infinity)
        }
    }
}

struct WochenfortschrittWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonWochenfortschritt", provider: StrivonZeitplan()) { e in
            WochenfortschrittAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.fortschritt)
        }
        .configurationDisplayName("Wochenfortschritt")
        .description("Einheiten und Trainingsminuten der letzten 7 Tage.")
        .supportedFamilies([.systemMedium])
    }
}

// MARK: - 7 Serie & Level (mittel)

struct SerieAnsicht: View {
    let t: Tagesstand

    var body: some View {
        Rahmen(t, "Serie & Level", "flame.fill") {
            if !t.gamificationAn {
                Hinweis(titel: "Serie & Level", symbol: "flame.fill", text: "Serie und Level sind ausgeschaltet.", unter: einschaltenText)
            } else if let s = t.daten?.serie {
                SerieInhalt(t: t, s: s)
            } else {
                Hinweis(titel: "Serie & Level", symbol: "flame.fill")
            }
        }
    }
}

struct SerieInhalt: View {
    let t: Tagesstand
    let s: WSerie

    var body: some View {
        let tage = Int(s.tage ?? 0)
        let level = Int(s.level ?? 1)
        let drin = s.xp_im_level ?? 0
        let noetig = max(1, s.xp_bis_naechstes ?? 1)
        let stand = t.istStandTag ? "" : "Stand \(Zeit.tagName(t.daten?.tag ?? "", heute: t.datum))"
        VStack(alignment: .leading, spacing: 8) {
            Kopf(titel: "Serie & Level", symbol: "flame.fill", rechts: stand)
            Spacer(minLength: 0)
            HStack(alignment: .bottom, spacing: 18) {
                VStack(alignment: .leading, spacing: 0) {
                    Text("\(tage)")
                        .font(.system(size: 40, weight: .bold).monospacedDigit())
                        .foregroundStyle(Farbe.text)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text(tage == 1 ? "Tag Serie" : "Tage Serie")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Farbe.leise)
                }
                VStack(alignment: .leading, spacing: 5) {
                    Text("Level \(level)")
                        .font(.system(size: 20, weight: .bold))
                        .foregroundStyle(Farbe.text)
                    Balken(anteil: drin / noetig, farbe: Color.white, hoehe: 7)
                    Text("\(Format.ganz(drin)) / \(Format.ganz(noetig)) XP bis Level \(level + 1)")
                        .font(.system(size: 11, weight: .medium).monospacedDigit())
                        .foregroundStyle(Farbe.leise)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            Spacer(minLength: 0)
        }
    }
}

struct SerieWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StrivonSerie", provider: StrivonZeitplan()) { e in
            SerieAnsicht(t: Tagesstand(e)).widgetRahmen(Ziel.fortschritt)
        }
        .configurationDisplayName("Serie & Level")
        .description("Deine Trainingsserie und dein Level – wenn Serie & Level in STRIVON eingeschaltet sind.")
        .supportedFamilies([.systemMedium])
    }
}
