import AppKit
import WebKit
@MainActor final class Lauf: NSObject, NSApplicationDelegate {
    let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 800, height: 600), styleMask: [.titled], backing: .buffered, defer: false)
    let s = WKWebView(frame: NSRect(x: 0, y: 0, width: 800, height: 600))
    func applicationDidFinishLaunching(_ n: Notification) {
        w.contentView = s
        w.orderFrontRegardless()
        s.load(URLRequest(url: URL(string: CommandLine.arguments[1])!))
        Task { @MainActor in
            var schon = 0
            for _ in 0..<330 {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                let z = (try? await s.evaluateJavaScript("window.zeilen||[]")) as? [String] ?? []
                for t in z.dropFirst(schon) { print(t) }
                schon = max(schon, z.count)
                fflush(stdout)
                if (try? await s.evaluateJavaScript("!!window.fertig")) as? Bool == true { break }
            }
            exit(0)
        }
    }
}
MainActor.assumeIsolated {
    let app = NSApplication.shared, l = Lauf()
    app.setActivationPolicy(.regular)
    app.delegate = l
    app.run()
}
