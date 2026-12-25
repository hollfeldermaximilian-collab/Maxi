import SwiftUI

@main
struct JarvisApp: App {
    @State private var zentrale = Zentrale.eine
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            Hauptansicht()
                .environment(zentrale)
                .environment(zentrale.ablage)
                .preferredColorScheme(.dark)
                .tint(Farbe.gold)
                .task { await zentrale.wacheUeberBildschirm() }
                .onChange(of: phase) { _, neu in zentrale.phase(neu) }
        }
    }
}
