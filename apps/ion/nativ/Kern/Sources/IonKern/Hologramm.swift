import Foundation

/// Ions Gestalt aus leuchtenden Punkten, ganz ohne Grafikkern gerechnet: Im Hintergrund darf eine iPhone-App den nicht benutzen,
/// das schwebende Fenster braucht aber auch dann Bilder. Aufbau wie in der Seite: Hülle, wenige Punkte darunter, heller Kern, etwas Staub.
public struct Hologramm: Sendable {
    public struct Art: Equatable, Sendable {
        var farbe: (Float, Float, Float), kern: Float, tempo: Float, atem: Float
        public static func == (a: Art, b: Art) -> Bool { a.farbe == b.farbe && a.kern == b.kern && a.tempo == b.tempo && a.atem == b.atem }
        public static func fuer(_ l: Gespraechsstand.Lage) -> Art {
            switch l {
            case .bereit: return Art(farbe: (0.28, 0.66, 1), kern: 0.75, tempo: 0.22, atem: 0.012)
            case .hoert: return Art(farbe: (0.36, 0.8, 1), kern: 1, tempo: 0.34, atem: 0.02)
            case .denkt: return Art(farbe: (0.42, 0.62, 1), kern: 0.9, tempo: 1.05, atem: 0.03)
            case .spricht: return Art(farbe: (0.38, 0.78, 1), kern: 1.1, tempo: 0.4, atem: 0.02)
            case .stumm, .zu: return Art(farbe: (0.42, 0.5, 0.62), kern: 0.3, tempo: 0.08, atem: 0.006)
            }
        }
        static func misch(_ a: Art, _ b: Art, _ t: Float) -> Art {
            func m(_ x: Float, _ y: Float) -> Float { x + (y - x) * t }
            return Art(farbe: (m(a.farbe.0, b.farbe.0), m(a.farbe.1, b.farbe.1), m(a.farbe.2, b.farbe.2)), kern: m(a.kern, b.kern), tempo: m(a.tempo, b.tempo), atem: m(a.atem, b.atem))
        }
    }
    private struct Punkt { var x: Float, y: Float, z: Float, helle: Float, dick: Float, takt: Float }

    private let punkte: [Punkt]
    private var art = Art.fuer(.zu), dreh: Float = 0, zeit: Float = 0, laut: Float = 0

    public init(punkte n: Int = 900) {
        punkte = (0..<n).map { i in
            func zufall(_ k: Double) -> Float { let x = sin(Double(i) * 12.9898 + k * 78.233) * 43758.5453; return Float(x - x.rounded(.down)) }
            let u = Float((Double(i) * 0.7548776662).truncatingRemainder(dividingBy: 1)), v = Float((Double(i) * 0.5698402910).truncatingRemainder(dividingBy: 1))
            let z = 1 - 2 * u, q = (1 - z * z).squareRoot(), w = v * 2 * .pi, k = zufall(1), s = zufall(2), g = zufall(3)
            let r: Float = k < 0.62 ? 1 + (g - 0.5) * 0.03 : k < 0.76 ? 0.8 + 0.18 * g : k < 0.91 ? 0.05 + 0.36 * pow(g, 1.6) : 1.08 + 0.62 * g * g
            let h: Float = k < 0.62 ? 0.5 + 0.5 * s : k < 0.76 ? 0.34 : k < 0.91 ? 0.95 - 0.8 * g : 0.3 - 0.22 * g
            return Punkt(x: q * cos(w) * r, y: z * r, z: q * sin(w) * r, helle: h, dick: k > 0.76 && k < 0.91 ? 1.7 : s > 0.93 ? 1.5 : 1, takt: zufall(4) * 2 * .pi)
        }
    }

    /// Ein Schritt weiter. Farben und Tempo gehen weich ineinander über.
    /// - Parameter pegel: Lautstärke der Stimme oder des Mikrofons, 0 bis 1.
    public mutating func geh(_ dt: Double, _ l: Gespraechsstand.Lage, pegel: Double) {
        let d = Float(min(0.5, max(0, dt)))
        art = .misch(art, .fuer(l), 1 - exp(-d * 3.4))
        let p = Float(min(1, max(0, pegel)))
        laut += (p - laut) * (1 - exp(-d * (p > laut ? 18 : 5)))
        dreh = (dreh + d * art.tempo).truncatingRemainder(dividingBy: 2 * .pi)
        zeit = (zeit + d).truncatingRemainder(dividingBy: 1000)
    }

