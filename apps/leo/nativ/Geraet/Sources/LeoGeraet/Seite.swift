import AppKit
import LeoKern
import WebKit

/// Die Oberfläche: `index.html` in einer WebView. Sie hat keinen Zugriff auf das Netz außer https, führt nur eigene Skripte aus
/// und spricht mit dem Gerät allein über `Huelle`.
@MainActor
public final class Seite: NSObject {
    public let ansicht: LeoWebView
    private let huelle: Huelle
    private let lader: Lader
    /// Vor dem ersten Lebenszeichen der Seite gehen Ereignisse verloren. Bis dahin warten sie hier.
    private var lebt = false
    private var wartend: [(String, Wert)] = []
    /// Öffnet eine Adresse außerhalb der App.
    public var oeffne: (URL) -> Void = { _ in }
    public var beiLeben: () -> Void = {}
    /// Die Seite ist abgestürzt. Ohne Angabe lädt sie gleich neu.
    public var beiAbsturz: (() -> Void)?
    private let adresse: URL
    private var kameraBis = Date.distantPast

    static let start = URL(string: "ion://localhost/index.html")!

    /// - Parameters:
    ///   - ordner: enthält `index.html`
    ///   - zusatz: weiteres Skript vor der Seite, für den Selbsttest
    ///   - frage: macht sie zum Hintergrund eines Bildschirms. Dann bekommt sie weder Kamera noch Ton und rechnet keine Bilder um.
    public init(_ huelle: Huelle, ordner: URL, zusatz: String = "", frage: String = "") {
        self.huelle = huelle
        adresse = URL(string: "index.html" + frage, relativeTo: Self.start)?.absoluteURL ?? Self.start
        lader = Lader(ordner)
        let k = WKWebViewConfiguration()
        k.setURLSchemeHandler(lader, forURLScheme: "ion")
        k.mediaTypesRequiringUserActionForPlayback = frage.isEmpty ? [] : .all
        k.preferences.inactiveSchedulingPolicy = .none
        k.suppressesIncrementalRendering = true
        ansicht = LeoWebView(frame: CGRect(x: 0, y: 0, width: 420, height: 760), configuration: k)
        super.init()
        // Vor der Brücke: Sie sagt der Seite, was es hier gibt.
        for (was, teile) in Lader.arbeiter where frage.isEmpty && teile.allSatisfy({ FileManager.default.fileExists(atPath: ordner.appending(path: was + "/" + $0).path) }) { huelle.biete(was) { _ in ["da": true] } }
        if frage.isEmpty { huelle.biete("kamera") { [weak self] _ in self?.kameraBis = .now + 10; return [:] } }
        k.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "ion")
        k.userContentController.addUserScript(WKUserScript(source: bruecke() + zusatz, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        ansicht.navigationDelegate = self
        ansicht.uiDelegate = self
        ansicht.allowsBackForwardNavigationGestures = false
        ansicht.allowsLinkPreview = false
        ansicht.setValue(false, forKey: "drawsBackground")
        ansicht.allowsMagnification = false
        #if DEBUG
        ansicht.isInspectable = true
        #endif
        huelle.hoere { [weak self] n, d in self?.schicke(n, d) }
    }

    public func lade() { lebt = false; ansicht.load(URLRequest(url: adresse)) }

    /// Steht vor der Seite. Fehler kommen als `code|Satz`, die Seite macht daraus ihren Fehler.
    private func bruecke() -> String {
        let kann = Wert.liste(huelle.kann.map { .text($0) }).json()
        var s = "(()=>{const b=webkit.messageHandlers.ion;self.__ionHuelle={art:'\(huelle.art)',kann:\(kann),tu:async(n,a)=>{const r=JSON.parse(await b.postMessage(JSON.stringify([n,a??{}])));if(r[0])throw Error(r[1]);return r[1]??undefined}};"
        // Ziehen am Rand oder an der kleinen Form bewegt das Fenster; ein Tippen bleibt ein Tippen.
        s += "let d=null;addEventListener('mousedown',e=>{const t=e.target;d=e.button||!t.closest||t.closest('button,a,input,textarea,select,[contenteditable=true]')&&document.body.dataset.form!=='klein'||!(document.body.dataset.form==='klein'||t.closest('.zieh'))?null:[e.screenX,e.screenY]},true);addEventListener('mousemove',e=>{if(d&&e.buttons===1&&Math.hypot(e.screenX-d[0],e.screenY-d[1])>4){d=null;b.postMessage('[\"fenster.zieh\",{}]')}},true);addEventListener('mouseup',()=>{d=null},true);addEventListener('dblclick',e=>{if(document.body.dataset.form!=='klein'&&e.target.closest?.('.zieh')&&!e.target.closest('button,a,input'))b.postMessage('[\"fenster.zieh\",{\"zwei\":true}]')},true);"
        return s + "})();\n"
    }

    private func schicke(_ name: String, _ daten: Wert) {
        guard lebt else {
            if name.hasSuffix(".pegel") || name.hasPrefix("verstand.strom") { return }
            wartend.append((name, daten))
            if wartend.count > 60 { wartend.removeFirst() }
            return
        }
        ansicht.evaluateJavaScript("self.__ionEreignis?.(\(Wert.text(name).json()),\(daten.json()))", completionHandler: nil)
    }

    private func nunLebt() {
        guard !lebt else { return }
        lebt = true
        let w = wartend
        wartend = []
        // Einen Takt später: Der erste Aufruf kommt aus demselben Skript, das die Zuhörer erst noch anmeldet.
        Task { @MainActor in for (n, d) in w { schicke(n, d) } }
        beiLeben()
    }

    /// Führt JavaScript in der Seite aus (Selbsttest).
    public func fuehreAus(_ js: String) async throws -> Any? {
        try await ansicht.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: .page)
    }
}

