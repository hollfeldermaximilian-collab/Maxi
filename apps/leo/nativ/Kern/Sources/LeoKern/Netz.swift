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

/// Eine Sitzung für alles, damit die Verbindung zum Modell offen bleibt und der nächste Satz ohne neuen Handschlag hinausgeht.
/// Eigener Delegat statt `bytes(for:)`: gleiches Verhalten auf Apple und Linux, und Leerzeilen gehen nicht verloren.
public final class NetzTransport: Transport {
    private let leerlauf: TimeInterval
    private let sitzung: URLSession
    private let verteiler = Verteiler()

    /// - Parameter leerlauf: So lange darf zwischen zwei Datenpaketen Stille herrschen.
    public init(leerlauf: TimeInterval = 60) {
        self.leerlauf = leerlauf
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = leerlauf
        c.timeoutIntervalForResource = 900
        c.urlCache = nil
        c.httpCookieStorage = nil
        c.httpMaximumConnectionsPerHost = 4
        sitzung = URLSession(configuration: c, delegate: verteiler, delegateQueue: nil)
    }
    deinit { sitzung.finishTasksAndInvalidate() }

    public func senden(_ anfrage: URLRequest) async throws -> Zeilenantwort {
        var a = anfrage
        a.timeoutInterval = leerlauf
        let aufgabe = sitzung.dataTask(with: a)
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { verteiler.starten(aufgabe, $0) }
        } onCancel: { aufgabe.cancel() }
    }

    static func uebersetzen(_ fehler: Error) -> Error {
        guard let u = fehler as? URLError else { return fehler }
        switch u.code {
        case .cancelled: return CancellationError()
        case .timedOut: return LeoFehler("netz", "Die Gegenstelle antwortet nicht.")
        default: return LeoFehler("netz", "Es besteht keine Netzverbindung.")
        }
    }

    private final class Empfang {
        var kopf: CheckedContinuation<Zeilenantwort, Error>?
        var strom: AsyncThrowingStream<String, Error>.Continuation?
        var rest = Data()
    }

    private final class Verteiler: NSObject, URLSessionDataDelegate, @unchecked Sendable {
        private let sperre = NSLock()
        private var offen: [Int: Empfang] = [:]
        private func mit<T>(_ f: () -> T) -> T { sperre.lock(); defer { sperre.unlock() }; return f() }

        func starten(_ aufgabe: URLSessionDataTask, _ fort: CheckedContinuation<Zeilenantwort, Error>) {
            mit { let e = Empfang(); e.kopf = fort; offen[aufgabe.taskIdentifier] = e }
            aufgabe.resume()
        }

        func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive antwort: URLResponse,
                        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
            let http = antwort as? HTTPURLResponse
            var kopf: [String: String] = [:]
            for (k, v) in http?.allHeaderFields ?? [:] { kopf[String(describing: k).lowercased()] = String(describing: v) }
            let (folge, fort) = AsyncThrowingStream<String, Error>.makeStream()
            fort.onTermination = { grund in if case .cancelled = grund { dataTask.cancel() } }
            let k: CheckedContinuation<Zeilenantwort, Error>? = mit {
                guard let e = offen[dataTask.taskIdentifier] else { return nil }
                e.strom = fort
                defer { e.kopf = nil }
                return e.kopf
            }
            k?.resume(returning: Zeilenantwort(status: http?.statusCode ?? 0, kopf: kopf, zeilen: folge))
            completionHandler(.allow)
        }

        func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive daten: Data) {
            let (zeilen, ziel): ([String], AsyncThrowingStream<String, Error>.Continuation?) = mit {
                guard let e = offen[dataTask.taskIdentifier] else { return ([], nil) }
                e.rest.append(daten)
                return (Zeilen.trenne(&e.rest), e.strom)
            }
            for z in zeilen { ziel?.yield(z) }
        }

        func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError fehler: Error?) {
            guard let e = mit({ offen.removeValue(forKey: task.taskIdentifier) }) else { return }
            if let fehler {
                let f = NetzTransport.uebersetzen(fehler)
                e.kopf?.resume(throwing: f)
                e.strom?.finish(throwing: f)
            } else {
                e.kopf?.resume(throwing: LeoFehler("netz", "Die Gegenstelle hat nichts geantwortet."))
                if !e.rest.isEmpty { e.strom?.yield(String(decoding: e.rest, as: UTF8.self)) }
                e.strom?.finish()
            }
        }
    }
}

public enum Zeilen {
    /// Nimmt alle vollständigen Zeilen aus dem Zwischenspeicher, der Rest bleibt stehen.
    public static func trenne(_ rest: inout Data) -> [String] {
        guard let letzte = rest.lastIndex(of: 0x0A) else { return [] }
        let ganz = rest[rest.startIndex..<letzte]
        rest = Data(rest[rest.index(after: letzte)...])
        return ganz.split(separator: 0x0A, omittingEmptySubsequences: false).map { z in
            String(decoding: z.last == 0x0D ? z.dropLast() : z, as: UTF8.self)
        }
    }

    /// Nutzlast einer SSE-Zeile (`data: …`). Kommentare, Ereignisnamen und Leerzeilen liefern nil:
    /// Der Dienst schreibt jedes Ereignis in genau eine `data`-Zeile und nennt den Typ noch einmal im JSON.
    public static func nutzlast(_ zeile: String) -> String? {
        guard zeile.hasPrefix("data:") else { return nil }
        let n = zeile.dropFirst(5)
        return String(n.first == " " ? n.dropFirst() : n)
    }
}

public extension AsyncThrowingStream where Element == String, Failure == Error {
    /// Rest einer (Fehler-)Antwort als Text, gedeckelt.
    func alles(hoechstens: Int = 20_000) async -> String {
        var t = ""
        do {
            for try await z in self {
                t += t.isEmpty ? z : "\n" + z
                if t.utf8.count > hoechstens { break }
            }
        } catch {}
        return t
    }
}
