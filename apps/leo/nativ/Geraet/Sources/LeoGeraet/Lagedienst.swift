import AppKit
import LeoKern

/// Sagt der Seite, ob gerade etwas im Vollbild läuft, ein fremdes Programm das Mikrofon benutzt oder der Mac Strom sparen soll: `lage.stand`, bei jeder Änderung `lage.neu`.
/// Welches Programm es ist, sagt er nicht. Ob die Kamera läuft, bleibt offen: macOS sagt nicht, für wen.
@MainActor
public final class Lagedienst {
    private var takt: Task<Void, Never>?
    private var zuletzt: Lage?

    init(_ h: Huelle) {
        h.biete("lage.stand") { _ in await Self.jetzt().wert }
        takt = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(4))
                let n = await Self.jetzt()
                guard let self else { return }
                if n != self.zuletzt {
                    self.zuletzt = n
                    h.melde("lage.neu", n.wert)
                }
            }
        }
    }

    private static func jetzt() async -> Lage {
        // Das Tonsystem antwortet manchmal erst nach Sekunden. Die Oberfläche wartet darauf nicht.
        let mikrofon = await Task.detached(priority: .utility) { Tongeraete.antwortet ? Tagdienst.fremdesMikrofon : nil }.value
        let zeigt = NSApp.currentSystemPresentationOptions
        let randlos = zeigt.contains(.fullScreen) || zeigt.contains(.hideMenuBar)
        var l = Lage.aus(randlos: randlos, selbst: NSWorkspace.shared.frontmostApplication == .current, mikrofon: mikrofon)
        l.akku = Systemdienst.akku()?.amNetz == false
        l.sparsam = ProcessInfo.processInfo.isLowPowerModeEnabled
        return l
    }
}
