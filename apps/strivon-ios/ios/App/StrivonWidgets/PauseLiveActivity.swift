import ActivityKit
import SwiftUI
import WidgetKit

/// Live Activity „Pause“: Countdown, nächste Übung und Satz – auf dem Sperrbildschirm und in der Dynamic Island.
/// Der Countdown zählt das System selbst herunter (Text(timerInterval:)), die App muss dafür nicht laufen.
@available(iOS 16.1, *)
struct PauseLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: StrivonPauseAttribute.self) { kontext in
            PauseSperrAnsicht(zustand: kontext.state, titel: kontext.attributes.titel, vorbei: PauseZeit.vorbei(kontext))
                .activityBackgroundTint(Farbe.grund.opacity(0.9))
                .activitySystemActionForegroundColor(Farbe.gruen)
                .widgetURL(URL(string: "strivon://oeffnen/session"))
        } dynamicIsland: { kontext in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label("Pause", systemImage: "timer")
                        .font(.caption.weight(.semibold))
                        .foregroundColor(Farbe.gruen)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    PauseCountdown(zustand: kontext.state, vorbei: PauseZeit.vorbei(kontext))
                        .font(.title2.weight(.bold).monospacedDigit())
                        .frame(maxWidth: 90, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(kontext.state.uebung).font(.headline).lineLimit(1)
                        HStack {
                            if !kontext.state.satz.isEmpty { Text(kontext.state.satz) }
                            if !kontext.state.naechste.isEmpty { Text("· danach \(kontext.state.naechste)").lineLimit(1) }
                        }
                        .font(.caption)
                        .foregroundColor(.secondary)
                        PauseBalken(zustand: kontext.state)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } compactLeading: {
                Image(systemName: "timer").foregroundColor(Farbe.gruen)
            } compactTrailing: {
                PauseCountdown(zustand: kontext.state, vorbei: PauseZeit.vorbei(kontext))
                    .monospacedDigit()
                    .frame(maxWidth: 46)
                    .foregroundColor(Farbe.gruen)
            } minimal: {
                Image(systemName: "timer").foregroundColor(Farbe.gruen)
            }
            .widgetURL(URL(string: "strivon://oeffnen/session"))
        }
    }
}

@available(iOS 16.1, *)
enum PauseZeit {
    /// Zeitspanne für Countdown und Balken; nie rückwärts (ein umgekehrter Bereich würde abstürzen).
    static func spanne(_ z: StrivonPauseAttribute.ContentState) -> ClosedRange<Date> {
        let start = z.ende.addingTimeInterval(-Double(max(1, z.gesamt)))
        return min(start, z.ende)...z.ende
    }
    static func vorbei(_ kontext: ActivityViewContext<StrivonPauseAttribute>) -> Bool {
        if #available(iOS 16.2, *), kontext.isStale { return true }
        return kontext.state.ende <= Date()
    }
}

@available(iOS 16.1, *)
struct PauseCountdown: View {
    let zustand: StrivonPauseAttribute.ContentState
    let vorbei: Bool
    var body: some View {
        if vorbei {
            Text("Los!")
        } else {
            Text(timerInterval: Date()...max(Date(), zustand.ende), countsDown: true)
                .multilineTextAlignment(.trailing)
        }
    }
}

@available(iOS 16.1, *)
struct PauseBalken: View {
    let zustand: StrivonPauseAttribute.ContentState
    var body: some View {
        ProgressView(timerInterval: PauseZeit.spanne(zustand), countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
            .tint(Farbe.gruen)
    }
}

@available(iOS 16.1, *)
struct PauseSperrAnsicht: View {
    let zustand: StrivonPauseAttribute.ContentState
    let titel: String
    let vorbei: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Label(vorbei ? "Pause vorbei" : "Pause", systemImage: "timer")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(Farbe.gruen)
                Spacer()
                Text(titel).font(.caption).foregroundColor(Farbe.leise).lineLimit(1)
            }
            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(vorbei ? "Weiter mit" : "Als Nächstes").font(.caption2).foregroundColor(Farbe.leise)
                    Text(zustand.uebung).font(.headline).foregroundColor(Farbe.text).lineLimit(1)
                    if !zustand.satz.isEmpty { Text(zustand.satz).font(.subheadline).foregroundColor(Farbe.text.opacity(0.85)) }
                    if !zustand.naechste.isEmpty { Text("Danach: \(zustand.naechste)").font(.caption).foregroundColor(Farbe.leise).lineLimit(1) }
                }
                Spacer(minLength: 8)
                PauseCountdown(zustand: zustand, vorbei: vorbei)
                    .font(.system(size: 40, weight: .bold).monospacedDigit())
                    .foregroundColor(Farbe.text)
                    .frame(maxWidth: 130, alignment: .trailing)
            }
            if !vorbei { PauseBalken(zustand: zustand) }
        }
        .padding(16)
    }
}
