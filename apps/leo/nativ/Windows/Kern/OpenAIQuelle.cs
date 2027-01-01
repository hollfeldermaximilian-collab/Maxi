using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text.RegularExpressions;

namespace Leo;

/// <summary>Was OpenAI am Tag kostet. Gerechnet wird mit dem Verbrauch, den der Dienst selbst meldet, und der Preisliste unten; abgebrochene Antworten sind geschätzt und so gekennzeichnet.
/// In der Datei stehen nur Zahlen und Modellnamen, nie Schlüssel oder Inhalte.</summary>
public sealed partial class Kostenbuch
{
    /// <summary>Dollar je eine Million Tokens: Eingabe, Ausgabe, aus dem Zwischenspeicher gelesen, für zwölf Stunden hineingeschrieben. Stand der Preisliste: Dezember 2026.</summary>
    internal static readonly (string Modell, double Ein, double Aus, double Gelesen, double Geschrieben)[] Preise =
        [("gpt-6.3-astra", 8, 40, 0.40, 20), ("gpt-6.2-sol", 2, 10, 0.10, 5), ("gpt-6.1-terra", 1, 5, 0.05, 2.5), ("gpt-6-luna", 0.10, 0.50, 0.01, 0.25)];
    private const double suche = 0.01;
    public const double GrenzeVorgabe = 5, Hoechstens = 100;

    public readonly record struct Tag(double Dollar, int Anfragen, double Ein, double Aus, int Suchen, bool Geschaetzt)
    {
        internal static Tag Lies(Wert w) => new(Math.Max(0, w["dollar"].Zahl ?? 0), w["anfragen"].Ganz ?? 0, w["ein"].Zahl ?? 0, w["aus"].Zahl ?? 0, w["suchen"].Ganz ?? 0, w["geschaetzt"].Ja ?? false);
        internal Wert Wert => Leo.Wert.O(("dollar", Dollar), ("anfragen", Anfragen), ("ein", Ein), ("aus", Aus), ("suchen", Suchen), ("geschaetzt", Geschaetzt));
    }

    private readonly Lock sperre = new();
    private readonly string? datei;
    private readonly Func<DateTime> jetzt;
    private readonly SortedDictionary<string, Tag> tage = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> modelle = [];
    private double grenze = GrenzeVorgabe;
    private (double Zahl, DateTime Zeit)? gelesenZuletzt;

