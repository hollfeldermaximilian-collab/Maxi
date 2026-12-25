import AVFoundation
import Contacts
import EventKit
import Speech
import SwiftUI
import UserNotifications

/// Die Freigaben an einer Stelle. Nichts ist Pflicht; Fehlendes fragt Jarvis später, wenn er es braucht.
struct Freigaben: View {
    @Environment(\.scenePhase) private var phase
    @State private var stand: [Art: Urteil] = [:]

    private enum Urteil { case offen, erlaubt, verweigert }

    enum Art: String, CaseIterable, Identifiable {
        case mikrofon, kontakte, health, kalender, mitteilungen
        var id: String { rawValue }
        var titel: String { ["mikrofon": "Mikrofon und Sprache", "kontakte": "Kontakte", "health": "Apple Health", "kalender": "Kalender", "mitteilungen": "Mitteilungen"][rawValue]! }
        var zweck: String {
            ["mikrofon": "Damit ich Sie höre, wenn Sie es wünschen", "kontakte": "Für „Ruf Papa an“ und Nachrichten", "health": "Schritte, Schlaf, Puls, Trainings",
             "kalender": "Termine nennen und eintragen", "mitteilungen": "Für Erinnerungen und Timer"][rawValue]!
        }
        var symbol: String { ["mikrofon": "mic", "kontakte": "person.crop.circle", "health": "heart", "kalender": "calendar", "mitteilungen": "bell"][rawValue]! }
    }

    var body: some View {
        ForEach(Art.allCases) { a in
            HStack(spacing: 14) {
                Image(systemName: a.symbol).font(.title3).foregroundStyle(Farbe.gold).frame(width: 28)
                VStack(alignment: .leading, spacing: 2) {
                    Text(a.titel)
                    Text(a.zweck).font(.footnote).foregroundStyle(Farbe.leise)
                }
                Spacer(minLength: 8)
                taste(a)
            }
            .padding(.vertical, 4)
        }
        .task(id: phase) { await pruefe() }
    }

    @ViewBuilder
    private func taste(_ a: Art) -> some View {
        switch stand[a] ?? .offen {
        case .erlaubt: Image(systemName: "checkmark").foregroundStyle(Farbe.gold).accessibilityLabel("Erlaubt")
        case .verweigert:
            Button("Öffnen") { UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!) }.buttonStyle(.bordered)
        case .offen:
            Button("Erlauben") { Task { await erlaube(a) } }.buttonStyle(.bordered)
        }
    }

    private func erlaube(_ a: Art) async {
        switch a {
        case .mikrofon: _ = await Ohr.erlaubnis()
        case .kontakte: _ = await Kontaktbuch.erlaubt()
        case .kalender: _ = await Kalender().erlaubt()
        case .mitteilungen: _ = await Erinnerungen.erlaubt()
        case .health:
            // Ob Lesen erlaubt wurde, verrät Apple nicht. Gefragt wurde, das genügt hier.
            if (try? await Health().erlaubnis()) != nil { UserDefaults.standard.set(true, forKey: "healthGefragt") }
        }
        await pruefe()
    }

    private func pruefe() async {
        func urteil(_ offen: Bool, _ ja: Bool) -> Urteil { offen ? .offen : ja ? .erlaubt : .verweigert }
        let mikro = AVAudioApplication.shared.recordPermission, sprache = SFSpeechRecognizer.authorizationStatus()
        stand[.mikrofon] = urteil(mikro == .undetermined || sprache == .notDetermined, mikro == .granted && sprache == .authorized)
        let k = CNContactStore.authorizationStatus(for: .contacts)
        stand[.kontakte] = urteil(k == .notDetermined, k != .denied && k != .restricted)
        let t = EKEventStore.authorizationStatus(for: .event)
        stand[.kalender] = urteil(t == .notDetermined || t == .writeOnly, t == .fullAccess)
        let m = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        stand[.mitteilungen] = urteil(m == .notDetermined, m != .denied)
        stand[.health] = UserDefaults.standard.bool(forKey: "healthGefragt") ? .erlaubt : .offen
    }
}

struct Einrichtung: View {
    @Environment(Zentrale.self) private var z
    @Environment(Ablage.self) private var ablage
    @Environment(\.dismiss) private var zu
    @State private var schluessel = ""

    var body: some View {
        NavigationStack {
            Form {
                Group {
                Section {
                    Text("Guten Tag. Bevor ich Ihnen zur Hand gehe, bräuchte ich Ihre Erlaubnis. Jede einzelne ist freiwillig und lässt sich zurücknehmen.")
                        .listRowBackground(Color.clear).listRowInsets(.init(top: 4, leading: 4, bottom: 4, trailing: 4))
                }
                Section { Freigaben() }
                Section {
                    SecureField("sk-ant-…", text: $schluessel).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Link("Schlüssel in der Claude Console anlegen", destination: URL(string: "https://platform.claude.com/settings/keys")!)
                } header: { Text("Claude-Schlüssel (freiwillig)") } footer: {
                    Text("Mit Schlüssel denkt Claude für mich, das kostet je nach Nutzung. Ohne: \(AufDemGeraet.stand)")
                }
                }
                .listRowBackground(Farbe.flaeche.opacity(0.75))
            }
            .scrollContentBackground(.hidden).background(Hintergrund())
            .navigationTitle("Zu Ihren Diensten")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Fertig") {
                        if !schluessel.isEmpty { Tresor.setze(.claude, schluessel) }
                        ablage.eingerichtet = true
                        z.neuesGehirn()
                        zu()
                    }
                }
            }
        }
        .interactiveDismissDisabled()
    }
}
