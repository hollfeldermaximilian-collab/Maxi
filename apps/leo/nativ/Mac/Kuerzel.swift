import AppKit
import Carbon.HIToolbox
import LeoGeraet
import LeoKern

/// Tastenkürzel, die überall gelten. Das System meldet nur genau diese Tasten; mitlesen kann Leo damit nichts.
@MainActor
final class Kuerzel {
    enum Wofuer: String, CaseIterable { case sprich, stumm }
    struct Taste: Equatable {
        /// Tastennummer und Zusatztasten in Carbons Zählung, dazu der Name zum Anzeigen.
        var nummer: UInt32, dazu: UInt32, name: String
        static let leer = "Leertaste"

        init(_ n: UInt32, _ d: UInt32, _ t: String) { (nummer, dazu, name) = (n, d, t) }
        init?(gemerkt t: String) {
            let f = t.split(separator: "|", maxSplits: 2).map(String.init)
            guard f.count == 3, let n = UInt32(f[0]), let d = UInt32(f[1]) else { return nil }
            self.init(n, d, f[2])
        }
        var merken: String { "\(nummer)|\(dazu)|\(name)" }
        /// Ein Kürzel braucht ⌘, ⌥ oder ⌃, sonst fehlte die Taste beim Schreiben.
        @MainActor init?(_ e: NSEvent) {
            let m = e.modifierFlags
            var d: UInt32 = 0
            for (f, c) in [(NSEvent.ModifierFlags.command, cmdKey), (.option, optionKey), (.control, controlKey), (.shift, shiftKey)] where m.contains(f) { d |= UInt32(c) }
            guard d & UInt32(cmdKey | optionKey | controlKey) != 0 else { return nil }
            let besondere: [Int: String] = [kVK_Space: Self.leer, kVK_Return: "↩", kVK_Tab: "⇥", kVK_Delete: "⌫", kVK_ForwardDelete: "⌦", kVK_LeftArrow: "←", kVK_RightArrow: "→", kVK_UpArrow: "↑", kVK_DownArrow: "↓",
                kVK_F1: "F1", kVK_F2: "F2", kVK_F3: "F3", kVK_F4: "F4", kVK_F5: "F5", kVK_F6: "F6", kVK_F7: "F7", kVK_F8: "F8", kVK_F9: "F9", kVK_F10: "F10", kVK_F11: "F11", kVK_F12: "F12"]
            guard let n = besondere[Int(e.keyCode)] ?? e.charactersIgnoringModifiers?.uppercased(), !n.isEmpty, Int(e.keyCode) != kVK_Escape else { return nil }
            self.init(UInt32(e.keyCode), d, n)
        }
        private var zusatz: [(Int, String, NSEvent.ModifierFlags)] { [(controlKey, "⌃", .control), (optionKey, "⌥", .option), (shiftKey, "⇧", .shift), (cmdKey, "⌘", .command)].filter { dazu & UInt32($0.0) != 0 } }
        var text: String { zusatz.map(\.1).joined() + name }
        /// Anzeige rechts im Menü
        var menue: (String, NSEvent.ModifierFlags) { (name == Self.leer ? " " : name.count == 1 ? name.lowercased() : "", zusatz.reduce(into: []) { $0.insert($1.2) }) }
    }

    static let vorgabe: [Wofuer: Taste] = [.sprich: Taste(UInt32(kVK_Space), UInt32(optionKey), Taste.leer), .stumm: Taste(UInt32(kVK_Space), UInt32(optionKey | shiftKey), Taste.leer)]

    private var griffe: [Wofuer: EventHotKeyRef] = [:]
    private var tun: [Wofuer: () -> Void] = [:]
    private var tasten: [Wofuer: Taste] = [:]
    /// Kürzel, die ein anderes Programm schon benutzt.
    private(set) var belegt: Set<Wofuer> = []
    nonisolated(unsafe) private static weak var eins: Kuerzel?

