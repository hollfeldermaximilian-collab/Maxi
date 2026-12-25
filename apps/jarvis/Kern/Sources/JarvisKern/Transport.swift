import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Antwort eines Servers als Folge von Zeilen (Server-Sent Events).
public struct Zeilenantwort: Sendable {
    public var status: Int
    public var kopf: [String: String]
    public var zeilen: AsyncThrowingStream<String, Error>
    public init(status: Int, kopf: [String: String] = [:], zeilen: AsyncThrowingStream<String, Error>) {
        self.status = status
        self.kopf = kopf
        self.zeilen = zeilen
    }
}

public protocol Transport: Sendable {
    func senden(_ anfrage: URLRequest) async throws -> Zeilenantwort
}

/// URLSession mit eigenem Delegaten statt `bytes(for:)`: gleiches Verhalten auf iPhone und Linux, und Leerzeilen gehen nicht verloren.
public final class NetzTransport: Transport {
    private let leerlauf: TimeInterval

    /// - Parameter leerlauf: So lange darf zwischen zwei Datenpaketen Stille herrschen.
    public init(leerlauf: TimeInterval = 60) { self.leerlauf = leerlauf }

    public func senden(_ anfrage: URLRequest) async throws -> Zeilenantwort {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = leerlauf
        c.timeoutIntervalForResource = 600
        c.urlCache = nil
        c.httpCookieStorage = nil
        let empfaenger = Empfaenger()
        let sitzung = URLSession(configuration: c, delegate: empfaenger, delegateQueue: nil)
        var a = anfrage
        a.timeoutInterval = leerlauf
        let aufgabe = sitzung.dataTask(with: a)
        empfaenger.beiEnde = { sitzung.finishTasksAndInvalidate() }
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { fort in
                empfaenger.starten(aufgabe, fort)
            }
        } onCancel: {
            aufgabe.cancel()
        }
    }

    static func uebersetzen(_ fehler: Error) -> Error {
        guard let u = fehler as? URLError else { return fehler }
        switch u.code {
        case .cancelled: return CancellationError()
        case .timedOut: return JarvisFehler.zeitlimit
        default: return JarvisFehler.offline
        }
    }

    private final class Empfaenger: NSObject, URLSessionDataDelegate, @unchecked Sendable {
        private let sperre = NSLock()
        private var kopfFort: CheckedContinuation<Zeilenantwort, Error>?
        private var strom: AsyncThrowingStream<String, Error>.Continuation?
        private var rest = Data()
        var beiEnde: (() -> Void)?

        func starten(_ aufgabe: URLSessionDataTask, _ fort: CheckedContinuation<Zeilenantwort, Error>) {
            sperre.lock(); kopfFort = fort; sperre.unlock()
            aufgabe.resume()
        }

        func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive antwort: URLResponse,
                        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
            let http = antwort as? HTTPURLResponse
            var kopf: [String: String] = [:]
            for (k, v) in http?.allHeaderFields ?? [:] { kopf[String(describing: k).lowercased()] = String(describing: v) }
            let (folge, fort) = AsyncThrowingStream<String, Error>.makeStream()
            fort.onTermination = { grund in if case .cancelled = grund { dataTask.cancel() } }
            sperre.lock()
            strom = fort
            let k = kopfFort
            kopfFort = nil
            sperre.unlock()
            k?.resume(returning: Zeilenantwort(status: http?.statusCode ?? 0, kopf: kopf, zeilen: folge))
            completionHandler(.allow)
        }

        func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive daten: Data) {
            sperre.lock()
            rest.append(daten)
            var fertig: [String] = []
            while let i = rest.firstIndex(of: 0x0A) {
                var zeile = rest[rest.startIndex..<i]
                if zeile.last == 0x0D { zeile = zeile.dropLast() }
                fertig.append(String(decoding: zeile, as: UTF8.self))
                rest = Data(rest[rest.index(after: i)...])
            }
            let ziel = strom
            sperre.unlock()
            for z in fertig { ziel?.yield(z) }
        }

        func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError fehler: Error?) {
            sperre.lock()
            let k = kopfFort, ziel = strom
            let letzte = rest.isEmpty ? nil : String(decoding: rest, as: UTF8.self)
            kopfFort = nil; strom = nil; rest = Data()
            sperre.unlock()
            if let fehler {
                let f = NetzTransport.uebersetzen(fehler)
                k?.resume(throwing: f)
                ziel?.finish(throwing: f)
            } else {
                k?.resume(throwing: JarvisFehler.unlesbar)
                if let letzte { ziel?.yield(letzte) }
                ziel?.finish()
            }
            beiEnde?()
            beiEnde = nil
        }
    }
}

extension AsyncThrowingStream where Element == String, Failure == Error {
    /// Rest einer (Fehler-)Antwort als Text, gedeckelt.
    func alles(hoechstens: Int = 20_000) async -> String {
        var t = ""
        do {
            for try await z in self {
                t += t.isEmpty ? z : "\n" + z
                if t.count > hoechstens { break }
            }
        } catch {}
        return t
    }
}

/// Nutzlast einer SSE-Zeile (`data: …`). Kommentare, Ereignisnamen und Leerzeilen liefern nil: Beide Dienste schreiben
/// jedes Ereignis in genau eine `data`-Zeile und nennen den Typ noch einmal im JSON.
func sseNutzlast(_ zeile: String) -> String? {
    guard zeile.hasPrefix("data:") else { return nil }
    let n = zeile.dropFirst(5)
    return String(n.first == " " ? n.dropFirst() : n)
}
