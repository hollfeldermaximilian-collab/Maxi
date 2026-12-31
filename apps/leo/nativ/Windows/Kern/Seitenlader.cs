using System.Security.Cryptography;
using System.Text;

namespace Leo;

/// <summary>Liefert die Seite und nichts sonst. Eigene Skripte tragen eine Einmalzahl, eingeschleuste laufen deshalb nicht. Regeln wie in <c>Seite.swift</c>.</summary>
public sealed class Seitenlader(string ordner, Func<string?> lied)
{
    /// <summary>Der Name führt nirgendwohin: Jede Anfrage dorthin beantwortet dieser Lader, ins Netz geht keine.</summary>
    public const string Herkunft = "https://ion.localhost", Start = Herkunft + "/index.html";
    private const string klang = "/klang/auftakt.mp3";
    /// <summary>Was in eigenen Arbeitern rechnet, mit genau den Dateien, die es bekommt. Auge: Punkte eines Hologramms aus einem Bild. Haende: Hände, Kopf und Körper vor der Kamera.</summary>
    private static readonly Dictionary<string, string[]> arbeiter = new() { ["auge"] = ["arbeiter.js", "ort.js", "inhalt.json", "ort.wasm", "frei.wasm", "tiefe.wasm", "frei-klein.wasm", "tiefe-klein.wasm"], ["haende"] = ["arbeiter.js", "inhalt.json", "werk.wasm", "hand.wasm", "kopf.wasm", "koerper.wasm"] };
    /// <summary>Nur wenn alle Teile beiliegen, bietet die Seite Hologramme aus Bildern oder die Steuerung mit den Händen an.</summary>
    public static bool Liegt(string ordner, string was) => arbeiter[was].All(n => File.Exists(Path.Combine(ordner, was, n)));

    public sealed record Antwort(int Status, string Grund, byte[] Inhalt, IReadOnlyList<(string Name, string Wert)> Kopf)
    {
        public string Kopfzeilen => string.Join("\r\n", Kopf.Select(k => $"{k.Name}: {k.Wert}"));
    }
    private static Antwort Fehlt(int s = 404) => new(s, s == 404 ? "Not Found" : "Range Not Satisfiable", [], []);

    public Antwort Liefere(string adresse, string? range = null)
    {
        if (!Uri.TryCreate(adresse, UriKind.Absolute, out var u) || u.GetLeftPart(UriPartial.Authority) != Herkunft) return Fehlt();
        if (u.AbsolutePath == klang) return Klang(range);
        if (u.AbsolutePath.Split('/') is ["", var was, var teil] && arbeiter.TryGetValue(was, out var teile)) return Arbeiterteil(was, teil, teile);
        if (u.AbsolutePath is not ("/" or "/index.html")) return Fehlt();
        string seite;
        try { seite = File.ReadAllText(Path.Combine(ordner, "index.html"), Encoding.UTF8); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Fehlt(); }
        var zahl = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
        var regeln = $"default-src 'none'; script-src 'nonce-{zahl}' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'unsafe-inline'; img-src data: blob: https:; media-src data: blob: 'self'; font-src data:; connect-src https: data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
        seite = seite.Replace("<script>", $"<script nonce=\"{zahl}\">").Replace("<script type=\"module\">", $"<script type=\"module\" nonce=\"{zahl}\">");
        var d = Encoding.UTF8.GetBytes(seite);
        return new(200, "OK", d, [("Content-Type", "text/html; charset=utf-8"), ("Content-Length", d.Length.ToString()), ("Content-Security-Policy", regeln), ("Cache-Control", "no-store")]);
    }

    /// <summary>Der Arbeiter hat eigene, engere Regeln: Er rechnet nur und erreicht außer seinen Teilen nichts.</summary>
    private Antwort Arbeiterteil(string was, string name, string[] teile)
    {
        if (!teile.Contains(name)) return Fehlt();
        var art = Path.GetExtension(name) switch { ".js" => "text/javascript", ".json" => "application/json", _ => "application/octet-stream" };
        byte[] d;
        try { d = File.ReadAllBytes(Path.Combine(ordner, was, name)); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Fehlt(); }
        return new(200, "OK", d, [("Content-Type", art), ("Content-Length", d.Length.ToString()), ("Content-Security-Policy", "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' blob: data:"), ("X-Content-Type-Options", "nosniff"), ("Cache-Control", "no-store")]);
    }