    public Kostenbuch(string? datei, Func<DateTime>? jetzt = null)
    {
        this.datei = datei;
        this.jetzt = jetzt ?? (() => DateTime.Now);
        Wert w = default;
        try { if (datei is not null && File.Exists(datei)) w = Leo.Wert.Versuche(File.ReadAllText(datei)) ?? default; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        foreach (var (t, v) in w["tage"].Felder) if (t.Length == 10) tage[t] = Tag.Lies(v);
        if (w["grenze"].Zahl is { } g && double.IsFinite(g)) grenze = Math.Clamp(g, 0, Hoechstens);
        foreach (var a in arten) if (w["modelle"][a].Wort is { } m && Brauchbar(m)) modelle[a] = m;
    }
    private static readonly string[] arten = ["gespraech", "stark"];
    private static string Schluessel(DateTime d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    [GeneratedRegex("^[a-z0-9][a-z0-9.:_-]{2,60}$")] private static partial Regex Namensform();
    private static bool Brauchbar(string m) => Namensform().IsMatch(m);

    public double Grenze { get { lock (sperre) return grenze; } }
    public Tag Heute { get { lock (sperre) return tage.GetValueOrDefault(Schluessel(jetzt())); } }
    public bool Erschoepft { get { lock (sperre) return tage.GetValueOrDefault(Schluessel(jetzt())).Dollar >= grenze; } }
    public string? Modell(string art) { lock (sperre) return modelle.GetValueOrDefault(art); }

    /// <summary>Der teuerste bekannte Preis gilt, wenn ein Modell nicht in der Liste steht: lieber zu hoch gerechnet als zu niedrig.</summary>
    private static (double Ein, double Aus, double Gelesen, double Geschrieben, bool Bekannt) Preis(string modell)
    {
        foreach (var p in Preise) if (modell.StartsWith(p.Modell, StringComparison.Ordinal)) return (p.Ein, p.Aus, p.Gelesen, p.Geschrieben, true);
        return (Preise[0].Ein, Preise[0].Aus, Preise[0].Gelesen, Preise[0].Geschrieben, false);
    }

    /// <summary>Bucht den gemeldeten Verbrauch einer Antwort.</summary>
    public void Buche(string modell, Wert u, int suchen)
    {
        var p = Preis(modell);
        double ein = u["input_tokens"].Zahl ?? 0, aus = u["output_tokens"].Zahl ?? 0;
        var gelesen = Math.Min(ein, u["input_tokens_details"]["cached_tokens"].Zahl ?? 0);
        var neu = Math.Min(ein - gelesen, u["input_tokens_details"]["cache_write_tokens"].Zahl ?? 0);
        // Ab 272 000 Tokens Eingabe kostet alles mehr.
        var lang = ein > 272_000;
        lock (sperre) gelesenZuletzt = (gelesen + neu, jetzt());
        Trage(((ein - gelesen - neu) * p.Ein + gelesen * p.Gelesen + neu * p.Geschrieben) * (lang ? 2 : 1) / 1e6 + aus * p.Aus * (lang ? 1.5 : 1) / 1e6 + suchen * suche, ein, aus, suchen, !p.Bekannt);
    }
    /// <summary>Eine abgebrochene Antwort meldet keinen Verbrauch, bezahlt wird sie trotzdem.</summary>
    public void Schaetze(string modell, int bytesEin, int zeichenAus, int suchen)
    {
        var p = Preis(modell);
        double ein = bytesEin / 4.0, aus = zeichenAus / 3.5 + 40, gelesen;
        lock (sperre) gelesen = gelesenZuletzt is { } z && (jetzt() - z.Zeit).TotalSeconds < 43_000 ? Math.Min(ein, z.Zahl) : 0;
        Trage(((ein - gelesen) * p.Ein + gelesen * p.Gelesen + aus * p.Aus) / 1e6 + suchen * suche, ein, aus, suchen, true);
    }
    private void Trage(double d, double ein, double aus, int suchen, bool geschaetzt)
    {
        lock (sperre)
        {
            var h = Schluessel(jetzt());
            var t = tage.GetValueOrDefault(h);
            tage[h] = new(t.Dollar + d, t.Anfragen + 1, t.Ein + ein, t.Aus + aus, t.Suchen + suchen, t.Geschaetzt || geschaetzt);
            while (tage.Count > 62) tage.Remove(tage.Keys.First());
            Sichere();
        }
    }

    /// <summary>Nur, was der Nutzer selbst verlangt hat, ändert Grenze oder Modell.</summary>
    public void Stelle(Wert a)
    {
        lock (sperre)
        {
            if (a["grenze"].Zahl is { } g)
            {
                if (!double.IsFinite(g) || g < 0 || g > Hoechstens) throw LeoFehler.Fehler($"Das Tageslimit geht von 0 bis {Hoechstens:0} Dollar.");
                grenze = g;
            }
            foreach (var art in arten)
            {
                if (a[art].IstNichts) continue;
                if (a[art].Wort is not { } m) { modelle.Remove(art); continue; }
                if (!Brauchbar(m)) throw LeoFehler.Fehler("Diesen Modellnamen kann ich nicht verwenden.");
                modelle[art] = m;
            }
            Sichere();
        }
    }
    private void Sichere()
    {
        if (datei is null) return;
        var w = Leo.Wert.O(("grenze", grenze), ("modelle", modelle.ToDictionary(x => x.Key, x => (Wert)x.Value)), ("tage", tage.ToDictionary(x => x.Key, x => x.Value.Wert)));
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(datei)!);
            File.WriteAllBytes(datei + ".neu", w.Daten(true));
            File.Move(datei + ".neu", datei, true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }
    public Wert Wert
    {
        get
        {
            lock (sperre)
            {
                var h = Schluessel(jetzt());
                return Leo.Wert.O(("heute", tage.GetValueOrDefault(h).Wert), ("monat", tage.Where(x => x.Key.StartsWith(h[..7], StringComparison.Ordinal)).Sum(x => x.Value.Dollar)), ("grenze", grenze));
            }
        }
    }
}

/// <summary>Verstand über OpenAI, mit dem Schlüssel des Nutzers und der Responses API. Die Seite merkt davon nichts: Anfrage und Strom werden hier in die Form übersetzt,
/// die auch Claude spricht. Der Schlüssel bleibt hier und kommt nie in die Seite, in Fehlertexte oder ins Protokoll.</summary>
public sealed class OpenAIQuelle(Kostenbuch buch, Func<string?> schluessel, HttpMessageHandler? transport = null, Uri? adresse = null, Func<double, CancellationToken, Task>? warte = null) : IVerstandsquelle
{
    /// <summary>Je Aufgabe das eingestellte Modell zuerst, dann was stattdessen geht, falls der Schlüssel es nicht darf.</summary>
    private static readonly Dictionary<string, string[]> folge = new() { ["gespraech"] = ["gpt-6.1-terra", "gpt-6.2-sol", "gpt-6-luna"], ["stark"] = ["gpt-6.2-sol", "gpt-6.1-terra"] };
    public string Art => "openai";
    public bool SeiteFuehrt => true;
    public Kostenbuch Buch => buch;

    private readonly HttpClient netz = new(transport ?? Netz.Neu()) { BaseAddress = adresse ?? new Uri("https://api.openai.com"), Timeout = Timeout.InfiniteTimeSpan };
    private readonly Func<double, CancellationToken, Task> warte = warte ?? ((s, c) => Task.Delay(TimeSpan.FromSeconds(s), c));
    private readonly Lock sperre = new();
    private readonly Dictionary<string, CancellationTokenSource> laeufe = [];
    private readonly HashSet<string> gesperrt = [], schlicht = [];
    private string benutzt = "";
    private (string Schluessel, Lauffehler? Fehler)? geprueft;
    private static readonly TimeSpan leerlauf = TimeSpan.FromSeconds(60);
    /// <summary>Ohne Guthaben lehnt OpenAI jede Frage ab. Zehn Minuten lang fragt Leo deshalb gar nicht erst, sonst wartet jeder Satz auf die Absage.</summary>
    private long leerBis;
    private const long Leerpause = 600_000;

    private List<string> Modelle(string art)
    {
        List<string> l = [.. folge[art]];
        if (buch.Modell(art) is { } m) { l.Remove(m); l.Insert(0, m); }
        return l;
    }
    private string Modell(string art) { var l = Modelle(art); lock (sperre) return l.Find(m => !gesperrt.Contains(m)) ?? l[0]; }

    public Task<Verstandsstand> Stand()
    {
        if (schluessel() is not { Length: > 0 } k) return Task.FromResult(new Verstandsstand("", "", false));
        var erstes = Modell("gespraech");
        lock (sperre)
        {
            var name = Modellname.Lesbar(benutzt.Length == 0 ? erstes : benutzt);
            return Task.FromResult(geprueft is { Fehler: { } f } g && g.Schluessel == k ? new Verstandsstand(Art, name, false, f.Satz)
                : leerBis > Environment.TickCount64 ? new Verstandsstand(Art, name, false, Leersatz)
                : buch.Erschoepft ? new Verstandsstand(Art, name, false, Grenzsatz(buch.Grenze)) : new Verstandsstand(Art, name, true));
        }
    }
    private const string Leersatz = "Das Guthaben bei OpenAI ist aufgebraucht.";
    private static string Grenzsatz(double g) => $"Das Tageslimit für OpenAI ist erreicht, {Math.Round(g, 2).ToString(CultureInfo.GetCultureInfo("de-DE"))} Dollar.";

    /// <summary>Ein Schlüssel ohne Ränder und Umbrüche, oder ein Satz, was daran nicht stimmt.</summary>
    public static string Sauber(string k)
    {
        var t = k.Trim();
        if (!t.StartsWith("sk-", StringComparison.Ordinal) || t.Length is <= 20 or >= 400 || t.Any(c => c is <= ' ' or > '~')) throw LeoFehler.Fehler("Das sieht nicht nach einem Schlüssel von OpenAI aus. Er beginnt mit „sk-“.");
        return t;
    }

    /// <summary>Fragt den Dienst einmal nach der Liste der Modelle. Das kostet nichts, prüft den Schlüssel und hält die Verbindung warm.</summary>
    public async Task Pruefe(string k)
    {
        HttpResponseMessage a;
        using var frist = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        try { a = await netz.SendAsync(Anfrage("/v1/models", k, null), frist.Token).ConfigureAwait(false); }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException) { throw new LeoFehler("netz", "Es besteht keine Netzverbindung."); }
        using (a)
        {
            var text = await Netz.Alles(a, frist.Token, 400_000).ConfigureAwait(false);
            if (a.StatusCode == HttpStatusCode.OK)
            {
                var da = (Wert.Versuche(text)?["data"].Elemente ?? []).Select(x => x["id"].Text).ToHashSet();
                lock (sperre)
                {
                    if (da.Count > 0) { gesperrt.Clear(); gesperrt.UnionWith(folge.Values.SelectMany(x => x).Where(x => !da.Contains(x))); }
                    geprueft = (k, null);
                }
                return;
            }
            var f = Fehler((int)a.StatusCode, text);
            // Ein Schlüssel mit engen Rechten darf die Liste nicht lesen, antworten aber schon.
            if (a.StatusCode == HttpStatusCode.Forbidden && f.Code != "schluessel") { lock (sperre) geprueft = (k, null); return; }
            if (f.Code == "schluessel") lock (sperre) geprueft = (k, f);
            throw LeoFehler.NichtErlaubt(f.Satz);
        }
    }
    public void Vergiss() { lock (sperre) { geprueft = null; gesperrt.Clear(); benutzt = ""; leerBis = 0; } }
    /// <summary>Der Nutzer hat aufgeladen: Die nächste Frage geht wieder zu OpenAI.</summary>
    public void Nochmal() { lock (sperre) leerBis = 0; }

    /// <summary>Nur die Leitung wird geöffnet; vorab etwas zu rechnen würde Geld kosten.</summary>
    public void Vorwaermen(Wert anfrage) { if (schluessel() is { Length: > 0 } k && !buch.Erschoepft) _ = Pruefe(k).ContinueWith(t => _ = t.Exception, TaskScheduler.Default); }

    private static HttpRequestMessage Anfrage(string pfad, string k, byte[]? koerper)
    {
        var r = new HttpRequestMessage(koerper is null ? HttpMethod.Get : HttpMethod.Post, pfad);
        r.Headers.Authorization = new AuthenticationHeaderValue("Bearer", k);
        if (koerper is not null) r.Content = new ByteArrayContent(koerper) { Headers = { ContentType = new MediaTypeHeaderValue("application/json") } };
        return r;
    }

    // ---- Anfrage übersetzen

    /// <summary>Nur bekannte Felder gehen hinaus. Gespeichert wird bei OpenAI nichts (<c>store: false</c>).</summary>
    /// <param name="schlicht">Ohne Denkstufe, Ausführlichkeit und Zwischenspeicher, für Modelle, die das nicht kennen.</param>
    internal static Wert Koerper(Wert a, string modell, bool schlicht = false)
    {
        List<Wert> ein = [], werkzeuge = [];
        if (a["stabil"].Wort is { } b)
            ein.Add(Wert.O(("role", "developer"), ("content", Wert.L(Wert.O(("type", "input_text"), ("text", b), ("prompt_cache_breakpoint", schlicht ? default : Wert.O(("mode", "explicit"), ("ttl", "12h"))))))));
        var n = a["messages"].Elemente;
        var letzte = n.Count;
        for (var i = n.Count - 1; i >= 0; i--) if (n[i]["role"].Text == "user" && !n[i]["content"].Elemente.Any(x => x["type"].Text == "tool_result")) { letzte = i; break; }
        for (var i = 0; i < n.Count; i++)
        {
            // Das Veränderliche steht direkt vor der Frage. So bleibt das Beständige davor im Zwischenspeicher.
            if (i == letzte && a["wechselnd"].Wort is { } v) ein.Add(Wert.O(("role", "developer"), ("content", v)));
            ein.AddRange(Beitrag(n[i]));
        }
        foreach (var w in a["tools"].Elemente)
            werkzeuge.Add(Wert.O(("type", "function"), ("name", w["name"]), ("description", w["description"]), ("strict", false), ("parameters", w["input_schema"].IstObjekt ? w["input_schema"] : Wert.O(("type", "object"), ("properties", Wert.Leer)))));
        var netz = a["websuche"].Ja == true;
        if (netz) werkzeuge.Add(Wert.O(("type", "web_search"), ("user_location", Wert.O(("type", "approximate"), ("country", "DE"), ("timezone", "Europe/Berlin")))));
        var effort = a["effort"].Text is "none" or "low" or "medium" or "high" ? a["effort"] : "low";
        var einzeln = a["einzeln"].Ja == true || a["eigen"].Ja == true || a["ausfuehrlich"].Ja == true;
        return Wert.O(("model", modell), ("stream", true), ("store", false), ("input", ein), ("max_output_tokens", Math.Min(64_000, Math.Max(1_024, a["max_tokens"].Zahl ?? 16_000))),
            ("include", netz ? Wert.L("reasoning.encrypted_content", "web_search_call.action.sources") : Wert.L("reasoning.encrypted_content")),
            ("reasoning", schlicht ? default : Wert.O(("effort", effort))), ("text", schlicht ? default : Wert.O(("verbosity", einzeln ? "medium" : "low"))),
            ("prompt_cache_options", schlicht ? default : Wert.O(("mode", "explicit"))), ("tools", werkzeuge.Count > 0 ? werkzeuge : default(Wert)));
    }

    /// <summary>Ein Beitrag in der Form von Claude wird zu einem oder mehreren Stücken der Responses API.</summary>
    private static List<Wert> Beitrag(Wert m)
    {
        var rolle = m["role"].Text == "assistant" ? "assistant" : "user";
        var teile = m["content"].Elemente;
        if (teile.Count == 0) return m["content"].Text is { } s ? [Wert.O(("role", rolle), ("content", s))] : [];
        // Was das Modell selbst geschrieben hat, geht unverändert zurück, samt seiner verschlüsselten Gedanken.
        foreach (var t in teile) if (t["type"].Text == "openai") return [.. t["ausgabe"].Elemente];
        List<Wert> l = [], inhalt = [];
        void Leere()
        {
            if (inhalt.Count == 0) return;
            l.Add(rolle == "assistant" ? Wert.O(("role", "assistant"), ("content", string.Concat(inhalt.Select(x => x["text"].Text)))) : Wert.O(("role", "user"), ("content", Wert.Liste(inhalt))));
            inhalt = [];
        }
        foreach (var t in teile)
            switch (t["type"].Text)
            {
                case "text": if (t["text"].Text is { Length: > 0 } x) inhalt.Add(Wert.O(("type", "input_text"), ("text", x))); break;
                case "image": if (t["source"]["data"].Text is { } d) inhalt.Add(Wert.O(("type", "input_image"), ("detail", "auto"), ("image_url", $"data:{t["source"]["media_type"].Text ?? "image/jpeg"};base64,{d}"))); break;
                case "tool_use": Leere(); l.Add(Wert.O(("type", "function_call"), ("call_id", t["id"]), ("name", t["name"]), ("arguments", t["input"].IstObjekt ? t["input"].Json(true) : "{}"))); break;
                case "tool_result":
                    Leere();
                    var s = t["content"].Text ?? string.Join('\n', t["content"].Elemente.Select(y => y["text"].Text).Where(y => y is not null));
                    l.Add(Wert.O(("type", "function_call_output"), ("call_id", t["tool_use_id"]), ("output", (t["is_error"].Ja == true ? "Fehler: " : "") + (s.Length == 0 ? "Erledigt." : s))));
                    break;
            }
        Leere();
        return l;
    }

    // ---- Lauf

    public void Beginne(string lauf, Wert anfrage, Action<Laufereignis> melde)
    {
        var c = new CancellationTokenSource();
        lock (sperre) laeufe[lauf] = c;
        _ = Task.Run(async () =>
        {
            Lauffehler? f = null;
            try { await Lauf(anfrage, melde, c.Token).ConfigureAwait(false); }
            catch (Exception e) { f = c.IsCancellationRequested ? Lauffehler.Abgebrochen : e is OperationCanceledException ? new("netz", "Die Gegenstelle antwortet nicht.") : Lauffehler.Aus(e); }
            lock (sperre) laeufe.Remove(lauf);
            melde(new Laufereignis.Ende(f));
            c.Dispose();
        });
    }
    public void Halt(string lauf) { lock (sperre) laeufe.GetValueOrDefault(lauf)?.Cancel(); }

    private async Task Lauf(Wert a, Action<Laufereignis> melde, CancellationToken halt)
    {
        if (schluessel() is not { Length: > 0 } k) throw new Lauffehler("schluessel", "Es ist kein Schlüssel von OpenAI hinterlegt.");
        if (buch.Erschoepft) throw new Lauffehler("budget", Grenzsatz(buch.Grenze));
        var art = a["stufe"].Text == "stark" ? "stark" : "gespraech";
        var versuch = 0;
        while (true)
        {
            var m = Modell(art);
            bool einfach;
            lock (sperre) einfach = schlicht.Contains(m);
            var daten = Koerper(a, m, einfach).Daten(true);
            using var ruhe = CancellationTokenSource.CreateLinkedTokenSource(halt);
            ruhe.CancelAfter(leerlauf);
            HttpResponseMessage antwort;
            try { antwort = await netz.SendAsync(Anfrage("/v1/responses", k, daten), HttpCompletionOption.ResponseHeadersRead, ruhe.Token).ConfigureAwait(false); }
            // Eine eingeschlafene Verbindung reißt beim ersten Satz: einmal sofort neu.
            catch (HttpRequestException) when (versuch == 0) { versuch++; continue; }
            using (antwort)
            {
                var status = (int)antwort.StatusCode;
                if (status != 200)
                {
                    var text = await Netz.Alles(antwort, ruhe.Token).ConfigureAwait(false);
                    var f = Fehler(status, text);
                    lock (sperre)
                    {
                        if (f.Code == "schluessel") geprueft = (k, f);
                        if (f.Code == "guthaben") leerBis = Environment.TickCount64 + Leerpause;
                        if (f.Code == "modell" && Modelle(art).Exists(x => x != m && !gesperrt.Contains(x))) { gesperrt.Add(m); continue; }
                        if (status == 400 && KenntNicht(text) && schlicht.Add(m)) continue;
                    }
                    var pause = antwort.Headers.RetryAfter?.Delta?.TotalSeconds ?? 0.8;
                    if (versuch == 0 && f.Code != "guthaben" && status is (429 or 500 or 502 or 503 or 504) && pause <= 5) { versuch++; await warte(pause, halt).ConfigureAwait(false); continue; }
                    throw f;
                }
                var u = new Uebersetzer();
                void Schaetze() => buch.Schaetze(u.Modell.Length == 0 ? m : u.Modell, daten.Length, u.Zeichen, u.Suchen);
                try
                {
                    await foreach (var z in Netz.Zeilen(antwort, () => ruhe.CancelAfter(leerlauf), ruhe.Token).ConfigureAwait(false))
                    {
                        if (Netz.Nutzlast(z) is not { } n || Wert.Versuche(n) is not { } w) continue;
                        foreach (var e in u.Nimm(w)) melde(new Laufereignis.Strom(e));
                        if (u.Modell.Length > 0) lock (sperre) { benutzt = u.Modell; geprueft = (k, null); }
                    }
                    halt.ThrowIfCancellationRequested();
                }
                catch (Exception e)
                {
                    // OpenAI nimmt die Frage oft erst an und weist sie dann im Strom ab. Dann wurde nichts gerechnet und nichts berechnet.
                    var f = e as Lauffehler;
                    if (f?.Code == "guthaben") lock (sperre) leerBis = Environment.TickCount64 + Leerpause;
                    if (u.Verbrauch.IstObjekt) buch.Buche(u.Modell.Length == 0 ? m : u.Modell, u.Verbrauch, u.Suchen);
                    else if (u.Zeichen > 0 || u.Suchen > 0 || !Abgewiesen(f?.Code)) Schaetze();
                    throw;
                }
                lock (sperre) leerBis = 0;
                if (u.Verbrauch.IstObjekt) buch.Buche(u.Modell.Length == 0 ? m : u.Modell, u.Verbrauch, u.Suchen); else Schaetze();
                if (!u.Fertig) throw new Lauffehler("netz", "Die Verbindung riss mitten in der Antwort ab.");
                return;
            }
        }
    }

    // ---- Fehler

    private static bool Abgewiesen(string? code) => code is "guthaben" or "schluessel" or "modell" or "rate_limited" or "invalid_request" or "prompt_too_large" or "image_rejected";

    /// <summary>Ein Modell, das Denkstufe, Ausführlichkeit oder Zwischenspeicher nicht kennt, bekommt dieselbe Frage ohne diese Angaben.</summary>
    private static bool KenntNicht(string text)
    {
        var f = Wert.Versuche(text)?["error"] ?? default;
        var p = f["param"].Text ?? "";
        return f["code"].Text == "unsupported_parameter" || p.Contains("prompt_cache_breakpoint", StringComparison.Ordinal) || new[] { "reasoning", "text", "prompt_cache", "include" }.Any(x => p.StartsWith(x, StringComparison.Ordinal));
    }
    /// <summary>Verzweigt nach Status und Kennung, nie nach dem Wortlaut, und gibt den Wortlaut des Dienstes nicht weiter.</summary>
    internal static Lauffehler Fehler(int status, string text)
    {
        var w = Wert.Versuche(text) ?? default;
        var f = w["error"].IstObjekt ? w["error"] : w;
        return (f["code"].Text ?? "") switch
        {
            "insufficient_quota" or "credit_balance_exhausted" or "billing_hard_limit_reached" or "billing_not_active" => new("guthaben", Leersatz),
            "invalid_api_key" or "account_deactivated" or "incorrect_api_key_provided" => new("schluessel", "Der Schlüssel von OpenAI wird nicht angenommen. Bitte tragen Sie ihn neu ein."),
            "model_not_found" => new("modell", "Dieses Modell ist für den Schlüssel von OpenAI nicht freigeschaltet."),
            "context_length_exceeded" => new("prompt_too_large", "Das ist zu viel Text auf einmal."),
            "invalid_image" or "invalid_image_format" or "invalid_base64_image" or "image_too_large" or "image_too_small" or "image_parse_error" or "image_content_policy_violation" or "unsupported_image_media_type" => new("image_rejected", "Dieses Bild kann ich nicht lesen."),
            "content_policy_violation" or "bio_policy" or "misalignment_policy_violation" or "cyber_policy" or "moderation_blocked" => new("refused", "Dabei helfe ich nicht."),
            "rate_limit_exceeded" => new("rate_limited", "OpenAI nimmt gerade keine weiteren Fragen an."),
            "unsupported_country_region_territory" => new("dienst", "OpenAI ist von hier aus nicht erreichbar."),
            _ => (status, f["type"].Text ?? "") switch
            {
                (_, "insufficient_quota") or (402, _) => new("guthaben", Leersatz),
                (401, _) => new("schluessel", "Der Schlüssel von OpenAI wird nicht angenommen. Bitte tragen Sie ihn neu ein."),
                (403, _) => new("dienst", "Der Schlüssel von OpenAI darf das nicht."),
                (404, _) => new("modell", "Dieses Modell ist für den Schlüssel von OpenAI nicht freigeschaltet."),
                (413, _) => new("prompt_too_large", "Die Anfrage ist zu groß. Bitte ein kleineres Bild oder weniger Text."),
                (429, _) => new("rate_limited", "OpenAI nimmt gerade keine weiteren Fragen an."),
                (400 or 422, _) => new("invalid_request", "OpenAI hat die Anfrage abgelehnt."),
                _ => new("dienst", "OpenAI antwortet gerade nicht richtig.")
            }
        };
    }
}

/// <summary>Übersetzt den Strom der Responses API in die Ereignisse, die die Seite von Claude kennt.</summary>
internal sealed class Uebersetzer
{
    private sealed class Stueck(int nr, string art) { public readonly int Nr = nr; public readonly string Art = art; public bool Kam; }
    private int naechste;
    private readonly Dictionary<int, Stueck> offen = [];
    private readonly SortedDictionary<int, Wert> ausgabe = [];
    private string zwischen = "";
    private bool hatText, hatWerkzeug;
    public string Modell { get; private set; } = "";
    public bool Fertig { get; private set; }
    public Wert Verbrauch { get; private set; }
    public int Suchen { get; private set; }
    public int Zeichen { get; private set; }

