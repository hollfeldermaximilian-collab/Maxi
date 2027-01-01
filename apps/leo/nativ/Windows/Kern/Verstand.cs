namespace Leo;

/// <summary>Was während eines Laufs zur Seite geht.</summary>
public abstract record Laufereignis
{
    /// <summary>Rohes Ereignis des Modells, wie es die Schnittstelle liefert (<c>content_block_delta</c> …).</summary>
    public sealed record Strom(Wert E) : Laufereignis;
    /// <summary>Das Modell möchte ein Werkzeug der Seite benutzen. Die Antwort kommt über <c>Antwort</c>.</summary>
    public sealed record Werkzeug(string Id, string Name, Wert Eingabe) : Laufereignis;
    /// <summary>Ende, mit Fehler oder ohne.</summary>
    public sealed record Ende(Lauffehler? Fehler) : Laufereignis;
}

/// <summary><c>code</c> wie bei <c>sample</c> auf claude.ai; leer heißt: nur der Satz zählt.</summary>
public sealed class Lauffehler(string code, string satz) : Exception(satz)
{
    public string Code { get; } = code;
    public string Satz { get; } = satz;
    public Wert Wert => Wert.O(("code", Code), ("satz", Satz));
    public static Lauffehler Abgebrochen => new("cancelled", "Abgebrochen.");
    public static Lauffehler Kontingent => new("rate_limited", "Das Kontingent ist vorerst erschöpft.");
    public static Lauffehler Netz => new("netz", "Es besteht keine Netzverbindung.");
    public static Lauffehler Aus(Exception e) => e switch
    {
        Lauffehler f => f,
        OperationCanceledException => Abgebrochen,
        LeoFehler f => f.Code == "abgebrochen" ? Abgebrochen : new(f.Code == "netz" ? "netz" : "", f.Satz),
        HttpRequestException or IOException => Netz,
        _ => new("", LeoFehler.Aus(e).Satz)
    };
}

public sealed record Verstandsstand(string Art, string Name, bool Bereit, string Hinweis = "")
{
    public Wert Wert => Wert.O(("art", Art), ("name", Name), ("bereit", Bereit), ("hinweis", Hinweis));
    public static readonly Verstandsstand Keiner = new("", "", false, "Noch kein Verstand eingerichtet. Feste Befehle gehen auch so.");
}

/// <summary>Eine Quelle für Antworten: Claude Code, der eigene Schlüssel für Claude oder der für OpenAI.</summary>
public interface IVerstandsquelle
{
    string Art { get; }
    /// <summary><c>true</c>: Die Seite führt Werkzeuge aus und fragt selbst weiter. <c>false</c>: Die Quelle führt die Schleife und meldet Werkzeugrufe.</summary>
    bool SeiteFuehrt { get; }
    Task<Verstandsstand> Stand();
    void Beginne(string lauf, Wert anfrage, Action<Laufereignis> melde);
    void Antwort(string lauf, string id, string inhalt, bool fehler) { }
    void Halt(string lauf);
    void Vorwaermen(Wert anfrage) { }
}

/// <summary>Wählt die beste bereite Quelle, führt Buch über laufende Anfragen und bündelt Ereignisse für die Seite.</summary>
public sealed class Verstand(IReadOnlyList<IVerstandsquelle> quellen, Action<string, Wert> melde, int buendelMs = 25)
{
    private sealed class Lauf(IVerstandsquelle q) { public readonly IVerstandsquelle Quelle = q; public List<Wert> Wartend = []; public bool Geplant, Kam; }
    private readonly Lock sperre = new();
    private readonly Dictionary<string, Lauf> laeufe = [];
    private readonly Dictionary<string, (IVerstandsquelle Quelle, Verstandsstand Stand, DateTime Zeit)> zuletzt = [];

    public void Vergiss() { lock (sperre) zuletzt.Clear(); }
    /// <summary>Erste bereite Quelle in der festgelegten Reihenfolge; ist keine bereit, der Stand der ersten mit ihrem Hinweis.</summary>
    public async Task<Verstandsstand> Stand(bool frisch = true) => (await Waehle(frisch)).Stand;

    /// <summary>Dasselbe, dazu beide Anbieter einzeln. So weiß die Seite, wen sie womit beauftragen kann.</summary>
    public async Task<Wert> StandAlle()
    {
        var o = Waehle(true, "openai", true);
        var c = (await Waehle(true, "claude", true).ConfigureAwait(false)).Stand;
        var openai = (await o.ConfigureAwait(false)).Stand;
        return (c.Bereit || !openai.Bereit ? c : openai).Wert.Mit("gehirne", Wert.O(("openai", openai.Wert), ("claude", c.Wert)));
    }

    /// <summary>Zu welchem Anbieter eine Quelle gehört.</summary>
    private static string Gehirn(IVerstandsquelle q) => q.Art == "openai" ? "openai" : "claude";

