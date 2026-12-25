import ReplayKit
import SwiftUI

/// Startet und beendet die Bildschirmübertragung. Apple verlangt dafür seine eigene Taste; sie liegt unsichtbar über unserer.
struct BildschirmTaste: View {
    let an: Bool

    var body: some View {
        Rundtaste(symbol: an ? "rectangle.on.rectangle.circle.fill" : "rectangle.on.rectangle", an: an)
            .overlay(Waehler().frame(width: 52, height: 52))
            .accessibilityElement(children: .contain)
    }

    private struct Waehler: UIViewRepresentable {
        func makeUIView(context: Context) -> RPSystemBroadcastPickerView {
            let v = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 52, height: 52))
            v.preferredExtension = (Bundle.main.bundleIdentifier ?? "") + ".bildschirm"
            v.showsMicrophoneButton = false
            v.backgroundColor = .clear
            for case let b as UIButton in v.subviews {
                b.setImage(nil, for: .normal)
                b.setImage(nil, for: .highlighted)
                b.accessibilityLabel = "Bildschirm für Jarvis freigeben oder beenden"
            }
            return v
        }
        func updateUIView(_ v: RPSystemBroadcastPickerView, context: Context) {}
    }
}
