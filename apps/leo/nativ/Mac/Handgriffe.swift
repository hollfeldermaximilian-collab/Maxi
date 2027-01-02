import AppKit
import LeoGeraet
import LeoKern

/// Kleine Handgriffe am Mac selbst: hell oder dunkel, ein Bildschirmfoto als Datei.
@MainActor
enum Handgriffe {
    static func biete(_ h: Huelle) {
        // Ohne Angabe nur nachsehen.
        h.biete("system.aussehen") { a in
            guard let d = a["dunkel"].alsJa else { return ["dunkel": .ja(Aussehen.dunkel)] }
            if Aussehen.dunkel != d, !Aussehen.stelle(d) {
                _ = try await Skript.lauf("on run argv\ntell application \"System Events\" to tell appearance preferences to set dark mode to ((item 1 of argv) is \"ja\")\nend run", [d ? "ja" : "nein"], fuer: "Systemereignisse")
            }
            for _ in 0..<15 where Aussehen.dunkel != d { try await Task.sleep(for: .milliseconds(100)) }
            guard Aussehen.dunkel == d else { throw LeoFehler.fehler("Das Aussehen ließ sich nicht umstellen.") }
            return ["dunkel": .ja(d)]
        }
        // Wie Umschalt-Befehl-3, nur ohne Leo darauf. Was er nicht ansehen darf, ist auch hier abgedeckt.
        h.biete("bildschirm.foto") { _ in
            try await Recht.brauchtBild()
            let pid = Vordergrund.eins.programm?.processIdentifier, b = try await Bildschirm.foto(Bildschirm.schirm(pid), kante: 12_000).bild
            guard let d = NSBitmapImageRep(cgImage: b).representation(using: .png, properties: [:]) else { throw LeoFehler.fehler("Das Bild ließ sich nicht lesen.") }
            let f = DateFormatter()
            f.locale = Locale(identifier: "de_DE")
            f.dateFormat = "yyyy-MM-dd 'um' HH.mm.ss"
            let u = URL.desktopDirectory.appending(path: "Bildschirmfoto \(f.string(from: Date())).png")
            try d.write(to: u, options: .withoutOverwriting)
            return ["name": .text(u.lastPathComponent), "pfad": .text(u.path(percentEncoded: false))]
        }
    }
}

/// Hell oder dunkel. Der Weg des Systems selbst braucht keine Erlaubnis; gibt es ihn nicht mehr, geht es über die Systemereignisse.
enum Aussehen {
    private static let teil = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", RTLD_LAZY)
    static var dunkel: Bool {
        CFPreferencesAppSynchronize(kCFPreferencesAnyApplication)
        return (CFPreferencesCopyAppValue("AppleInterfaceStyle" as CFString, kCFPreferencesAnyApplication) as? String)?.lowercased() == "dark"
    }
    static func stelle(_ d: Bool) -> Bool {
        guard let teil, let f = dlsym(teil, "SLSSetAppearanceThemeLegacy") else { return false }
        typealias Ruf = @convention(c) (Bool) -> Void
        unsafeBitCast(f, to: Ruf.self)(d)
        return true
    }
}