    private Wert Neu(int i, string art, Wert block) { offen[i] = new(naechste++, art); return Wert.O(("type", "content_block_start"), ("index", offen[i].Nr), ("content_block", block)); }
    private static Wert Teil(int nr, Wert d) => Wert.O(("type", "content_block_delta"), ("index", nr), ("delta", d));
    private static Wert Zu(int nr) => Wert.O(("type", "content_block_stop"), ("index", nr));
    private static Wert Roh(string t) => Wert.O(("type", "input_json_delta"), ("partial_json", t));

    private IEnumerable<Wert> Schreibe(int i, string t)
    {
        if (t.Length == 0) yield break;
        if (!offen.ContainsKey(i)) yield return Neu(i, "text", Wert.O(("type", "text"), ("text", "")));
        var s = offen[i];
        s.Kam = true;
        Zeichen += t.Length;
        if (s.Art == "zwischen") { zwischen += t; yield return Teil(s.Nr, Wert.O(("type", "thinking_delta"), ("thinking", t))); }
        else { hatText = true; yield return Teil(s.Nr, Wert.O(("type", "text_delta"), ("text", t))); }
    }

    public List<Wert> Nimm(Wert w)
    {
        var i = w["output_index"].Ganz ?? 0;
        var item = w["item"];
        List<Wert> l = [];
        switch (w["type"].Text)
        {
            case "response.created":
                Modell = w["response"]["model"].Text ?? "";
                l.Add(Wert.O(("type", "message_start"), ("message", Wert.O(("model", Modell), ("content", Wert.L())))));
                break;
            case "response.output_item.added":
                switch (item["type"].Text)
                {
                    // Zwischenrufe („Ich sehe kurz nach“) sind nicht die Antwort und werden nicht vorgelesen.
                    case "message": l.Add(item["phase"].Text == "commentary" ? Neu(i, "zwischen", Wert.O(("type", "thinking"), ("thinking", ""))) : Neu(i, "text", Wert.O(("type", "text"), ("text", "")))); break;
                    case "function_call": hatWerkzeug = true; l.Add(Neu(i, "werkzeug", Wert.O(("type", "tool_use"), ("id", item["call_id"]), ("name", item["name"]), ("input", Wert.Leer)))); break;
                    case "web_search_call": l.Add(Neu(i, "suche", Wert.O(("type", "server_tool_use"), ("id", item["id"]), ("name", "web_search"), ("input", Wert.Leer)))); break;
                }
                break;
            case "response.output_text.delta" or "response.refusal.delta": l.AddRange(Schreibe(i, w["delta"].Text ?? "")); break;
            case "response.output_text.annotation.added":
                if (w["annotation"]["type"].Text == "url_citation" && offen.TryGetValue(i, out var z))
                    l.Add(Teil(z.Nr, Wert.O(("type", "citations_delta"), ("citation", Wert.O(("type", "web_search_result_location"), ("url", w["annotation"]["url"]), ("title", w["annotation"]["title"]))))));
                break;
            case "response.function_call_arguments.delta":
                if (w["delta"].Text is { Length: > 0 } d && offen.TryGetValue(i, out var r)) { r.Kam = true; Zeichen += d.Length; l.Add(Teil(r.Nr, Roh(d))); }
                break;
            case "response.output_item.done":
                ausgabe[i] = item;
                var kam = offen.TryGetValue(i, out var s) && s.Kam;
                if (item["type"].Text == "message" && !kam) { l.AddRange(Schreibe(i, string.Concat(item["content"].Elemente.Select(x => x["text"].Text ?? x["refusal"].Text)))); s = offen.GetValueOrDefault(i); }
                else if (item["type"].Text == "function_call" && !kam && s is not null) l.Add(Teil(s.Nr, Roh(item["arguments"].Wort ?? "{}")));
                else if (item["type"].Text == "web_search_call")
                {
                    var a = item["action"];
                    if (a.IstNichts || a["type"].Text == "search") Suchen++;
                    if (s is not null && (a["query"].Wort ?? a["queries"][0].Wort) is { } q) l.Add(Teil(s.Nr, Roh(Wert.O(("query", q)).Json())));
                }
                if (s is not null) { l.Add(Zu(s.Nr)); offen.Remove(i); }
                if (item["type"].Text == "web_search_call" && item["action"]["sources"].Elemente.Where(x => x["url"].Wort is not null).Take(12).Select(x => Wert.O(("url", x["url"]), ("title", x["title"].Wort ?? x["url"].Text ?? ""))).ToList() is { Count: > 0 } quellen)
                    l.Add(Wert.O(("type", "ion_quellen"), ("quellen", quellen)));
                break;
            case "response.completed" or "response.incomplete":
                var antwort = w["response"];
                Verbrauch = antwort["usage"];
                if (antwort["model"].Wort is { } m) Modell = m;
                // Nur ein Zwischenruf und sonst nichts: Dann war er die Antwort.
                if (!hatText && !hatWerkzeug && zwischen.Length > 0) { l.AddRange(Schreibe(1_000, zwischen)); l.Add(Zu(offen[1_000].Nr)); }
                if (hatWerkzeug)
                {
                    // Die eigenen Stücke des Modells reisen mit den Ergebnissen zurück, sonst verliert es den Faden.
                    l.Add(Neu(1_001, "eigen", Wert.O(("type", "openai"), ("ausgabe", ausgabe.Count == 0 ? antwort["output"] : Wert.Liste(ausgabe.Values)))));
                    l.Add(Zu(offen[1_001].Nr));
                }
                var stopp = antwort["incomplete_details"]["reason"].Text switch { "max_output_tokens" => "max_tokens", "content_filter" => "refusal", _ => hatWerkzeug ? "tool_use" : "end_turn" };
                Fertig = true;
                l.Add(Wert.O(("type", "message_delta"), ("delta", Wert.O(("stop_reason", stopp)))));
                l.Add(Wert.O(("type", "message_stop")));
                break;
            case "response.failed":
                Verbrauch = w["response"]["usage"];
                throw OpenAIQuelle.Fehler(0, Wert.O(("error", w["response"]["error"])).Json());
            case "error": throw OpenAIQuelle.Fehler(0, w.Json());
        }
        return l;
    }
}
