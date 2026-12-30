import IonGeraet
import IonKern
import UIKit

/// Weiß jederzeit, was Ion gerade tut, auch wenn die Seite schläft, und sagt es Live-Aktivität und schwebendem Fenster.
@MainActor
final class Gespraechswache {
    private(set) var stand = Gespraechsstand()
    /// Lautstärke von Stimme oder Mikrofon, 0 bis 1.
    private(set) var pegel = 0.0
    /// Der Stand hat sich geändert. Wahr: Der Nutzer hat eben „Hey Ion“ gesagt.
    var beiAenderung: [(Bool) -> Void] = []
    private var putzt: Task<Void, Never>?

    init(_ h: Huelle) {
        h.hoere { [weak self] name, d in
            guard let self else { return }
            if name.hasSuffix(".pegel") { self.pegel = d["wert"].alsZahl ?? 0; return }
            let ruf = name == "ohr.ruf"
            if self.stand.nimm(name, d) || ruf { self.sage(ruf) }
        }
        putzt = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(10))
                guard let self else { return }
                if self.stand.raeume() { self.sage(false) }
            }
        }
    }
    private func sage(_ ruf: Bool) { for f in beiAenderung { f(ruf) } }
}