extension Seite: WKScriptMessageHandlerWithReply {
    public func userContentController(_ c: WKUserContentController, didReceive n: WKScriptMessage, replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
        guard n.frameInfo.isMainFrame, n.frameInfo.securityOrigin.protocol == "ion", let roh = n.body as? String, let w = try? Wert(json: roh), let name = w[0].alsText else {
            replyHandler("[1,\"fehler|Unlesbar.\"]", nil)
            return
        }
        nunLebt()
        Task { @MainActor in
            do {
                let r = try await huelle.tu(name, w[1])
                replyHandler("[0,\(r.json())]", nil)
            } catch {
                let f = LeoFehler.aus(error)
                protokoll.info("\(name, privacy: .public): \(f.code, privacy: .public)")
                replyHandler("[1,\(Wert.text(f.meldung).json())]", nil)
            }
        }
    }
}

extension Seite: WKNavigationDelegate, WKUIDelegate {
    public func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let u = a.request.url else { return decisionHandler(.cancel) }
        if u.scheme == "ion" && u.host == "localhost" || u.scheme == "about" || u.scheme == "blob" && a.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        // Nur ein Tippen des Nutzers öffnet etwas, nie ein Skript von selbst.
        if a.navigationType == .linkActivated { oeffneFremd(u) }
    }

    public func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { oeffneFremd(u) }
        return nil
    }

    private func oeffneFremd(_ u: URL) { if let gut = try? Adressen.oeffenbar(u.absoluteString) { oeffne(gut) } }

    public func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
        protokoll.error("Die Seite wurde beendet und lädt neu.")
        if let b = beiAbsturz { lebt = false; b() } else { lade() }
    }

    /// Das Mikrofon läuft nativ. Die Kamera bekommt die Seite nur, wenn sie eben auf Zuruf darum gebeten hat, und nur für dieses eine Mal; beim ersten Mal fragt macOS selbst.
    public func webView(_ w: WKWebView, requestMediaCapturePermissionFor o: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) { 
        let darf = type == .camera && Date.now < kameraBis
        kameraBis = .distantPast
        decisionHandler(darf ? .grant : .deny)
    }

    public func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor ([URL]?) -> Void) {
        let t = NSOpenPanel()
        t.allowsMultipleSelection = p.allowsMultipleSelection
        t.canChooseDirectories = p.allowsDirectories
        t.begin { completionHandler($0 == .OK ? t.urls : nil) }
    }
}

/// Liefert die Seite und nichts sonst. Eigene Skripte tragen eine Einmalzahl, eingeschleuste laufen deshalb nicht.
private final class Lader: NSObject, WKURLSchemeHandler {
    private let ordner: URL
    init(_ o: URL) { ordner = o }