    init() {
        Self.eins = self
        for w in Wofuer.allCases { tasten[w] = Merker.text("kuerzel.\(w.rawValue)").flatMap(Taste.init(gemerkt:)) ?? Self.vorgabe[w] }
        var art = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, e, _ in
            var id = EventHotKeyID()
            guard GetEventParameter(e, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &id) == noErr else { return OSStatus(eventNotHandledErr) }
            let n = Int(id.id)
            MainActor.assumeIsolated { if Wofuer.allCases.indices.contains(n) { Kuerzel.eins?.tun[Wofuer.allCases[n]]?() } }
            return noErr
        }, 1, &art, nil, nil)
    }

    func taste(_ w: Wofuer) -> Taste? { belegt.contains(w) ? nil : tasten[w] }
    func eingestellt(_ w: Wofuer) -> Taste? { tasten[w] }

    func stelle(_ w: Wofuer, _ f: @escaping () -> Void) { tun[w] = f; melde(w) }
    /// Falsch, wenn die Tasten schon vergeben sind. Dann bleibt das alte Kürzel.
    @discardableResult
    func aendere(_ w: Wofuer, _ t: Taste) -> Bool {
        if tasten.contains(where: { $0.key != w && $0.value.nummer == t.nummer && $0.value.dazu == t.dazu }) { return false }
        let alt = tasten[w]
        tasten[w] = t
        if melde(w) { Merker.setze("kuerzel.\(w.rawValue)", t.merken); return true }
        tasten[w] = alt
        melde(w)
        return false
    }

    @discardableResult
    private func melde(_ w: Wofuer) -> Bool {
        if let g = griffe.removeValue(forKey: w) { UnregisterEventHotKey(g) }
        guard let t = tasten[w], let n = Wofuer.allCases.firstIndex(of: w) else { return false }
        var g: EventHotKeyRef?
        let ok = RegisterEventHotKey(t.nummer, t.dazu, EventHotKeyID(signature: OSType(0x496F_6E21), id: UInt32(n)), GetApplicationEventTarget(), 0, &g) == noErr
        griffe[w] = g
        if ok { belegt.remove(w) } else { belegt.insert(w) }
        return ok
    }
}

/// Kleines Fenster zum Ändern: Feld anklicken, Tasten drücken.
@MainActor
enum Kuerzelfenster {
    static func zeige(_ k: Kuerzel) {
        let a = NSAlert()
        a.messageText = "Tastenkürzel"
        a.informativeText = "Feld anklicken und die neuen Tasten drücken. Sie gelten in jedem Programm."
        a.addButton(withTitle: "Fertig")
        a.addButton(withTitle: "Vorgabe")
        let stapel = NSStackView(views: [zeile("Mit L.E.O. sprechen", Tastenfeld(k, .sprich)), zeile("Stumm schalten", Tastenfeld(k, .stumm))])
        stapel.orientation = .vertical
        stapel.alignment = .trailing
        stapel.spacing = 10
        stapel.frame = NSRect(x: 0, y: 0, width: 280, height: 70)
        a.accessoryView = stapel
        a.window.level = .floating
        NSApp.activate()
        if a.runModal() == .alertSecondButtonReturn { for w in Kuerzel.Wofuer.allCases { if let t = Kuerzel.vorgabe[w] { k.aendere(w, t) } } }
    }
    private static func zeile(_ t: String, _ f: NSView) -> NSView {
        let z = NSStackView(views: [NSTextField(labelWithString: t), f])
        z.spacing = 12
        return z
    }
}

final class Tastenfeld: NSButton {
    private let kuerzel: Kuerzel, wofuer: Kuerzel.Wofuer
    private var nimmtAuf = false

    init(_ k: Kuerzel, _ w: Kuerzel.Wofuer) {
        (kuerzel, wofuer) = (k, w)
        super.init(frame: NSRect(x: 0, y: 0, width: 150, height: 28))
        bezelStyle = .rounded
        setButtonType(.momentaryPushIn)
        target = self
        action = #selector(beginne)
        widthAnchor.constraint(equalToConstant: 150).isActive = true
        zeige()
    }
    required init?(coder: NSCoder) { nil }

    override var acceptsFirstResponder: Bool { true }
    @objc private func beginne() { nimmtAuf = true; title = "Tasten drücken"; window?.makeFirstResponder(self) }
    private func zeige() { title = kuerzel.eingestellt(wofuer).map { kuerzel.belegt.contains(wofuer) ? "\($0.text) (belegt)" : $0.text } ?? "keins" }

    override func performKeyEquivalent(with e: NSEvent) -> Bool { nimmtAuf ? nimm(e) : super.performKeyEquivalent(with: e) }
    override func keyDown(with e: NSEvent) { if !nimmtAuf || !nimm(e) { super.keyDown(with: e) } }
    private func nimm(_ e: NSEvent) -> Bool {
        guard e.type == .keyDown else { return false }
        if Int(e.keyCode) == kVK_Escape { nimmtAuf = false; zeige(); return true }
        guard let t = Kuerzel.Taste(e) else { NSSound.beep(); return true }
        nimmtAuf = false
        if kuerzel.aendere(wofuer, t) { zeige() } else { title = "\(t.text) ist belegt" }
        return true
    }
    override func resignFirstResponder() -> Bool { nimmtAuf = false; zeige(); return super.resignFirstResponder() }
}
