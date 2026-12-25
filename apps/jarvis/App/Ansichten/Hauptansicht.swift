import SwiftUI

struct Hauptansicht: View {
    @Environment(Zentrale.self) private var z
    @Environment(Ablage.self) private var ablage
    @State private var einstellungen = false
    @State private var einrichtung = false
    @State private var tippen = false
    @State private var eingabe = ""
    @FocusState private var imFeld: Bool

    private var leer: Bool { ablage.zeilen.isEmpty }

    var body: some View {
        ZStack {
            Hintergrund()
            VStack(spacing: 0) {
                kopf
                Kugel(zustand: z.zustand, pegel: { z.pegel })
                    .frame(height: imFeld ? 90 : leer ? 300 : 190)
                    .padding(.top, leer ? 24 : 4)
                    .onTapGesture { z.taste() }
                zustandszeile
                if leer { vorschlaege } else { Verlauf() }
                if tippen { textfeld }
                leiste
            }
            .animation(.smooth(duration: 0.3), value: imFeld)
            .animation(.smooth(duration: 0.3), value: leer)
        }
        .foregroundStyle(Farbe.elfenbein)
        .sheet(isPresented: $einstellungen) { Einstellungen() }
        .sheet(isPresented: $einrichtung) { Einrichtung() }
        .onAppear {
            if !ablage.eingerichtet { einrichtung = true }
            #if DEBUG
            // Für die Probefahrt im Simulator (scripts/ios.sh): `-probefrage "…"`, `-probeblatt einstellungen`
            if let f = UserDefaults.standard.string(forKey: "probefrage") { z.frage(f) }
            if UserDefaults.standard.string(forKey: "probeblatt") == "einstellungen" { einstellungen = true }
            #endif
        }
    }

    private var kopf: some View {
        HStack(alignment: .firstTextBaseline) {
            Text("Jarvis").font(.system(size: 22, weight: .semibold)).fontWidth(.expanded)
            Text(z.gehirnName).font(.footnote).foregroundStyle(Farbe.leise)
            Spacer()
            Button { einstellungen = true } label: {
                Image(systemName: "gearshape").font(.system(size: 20)).frame(width: 44, height: 44)
            }
            .foregroundStyle(Farbe.leise)
            .accessibilityLabel("Einstellungen")
        }
        .padding(.leading, 20).padding(.trailing, 8)
    }

    private var zustandszeile: some View {
        Text(zustandstext)
            .font(.callout)
            .foregroundStyle(z.mitlesen.isEmpty ? Farbe.leise : Farbe.eis)
            .multilineTextAlignment(.center)
            .lineLimit(3, reservesSpace: false)
            .frame(maxWidth: .infinity, minHeight: 24)
            .padding(.horizontal, 28).padding(.vertical, 10)
            .contentTransition(.opacity)
    }

    private var zustandstext: String {
        if !z.mitlesen.isEmpty { return z.mitlesen }
        switch z.zustand {
        case .hoert: return "Ich höre."
        case .denkt: return z.taetigkeit.isEmpty ? "Einen Moment." : z.taetigkeit
        case .spricht: return "Antippen unterbricht mich."
        case .ruhe: return z.dauerhaft ? "Sagen Sie „Jarvis“, wenn Sie mich brauchen." : leer ? "Zu Ihren Diensten." : ""
        }
    }

    private var vorschlaege: some View {
        VStack(spacing: 10) {
            ForEach(["Lagebericht", "Ruf Papa an", "Wie habe ich geschlafen?"], id: \.self) { t in
                Button { z.frage(t) } label: {
                    Text(t).font(.body).frame(maxWidth: .infinity, minHeight: 48)
                        .background(Farbe.flaeche.opacity(0.7), in: RoundedRectangle(cornerRadius: 14))
                }
            }
        }
        .padding(.horizontal, 28).padding(.top, 8)
        .frame(maxHeight: .infinity, alignment: .top)
    }