    /// <param name="gehirn">Der gewünschte Anbieter kommt zuerst an die Reihe; der andere nur, wenn er nicht kann und <paramref name="nur"/> es nicht verbietet.</param>
    private async Task<(IVerstandsquelle? Quelle, Verstandsstand Stand)> Waehle(bool frisch, string gehirn = "", bool nur = false)
    {
        // OpenAI steht nie im Gedächtnis: Das Tageslimit kann jederzeit erreicht sein, und nachsehen kostet nichts.
        lock (sperre) if (!frisch && gehirn != "openai" && zuletzt.TryGetValue(gehirn, out var z) && DateTime.UtcNow - z.Zeit < TimeSpan.FromMinutes(10)) return (z.Quelle, z.Stand);
        var folge = gehirn.Length == 0 ? quellen : [.. quellen.Where(q => Gehirn(q) == gehirn), .. nur ? [] : quellen.Where(q => Gehirn(q) != gehirn)];
        Verstandsstand? erste = null;
        foreach (var q in folge)
        {
            var s = await q.Stand().ConfigureAwait(false);
            if (s.Bereit)
            {
                if (q.Art != "openai" && (gehirn.Length == 0 || Gehirn(q) == gehirn)) lock (sperre) zuletzt[gehirn] = (q, s, DateTime.UtcNow);
                return (q, s);
            }
            if (erste is null && s.Art.Length > 0) erste = s;
        }
        lock (sperre) zuletzt.Remove(gehirn);
        return (null, erste ?? Verstandsstand.Keiner);
    }

    /// <summary>Beginnt einen Lauf und kehrt sofort zurück. Alles Weitere kommt als Ereignis.
    /// <c>anfrage.gehirn</c> nennt den gewünschten Anbieter, <c>anfrage.nur</c> verbietet den anderen.</summary>
    public async Task<Wert> Senden(string lauf, Wert anfrage)
    {
        lock (sperre) if (laeufe.ContainsKey(lauf)) throw LeoFehler.Fehler("Diese Anfrage läuft schon.");
        var (q, s) = await Waehle(false, anfrage["gehirn"].Text is "openai" or "claude" ? anfrage["gehirn"].Text! : "", anfrage["nur"].Ja == true).ConfigureAwait(false);
        if (q is null) throw LeoFehler.NichtDa(s.Hinweis.Length == 0 ? Verstandsstand.Keiner.Hinweis : s.Hinweis);
        lock (sperre) laeufe[lauf] = new Lauf(q);
        q.Beginne(lauf, anfrage, e => Nimm(lauf, e));
        return Wert.O(("art", q.Art), ("schleife", q.SeiteFuehrt ? "seite" : "dort"), ("name", s.Name), ("gehirn", Gehirn(q)));
    }

    private void Nimm(string lauf, Laufereignis e)
    {
        // Die Sperre hält auch das Melden zusammen, damit die Reihenfolge der Bündel stimmt.
        lock (sperre)
        {
            if (!laeufe.TryGetValue(lauf, out var l)) return;
            switch (e)
            {
                case Laufereignis.Strom s:
                    l.Wartend.Add(s.E);
                    if (!l.Kam && s.E["type"].Text == "content_block_delta") { l.Kam = true; Leere(lauf, l); return; }
                    if (l.Geplant) return;
                    l.Geplant = true;
                    _ = Task.Delay(buendelMs).ContinueWith(_ => { lock (sperre) Leere(lauf, l); }, TaskScheduler.Default);
                    break;
                case Laufereignis.Werkzeug w:
                    Leere(lauf, l);
                    melde("verstand.werkzeug", Wert.O(("lauf", lauf), ("id", w.Id), ("name", w.Name), ("eingabe", w.Eingabe)));
                    break;
                case Laufereignis.Ende f:
                    Leere(lauf, l);
                    laeufe.Remove(lauf);
                    melde("verstand.ende", Wert.O(("lauf", lauf), ("fehler", f.Fehler?.Wert ?? default)));
                    break;
            }
        }
    }
    private void Leere(string lauf, Lauf l)
    {
        l.Geplant = false;
        if (l.Wartend.Count == 0) return;
        var w = l.Wartend;
        l.Wartend = [];
        melde("verstand.strom", Wert.O(("lauf", lauf), ("e", w)));
    }

    private IVerstandsquelle? Quelle(string lauf) { lock (sperre) return laeufe.GetValueOrDefault(lauf)?.Quelle; }
    public void Antwort(string lauf, string id, string inhalt, bool fehler) => Quelle(lauf)?.Antwort(lauf, id, inhalt, fehler);
    public void Halt(string lauf) => Quelle(lauf)?.Halt(lauf);
    public async Task Vorwaermen(Wert anfrage) => (await Waehle(false, anfrage["gehirn"].Text ?? "").ConfigureAwait(false)).Quelle?.Vorwaermen(anfrage);
}

public static class Modellname
{
    /// <summary>Aus der Kennung des Dienstes wird ein sprechbarer Name mit Fassung. Unbekanntes bleibt, wie es ist.</summary>
    public static string Lesbar(string id)
    {
        var t = id.Split('-');
        if (t.Length >= 2 && t[0] == "gpt") return $"GPT-{t[1]}" + string.Concat(t.Skip(2).Where(x => x.Length > 0 && !int.TryParse(x, out _)).Select(x => $" {char.ToUpperInvariant(x[0])}{x[1..]}"));
        if (t.Length < 3 || t[0] != "claude" || t[1].Length == 0) return id;
        var zahlen = t.Skip(2).TakeWhile(x => x.Length <= 2 && int.TryParse(x, out _)).ToList();
        return $"Claude {char.ToUpperInvariant(t[1][0])}{t[1][1..]}" + (zahlen.Count == 0 ? "" : " " + string.Join('.', zahlen));
    }
}
