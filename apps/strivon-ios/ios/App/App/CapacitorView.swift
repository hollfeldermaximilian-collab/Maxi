import SwiftUI
import WebKit
import Capacitor

/// Bridge mit dem eigenen STRIVON-Plugin (Apple Health, Anmeldung, Tresor, Einmal-Fotos).
class StrivonBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StrivonNativePlugin())
        bridge?.registerPluginInstance(StrivonErinnerungenPlugin())
        bridge?.registerPluginInstance(StrivonSiriPlugin()) // Siri-Kurzbefehle (SiriKurzbefehle.swift)
        // Kein Zurückwischen in der WebView: die App hat ihre eigene Navigation
        webView?.allowsBackForwardNavigationGestures = false
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        StrivonBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