    /// <summary>Das Lied zum Hochfahren, immer unter derselben Adresse. Ist keins da, sagt es das, und der Auftakt läuft stumm.</summary>
    private Antwort Klang(string? range)
    {
        byte[] d;
        var datei = lied();
        if (datei is null) return Fehlt();
        try { d = File.ReadAllBytes(datei); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Fehlt(); }
        List<(string, string)> kopf = [("Content-Type", datei.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) ? "audio/wav" : "audio/mpeg"), ("Accept-Ranges", "bytes"), ("Cache-Control", "no-store")];
        var (gut, von, bis) = Teilstueck(range, d.Length);
        if (!gut) return Fehlt(416);
        if (von is not { } a) return new(200, "OK", d, [.. kopf, ("Content-Length", d.Length.ToString())]);
        return new(206, "Partial Content", d[a..bis], [.. kopf, ("Content-Length", (bis - a).ToString()), ("Content-Range", $"bytes {a}-{bis - 1}/{d.Length}")]);
    }

    /// <summary>Liest „bytes=0-99“. Ohne Angabe das Ganze (<c>Von</c> leer), Unmögliches ist nicht gut.</summary>
    internal static (bool Gut, int? Von, int Bis) Teilstueck(string? t, int laenge)
    {
        if (string.IsNullOrEmpty(t)) return (true, null, laenge);
        var f = t.StartsWith("bytes=", StringComparison.Ordinal) ? t[6..].Split('-') : [];
        if (f.Length != 2 || f[1].Contains(',')) return (true, null, laenge);
        if (f[0].Length == 0) return int.TryParse(f[1], out var n) && n > 0 && laenge > 0 ? (true, Math.Max(0, laenge - n), laenge) : (false, null, 0);
        if (!int.TryParse(f[0], out var von) || von < 0 || int.TryParse(f[1], out var b) && b < von) return (true, null, laenge);
        if (von >= laenge) return (false, null, 0);
        if (f[1].Length == 0) return (true, von, laenge);
        return !int.TryParse(f[1], out var bis) ? (true, null, laenge) : (true, von, Math.Min(bis, laenge - 1) + 1);
    }
}

/// <summary>
/// Spricht mit der Seite über Nachrichten. Aufruf: <c>[Nummer, Name, Argumente]</c>. Antwort: <c>[Nummer, 0, Ergebnis]</c> oder <c>[Nummer, 1, "code|Satz"]</c>. Ereignis: <c>[Name, Daten]</c>.
/// Vor dem ersten Lebenszeichen der Seite gingen Ereignisse verloren; bis dahin warten sie hier.
/// </summary>
public sealed class Bruecke
{
    private readonly Huelle huelle;
    private readonly Action<string> sende;
    private readonly List<(string, Wert)> wartend = [];
    public bool Lebt { get; private set; }
    public Action BeiLeben { get; set; } = static () => { };

    /// <param name="sende">Reicht JSON an die Seite, auf dem Hauptfaden.</param>
    public Bruecke(Huelle h, Action<string> sende) { (huelle, this.sende) = (h, sende); h.Ziel = Melde; }
    public void Neu() => Lebt = false;

    /// <summary>Steht vor der Seite.</summary>
    public string Skript() => $$$"""
        (()=>{if(self!==top)return;const w=chrome.webview,offen=new Map();let nr=0;
        w.addEventListener('message',e=>{const d=e.data;if(typeof d[0]==='string')return void self.__ionEreignis?.(d[0],d[1]);const o=offen.get(d[0]);offen.delete(d[0]);if(o)d[1]?o[1](Error(d[2])):o[0](d[2]??undefined)});
        const tu=(n,a)=>new Promise((ja,nein)=>{offen.set(++nr,[ja,nein]);w.postMessage(JSON.stringify([nr,n,a??{}]))});
        self.__ionHuelle={art:'{{{huelle.Art}}}',kann:{{{Wert.Liste(huelle.Kann.Select(k => (Wert)k)).Json()}}},tu};
        let d=null;const klein=()=>document.body.dataset.form==='klein',still=()=>{};
        addEventListener('mousedown',e=>{const t=e.target;d=e.button||!t.closest||!klein()?null:[e.screenX,e.screenY]},true);
        addEventListener('mousemove',e=>{if(d&&e.buttons===1&&Math.hypot(e.screenX-d[0],e.screenY-d[1])>4){d=null;tu('fenster.zieh').catch(still)}},true);
        addEventListener('mouseup',()=>{d=null},true)})();

        """;

    public async void Nimm(string roh)
    {
        if (Wert.Versuche(roh) is not { } w || w[0].Zahl is not { } nr || w[1].Text is not { } name) return;
        Lebe();
        string antwort;
        try { antwort = Wert.L(nr, 0, await huelle.Tu(name, w[2])).Json(); }
        catch (Exception e) { antwort = Wert.L(nr, 1, LeoFehler.Aus(e).Meldung).Json(); }
        sende(antwort);
    }

    /// <summary>Die Seite steht. Ihr erster Aufruf sagt es; wer keinen macht, dem sagt es die App.</summary>
    public void Lebe()
    {
        if (Lebt) return;
        Lebt = true;
        var l = wartend.ToArray();
        wartend.Clear();
        // Einen Takt später: Der erste Aufruf kommt aus demselben Skript, das die Zuhörer erst noch anmeldet.
        if (l.Length > 0) _ = Task.Delay(30).ContinueWith(_ => huelle.Hauptfaden(() => { foreach (var (n, d) in l) Melde(n, d); }), TaskScheduler.Default);
        BeiLeben();
    }

    private void Melde(string name, Wert daten)
    {
        if (Lebt) { sende(Wert.L(name, daten).Json()); return; }
        if (name.EndsWith(".pegel", StringComparison.Ordinal) || name == "verstand.strom") return;
        wartend.Add((name, daten));
        if (wartend.Count > 60) wartend.RemoveAt(0);
    }
}
