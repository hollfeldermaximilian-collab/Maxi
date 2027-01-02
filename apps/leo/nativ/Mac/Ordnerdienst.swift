import Foundation
import LeoGeraet
import LeoKern

/// Sagt der Seite Bescheid, wenn in einem genannten Ordner eine fertige Datei dazukommt. Sieht nur Namen und Größe, nur in den Ordnern, um die der Nutzer gebeten hat, nie in deren Unterordnern.
@MainActor
final class Ordnerdienst {
    private struct Wache { let ort: String, pfad: String; var blick = Ordnerblick() }
    private var wachen: [Wache] = [], takt: Task<Void, Never>?

    init(_ h: Huelle) {
        let zuhause = NSHomeDirectory()
        // Die ganze Liste auf einmal: Was nicht mehr darin steht, wird nicht mehr angesehen.
        h.biete("ordner.wache") { [self] a in
            var neu: [Wache] = [], l: [Wert] = []
            for ort in a["orte"].elemente.prefix(6).compactMap(\.alsText) {
                let pfad = try await Bediendienst.ziel(ort, zuhause: zuhause)
                var w = wachen.first { $0.ort == ort && $0.pfad == pfad }
                let alle = try await Self.inhalt(pfad)
                if w == nil { w = Wache(ort: ort, pfad: pfad); _ = w?.blick.sieh(alle) }
                if let w { neu.append(w) }
                l.append(["ort": .text(ort), "name": .text((pfad as NSString).lastPathComponent), "laufend": .zahl(Double(alle.filter { Ordnerblick.unfertig($0.name) }.count))])
            }
            wachen = neu
            takt?.cancel()
            takt = neu.isEmpty ? nil : Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(3))
                    guard !Task.isCancelled, let self else { return }
                    await self.sieh(h)
                }
            }
            return ["orte": .liste(l)]
        }
    }

    /// Auch Pakete, an denen Safari noch lädt: Sie zählen nur als „läuft noch“. Andere Ordner meldet er nicht.
    nonisolated private static func inhalt(_ pfad: String) async throws -> [Ordnerblick.Datei] {
        try await Bediendienst.abseits {
            let l = try FileManager.default.contentsOfDirectory(at: URL(filePath: pfad), includingPropertiesForKeys: [.isRegularFileKey, .fileSizeKey], options: .skipsHiddenFiles)
            return l.compactMap { u in
                let w = try? u.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]), n = u.lastPathComponent
                return w?.isRegularFile == true || Ordnerblick.unfertig(n) ? .init(n, w?.fileSize ?? 0) : nil
            }
        }
    }

    private func sieh(_ h: Huelle) async {
        for w in wachen {
            // Stick abgezogen, Ordner umbenannt: beim nächsten Mal wieder.
            guard let alle = try? await Self.inhalt(w.pfad), let i = wachen.firstIndex(where: { $0.ort == w.ort && $0.pfad == w.pfad }) else { continue }
            let neu = wachen[i].blick.sieh(alle)
            guard !neu.isEmpty else { continue }
            let dateien: [Wert] = neu.prefix(20).map { ["name": .text($0.name), "groesse": .zahl(Double($0.groesse))] }
            h.melde("ordner.neu", ["ort": .text(w.ort), "name": .text((w.pfad as NSString).lastPathComponent), "zahl": .zahl(Double(neu.count)), "dateien": .liste(dateien)])
        }
    }
}