    private var textfeld: some View {
        HStack(spacing: 10) {
            TextField("Nachricht an Jarvis", text: $eingabe, axis: .vertical)
                .lineLimit(1...4)
                .focused($imFeld)
                .submitLabel(.send)
                .onSubmit(sende)
                .padding(.horizontal, 16).padding(.vertical, 12)
                .background(Farbe.flaeche, in: RoundedRectangle(cornerRadius: 22))
            Button(action: sende) { Rundtaste(symbol: "arrow.up", groesse: 44, an: true) }
                .disabled(eingabe.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .accessibilityLabel("Senden")
        }
        .padding(.horizontal, 16).padding(.top, 8)
    }

    private func sende() {
        let t = eingabe
        eingabe = ""
        z.frage(t)
    }

    private var leiste: some View {
        HStack {
            BildschirmTaste(an: z.bildschirmFrei)
            Spacer()
            Button { z.setzeDauerhaft(!z.dauerhaft) } label: { Rundtaste(symbol: z.dauerhaft ? "ear.fill" : "ear", an: z.dauerhaft) }
                .accessibilityLabel(z.dauerhaft ? "Dauerhaftes Zuhören beenden" : "Auf „Jarvis“ hören")
            Spacer()
            Button { z.taste() } label: { Rundtaste(symbol: z.zustand == .ruhe ? "mic.fill" : "stop.fill", groesse: 76, an: true) }
                .accessibilityLabel(z.zustand == .ruhe ? "Sprechen" : "Anhalten")
                .sensoryFeedback(.impact(weight: .light), trigger: z.zustand == .hoert)
            Spacer()
            Button {
                tippen.toggle()
                imFeld = tippen
            } label: { Rundtaste(symbol: tippen ? "keyboard.chevron.compact.down" : "keyboard") }
                .accessibilityLabel(tippen ? "Tastatur schließen" : "Schreiben")
            Spacer()
            Button { z.stopp(); ablage.leereVerlauf(); z.neuesGehirn() } label: { Rundtaste(symbol: "square.and.pencil") }
                .accessibilityLabel("Neues Gespräch")
                .disabled(leer)
                .opacity(leer ? 0.4 : 1)
        }
        .padding(.horizontal, 20).padding(.top, 14).padding(.bottom, 8)
    }
}

private struct Verlauf: View {
    @Environment(Ablage.self) private var ablage
    @Environment(Zentrale.self) private var z

    var body: some View {
        ScrollViewReader { rolle in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    ForEach(ablage.zeilen.suffix(60)) { zeile in
                        if !zeile.text.isEmpty { Zeile(zeile: zeile).id(zeile.id) }
                    }
                    Color.clear.frame(height: 1).id("ende")
                }
                .padding(.horizontal, 20).padding(.vertical, 8)
            }
            .scrollDismissesKeyboard(.interactively)
            .onAppear { rolle.scrollTo("ende", anchor: .bottom) }
            .onChange(of: ablage.zeilen.last?.text) { rolle.scrollTo("ende", anchor: .bottom) }
            .onChange(of: ablage.zeilen.count) { withAnimation { rolle.scrollTo("ende", anchor: .bottom) } }
        }
    }
}

private struct Zeile: View {
    let zeile: Ablage.Zeile

    var body: some View {
        switch zeile.wer {
        case .nutzer:
            Text(zeile.text).font(.callout).foregroundStyle(Farbe.leise)
                .padding(.horizontal, 14).padding(.vertical, 9)
                .background(Farbe.flaeche.opacity(0.7), in: RoundedRectangle(cornerRadius: 16))
                .frame(maxWidth: .infinity, alignment: .trailing)
                .padding(.leading, 48)
        case .jarvis:
            Text(zeile.text).font(.title3).lineSpacing(3).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
        case .hinweis:
            Label(zeile.text, systemImage: "info.circle").font(.footnote).foregroundStyle(Farbe.gold)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
