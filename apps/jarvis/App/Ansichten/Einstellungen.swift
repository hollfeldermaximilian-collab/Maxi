import AVFoundation
import SwiftUI
import JarvisKern

struct Einstellungen: View {
    @Environment(Zentrale.self) private var z
    @Environment(Ablage.self) private var ablage
    @Environment(\.dismiss) private var zu
    @State private var claude = Tresor.lies(.claude)
    @State private var ojSchluessel = Tresor.lies(.openjarvis)
    @State private var modelle: [String] = []
    @State private var ojStand = ""
    @State private var erinnerungen: [Erinnerungen.Eintrag] = []

    var body: some View {
        @Bindable var ablage = ablage
        NavigationStack {
            Form {
                Group {
                Section {
                    Picker("Gehirn", selection: $ablage.gehirn) { ForEach(Gehirnwahl.allCases) { Text($0.titel).tag($0) } }
                    if ablage.gehirn == .automatisch || ablage.gehirn == .claude {
                        SecureField("Claude-Schlüssel (sk-ant-…)", text: $claude).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Link("Schlüssel anlegen", destination: URL(string: "https://platform.claude.com/settings/keys")!)
                    }
                    if ablage.gehirn == .openjarvis { openJarvis }
                } header: { Text("Gehirn") } footer: { Text(erklaerung) }

                Section {
                    Toggle("Antworten vorlesen", isOn: $ablage.vorlesen)
                    Picker("Stimme", selection: $ablage.stimme) {
                        Text("Beste vorhandene").tag("")
                        ForEach(Stimme.stimmen(), id: \.identifier) { Text(Self.name($0)).tag($0.identifier) }
                    }
                    HStack {
                        Text("Tempo")
                        Slider(value: $ablage.tempo, in: 0.4...0.6)
                    }
                    Button("Hörprobe") { z.hoerprobe() }
                } header: { Text("Stimme") } footer: {
                    Text("Deutlich bessere Stimmen lädt iOS kostenlos: Einstellungen › Bedienungshilfen › Gesprochene Inhalte › Stimmen › Deutsch.")
                }

                Section {
                    Toggle("Weiter zuhören, wenn Jarvis im Hintergrund ist", isOn: $ablage.imHintergrund)
                } header: { Text("Zuhören") } footer: {
                    Text("Gilt für das Ohr-Symbol. Die Erkennung läuft dabei auf dem iPhone; oben erscheint der orange Punkt. Es braucht spürbar Akku.")
                }

                Section("Freigaben") { Freigaben() }

                Section("Anrede") {
                    TextField("Sir", text: $ablage.anrede)
                    TextField("Ihr Name (freiwillig)", text: $ablage.name).textContentType(.givenName)
                }

                if !erinnerungen.isEmpty {
                    Section("Offene Erinnerungen") {
                        ForEach(erinnerungen) { e in
                            VStack(alignment: .leading) { Text(e.text); Text(Zeit.nah(e.zeit)).font(.footnote).foregroundStyle(Farbe.leise) }
                        }
                        .onDelete { $0.forEach { Erinnerungen.loesche(erinnerungen[$0].id) }; erinnerungen.remove(atOffsets: $0) }
                    }
                }

                Section {
                    if ablage.gedaechtnis.isEmpty { Text("Noch leer. Sagen Sie „Merk dir, dass …“.").foregroundStyle(Farbe.leise) }
                    ForEach(ablage.gedaechtnis, id: \.self) { Text($0) }
                        .onDelete { $0.sorted(by: >).forEach { _ = ablage.vergiss($0) } }
                    ForEach(ablage.spitznamen.keys.sorted(), id: \.self) { s in
                        LabeledContent("„\(s)“", value: "Kontakt gemerkt")
                            .swipeActions { Button("Löschen", role: .destructive) { ablage.merkeSpitzname(s, nil) } }
                    }
                } header: { Text("Gedächtnis") } footer: { Text("Liegt nur auf diesem iPhone. Zum Löschen nach links wischen.") }

                Section {
                    Text("Eigenständige App nach dem Vorbild von OpenJarvis (Stanford, Apache-2.0). Kein Produkt von Marvel, Disney oder Apple. Wetter: Open-Meteo.com (CC BY 4.0).")
                        .font(.footnote).foregroundStyle(Farbe.leise)
                }
                }
                .listRowBackground(Farbe.flaeche.opacity(0.75))
            }
            .scrollContentBackground(.hidden).background(Hintergrund())
            .navigationTitle("Einstellungen").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { zu() } } }
            .task { erinnerungen = await Erinnerungen.offene() }
            .onDisappear {
                Tresor.setze(.claude, claude)
                Tresor.setze(.openjarvis, ojSchluessel)
                z.neuesGehirn()
            }
        }
    }

    private var erklaerung: String {
        switch ablage.gehirn {
        case .automatisch: return "Mit Schlüssel antwortet Claude, sonst das iPhone selbst. \(AufDemGeraet.stand)"
        case .claude: return "Ihre Fragen gehen an Anthropic und werden dort bis zu 30 Tage aufbewahrt. Abgerechnet wird nach Nutzung über Ihren Schlüssel."
        case .iphone: return AufDemGeraet.stand
        case .openjarvis: return "Ihr eigener Rechner mit OpenJarvis denkt, das iPhone handelt. Im Heimnetz etwa http://mein-mac.local:8000, unterwegs nur über https oder Tailscale."
        }
    }

    @ViewBuilder
    private var openJarvis: some View {
        @Bindable var ablage = ablage
        TextField("http://mein-mac.local:8000", text: $ablage.openJarvisAdresse).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
        SecureField("Schlüssel (OPENJARVIS_API_KEY)", text: $ojSchluessel).textInputAutocapitalization(.never).autocorrectionDisabled()
        Button("Verbindung prüfen") { Task { await pruefeOpenJarvis() } }
        if !modelle.isEmpty {
            Picker("Modell", selection: $ablage.openJarvisModell) { ForEach(modelle, id: \.self) { Text($0).tag($0) } }
        } else {
            // Cloud-Modelle führt OpenJarvis nicht in seiner Liste.
            TextField("Modell, etwa qwen3 oder claude-opus-5-6", text: $ablage.openJarvisModell).textInputAutocapitalization(.never).autocorrectionDisabled()
        }
        if !ojStand.isEmpty { Text(ojStand).font(.footnote).foregroundStyle(Farbe.leise) }
    }

    private func pruefeOpenJarvis() async {
        guard let u = OpenJarvisGehirn.pruefeAdresse(ablage.openJarvisAdresse) else {
            ojStand = "Diese Adresse geht nicht. Im Heimnetz genügt http, sonst muss es https sein."
            return
        }
        ojStand = "Ich klopfe an …"
        do {
            modelle = try await OpenJarvisGehirn(adresse: u, schluessel: ojSchluessel, modell: "").modelle()
            if let erstes = modelle.first, !modelle.contains(ablage.openJarvisModell) { ablage.openJarvisModell = erstes }
            ojStand = modelle.isEmpty ? "Verbunden. Lokale Modelle sind dort keine geladen; bitte tragen Sie das Modell von Hand ein." : "Verbunden. \(modelle.count) Modelle verfügbar."
        } catch { ojStand = (error as? JarvisFehler)?.satz ?? "Keine Verbindung." }
    }

    private static func name(_ s: AVSpeechSynthesisVoice) -> String {
        s.name + (s.quality == .premium ? " (Premium)" : s.quality == .enhanced ? " (erweitert)" : "")
    }
}