    /// Malt ein Bild in einen Speicher mit vier Bytes je Bildpunkt (Blau, Grün, Rot, Deckung), auf den dunklen Grund der App.
    /// - Parameters:
    ///   - hoch: Höhe des Bildes. Der Ball sitzt im oberen Quadrat `breit` × `breit`, darunter bleibt Platz für Schrift.
    ///   - zeile: Bytes je Zeile
    public func male(_ ziel: UnsafeMutableRawBufferPointer, breit: Int, hoch: Int, zeile: Int) {
        precondition(ziel.count >= zeile * hoch && zeile >= breit * 4)
        var licht = [Float](repeating: 0, count: breit * hoch)
        let b = Float(breit), mx = b / 2, my = Float(min(breit, hoch)) / 2, r0 = b * 0.33, sd = sin(dreh), cd = cos(dreh), neig: Float = 0.34, sn = sin(neig), cn = cos(neig)
        let r = r0 * (1 + art.atem * sin(zeit * 1.7) + 0.1 * laut)
        licht.withUnsafeMutableBufferPointer { L in
            for p in punkte {
                let x = p.x * cd + p.z * sd, z1 = p.z * cd - p.x * sd, y = p.y * cn - z1 * sn, z = p.y * sn + z1 * cn
                let tief = 2.9 / (2.9 - z), px = mx + x * r * tief, py = my - y * r * tief
                let flimmern = 0.86 + 0.14 * sin(zeit * 2.3 + p.takt), h = p.helle * (0.42 + 0.58 * (z + 1.7) / 3.4) * flimmern * (0.8 + 0.5 * laut)
                let w = max(0.8, b / 420 * p.dick * tief), reich = Int((w * 2.4).rounded(.up))
                let cx = Int(px.rounded()), cy = Int(py.rounded())
                guard cx - reich >= 0, cy - reich >= 0, cx + reich < breit, cy + reich < hoch else { continue }
                for j in -reich...reich {
                    for i in -reich...reich {
                        let dx = Float(cx + i) - px, dy = Float(cy + j) - py
                        L[(cy + j) * breit + cx + i] += h * exp(-(dx * dx + dy * dy) / (w * w))
                    }
                }
            }
        }
        let heiss = r0 * (0.3 + 0.12 * laut), schein = r0 * 1.7, k = art.kern * (0.92 + 0.08 * sin(zeit * 2.1)) * (1 + 0.45 * laut)
        // Glut und Schein hängen nur vom Abstand ab, die Helligkeitskurve nur von einem Wert: beides einmal gerechnet statt je Bildpunkt.
        let stufen = 1024, weit = mx * mx + Float(hoch) * Float(hoch), ab = Float(stufen - 1) / weit
        let glut = (0..<stufen).map { k * exp(-Float($0) / ab / (heiss * heiss)) }, hof = (0..<stufen).map { 0.13 * k * exp(-Float($0) / ab / (schein * schein)) }
        let kurve = (0..<stufen).map { (1 - exp(-Float($0) / 128 * 1.25)) * 255 }, f = art.farbe
        for y in 0..<hoch {
            let z = ziel.baseAddress!.advanced(by: y * zeile).assumingMemoryBound(to: UInt8.self), dy = Float(y) - my, t = Float(y) / Float(hoch)
            for x in 0..<breit {
                let dx = Float(x) - mx, i = min(stufen - 1, Int((dx * dx + dy * dy) * ab)), p = licht[y * breit + x], g = glut[i], a = p + g * 0.95 + hof[i]
                // Wo es sehr hell wird, geht die Farbe ins Weiße.
                let weiss = max(0, p * 0.5 + g - 0.55) * 0.75
                func byte(_ grund: Float, _ f: Float) -> UInt8 { UInt8(max(0, min(255, grund + kurve[min(stufen - 1, Int((a * f + weiss) * 128))]))) }
                z[x * 4] = byte(18 - 6 * t, f.2)
                z[x * 4 + 1] = byte(8 - 3 * t, f.1)
                z[x * 4 + 2] = byte(4 - 2 * t, f.0)
                z[x * 4 + 3] = 255
            }
        }
    }
}