    func webView(_ w: WKWebView, start a: any WKURLSchemeTask) {
        guard let u = a.request.url, u.host == "localhost" else { return fehlt(a) }
        if u.path() == Self.klang { return liefereKlang(a, u) }
        if let was = Self.arbeiter.keys.first(where: { u.path().hasPrefix("/" + $0 + "/") }) { return liefereTeil(was, a, u) }
        guard ["/", "/index.html"].contains(u.path()), var seite = try? String(contentsOf: ordner.appending(path: "index.html"), encoding: .utf8) else { return fehlt(a) }
        let zahl = (0..<4).map { _ in String(UInt32.random(in: .min ... .max), radix: 36) }.joined()
        let regeln = "default-src 'none'; script-src 'nonce-\(zahl)' 'wasm-unsafe-eval' blob:; worker-src blob: ion:; style-src 'unsafe-inline'; img-src data: blob: https:; media-src data: blob: ion:; font-src data:; connect-src https: data: blob: ion:; base-uri 'none'; form-action 'none'"
        seite = seite.replacingOccurrences(of: "<script>", with: "<script nonce=\"\(zahl)\">").replacingOccurrences(of: "<script type=\"module\">", with: "<script type=\"module\" nonce=\"\(zahl)\">")
        let d = Data(seite.utf8)
        a.didReceive(HTTPURLResponse(url: u, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": "text/html; charset=utf-8", "Content-Length": String(d.count), "Content-Security-Policy": regeln, "Cache-Control": "no-store"])!)
        a.didReceive(d)
        a.didFinish()
    }
    func webView(_ w: WKWebView, stop a: any WKURLSchemeTask) {}

    private func fehlt(_ a: any WKURLSchemeTask, _ code: Int = 404) {
        a.didReceive(HTTPURLResponse(url: a.request.url ?? Seite.start, statusCode: code, httpVersion: "HTTP/1.1", headerFields: nil)!)
        a.didFinish()
    }

    /// Was in eigenen Arbeitern rechnet und außer diesen Teilen nichts erreicht. Auge: Punkte eines Hologramms aus einem Bild. Haende: Hände und Kopf vor der Kamera.
    fileprivate static let arbeiter = ["auge": ["arbeiter.js", "ort.js", "inhalt.json", "ort.wasm", "frei.wasm", "tiefe.wasm", "frei-klein.wasm", "tiefe-klein.wasm"], "haende": ["arbeiter.js", "inhalt.json", "werk.wasm", "hand.wasm", "kopf.wasm", "koerper.wasm"]]
    private static let arten = ["js": "text/javascript", "json": "application/json"]
    private func liefereTeil(_ was: String, _ a: any WKURLSchemeTask, _ u: URL) {
        let name = u.lastPathComponent
        guard u.path() == "/" + was + "/" + name, Self.arbeiter[was]?.contains(name) == true, let d = try? Data(contentsOf: ordner.appending(path: was + "/" + name), options: .mappedIfSafe) else { return fehlt(a) }
        a.didReceive(HTTPURLResponse(url: u, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": Self.arten[u.pathExtension] ?? "application/octet-stream", "Content-Length": String(d.count), "Content-Security-Policy": "default-src 'none'; script-src ion: 'wasm-unsafe-eval'; connect-src ion: blob: data:", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"])!)
        a.didReceive(d)
        a.didFinish()
    }

    /// Das Lied zum Hochfahren, immer unter derselben Adresse. Ist keins da, sagt es das, und der Auftakt läuft stumm.
    private static let klang = "/klang/auftakt.mp3"
    private func liefereKlang(_ a: any WKURLSchemeTask, _ u: URL) {
        guard let lied = Auftaktlied.datei(ordner), let d = try? Data(contentsOf: lied, options: .mappedIfSafe) else { return fehlt(a) }
        do {
            // Als Musikstück geladen, holt der Browserkern erst ein kleines Teilstück und dann den Rest.
            let teil = try Teilstueck.lies(a.request.value(forHTTPHeaderField: "Range"), von: d.count), inhalt = teil.map { d.subdata(in: $0) } ?? d
            var kopf = ["Content-Type": lied.pathExtension == "wav" ? "audio/wav" : "audio/mpeg","Content-Length": String(inhalt.count), "Accept-Ranges": "bytes", "Cache-Control": "no-store"]
            if let teil { kopf["Content-Range"] = "bytes \(teil.lowerBound)-\(teil.upperBound - 1)/\(d.count)" }
            a.didReceive(HTTPURLResponse(url: u, statusCode: teil == nil ? 200 : 206, httpVersion: "HTTP/1.1", headerFields: kopf)!)
            a.didReceive(inhalt)
            a.didFinish()
        } catch { fehlt(a, 416) }
    }
}

/// WebView, die den letzten Mausdruck kennt (zum Verschieben des Fensters) und auch ohne vorherigen Klick reagiert.
public final class LeoWebView: WKWebView {
    private(set) var druck: NSEvent?
    public override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }
    public override func mouseDown(with e: NSEvent) { druck = e; super.mouseDown(with: e) }
    /// Verschiebt das Fenster. Der Seite wird danach das Loslassen gemeldet, sonst hielte sie die Taste für gedrückt.
    public func ziehe() {
        guard let e = druck, let f = window, NSEvent.pressedMouseButtons & 1 == 1 else { return }
        f.performDrag(with: e)
        if let los = NSEvent.mouseEvent(with: .leftMouseUp, location: NSPoint(x: -50, y: -50), modifierFlags: [], timestamp: e.timestamp + 1, windowNumber: f.windowNumber, context: nil, eventNumber: e.eventNumber, clickCount: 0, pressure: 0) { super.mouseUp(with: los) }
        druck = nil
    }
}
