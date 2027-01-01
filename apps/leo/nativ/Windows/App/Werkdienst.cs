namespace Leo;

/// <summary>
/// Arbeiten am Rechner mit Dateien und Befehlen, in einem eigenen Vorgang neben dem Gespräch. Was er darf, steht in <see cref="Werkregel"/>, was er tat, in <see cref="Werkraum"/>.
/// Ohne installiertes Claude Code führt die Seite die Schleife selbst und nutzt nur die Handgriffe über <c>werk.tu</c>; Befehle gibt es dann keine.
/// </summary>
internal sealed class Werkdienst : IDisposable
{
    private static readonly string ablage = Path.Combine(Orte.Eigene, "werk");
    private readonly Huelle huelle;
    private readonly Action<Action> hauptfaden;
    private readonly Werkraum raum = new(ablage, Orte.Zuhause, p => Aufsonder(() => Dateidienst.InDenPapierkorb(p)), (ort, alt) => Aufsonder(() => Papierkorb.Hole(ort, alt)));
    private (string Id, Werkvorgang V)? lauf;
    private string buch = "";
    private ((string Pfad, IReadOnlySet<string> Schalter, IReadOnlyDictionary<string, string> Umgebung) P, DateTime Um)? gefunden;

    public Werkdienst(Huelle h, Action<Action> hauptfaden)
    {
        (huelle, this.hauptfaden) = (h, hauptfaden);
        _ = Task.Run(raum.RaeumeAuf);
        h.Biete("werk.stand", async _ =>
        {
            var p = await Programm();
            var w = Wert.O(("claude", p is not null), ("laeuft", lauf is not null));
            return raum.Zurueckbar is { } z ? w.Mit("zurueck", Wert.O(("auftrag", z.Auftrag), ("zahl", z.Zahl), ("zeit", z.Zeit))) : w;
        });
        h.Biete("werk.beginne", async a =>
        {
            string id = a.Pflicht("id", "die Kennung"), t = a.Pflicht("auftrag", "der Auftrag"), r = a.Pflicht("regeln", "die Anweisung");
            var p = await Programm() ?? throw LeoFehler.NichtDa("Claude Code ist auf diesem PC nicht eingerichtet.");
            lauf?.V.Halt();
            raum.Beginne(id, t);
            buch = id;
            Beginne(id, new(t, r, Lage(a)), p, 0);
            return Wert.Leer;
        });
        h.Biete("werk.antwort", a => { lauf?.V.Antworte(a.Pflicht("frage", "welche Frage"), a["ja"].Ja == true, a["text"].Text ?? ""); return Wert.Leer; });
        h.Biete("werk.dazu", a =>
        {
            if (lauf is not { } l) return Wert.O(("angekommen", false));
            l.V.Dazu(a.Pflicht("text", "was dazukommt"));
            return Wert.O(("angekommen", true));
        });
        // Was gerade läuft, läuft zu Ende. Danach wartet alles, bis es weitergeht.
        h.Biete("werk.pause", a => { lauf?.V.Pause(a["an"].Ja ?? true); return Wert.O(("laeuft", lauf is not null)); });
        h.Biete("werk.halt", _ => { var l = lauf; lauf = null; l?.V.Halt(); return Wert.Leer; });
        h.Biete("werk.tu", async a =>
        {
            string id = a.Pflicht("id", "die Kennung"), n = a.Pflicht("name", "welcher Handgriff");
            if (buch != id) { raum.Beginne(id, a["auftrag"].Text ?? ""); buch = id; }
            var (antwort, satz) = await Task.Run(() => raum.Tu(n, a["eingabe"], Lage(a)));
            return Wert.O(("antwort", antwort), ("satz", satz));
        });
        h.Biete("werk.zurueck", async _ =>
        {
            if (lauf is not null) throw LeoFehler.Fehler("Ich arbeite noch daran.");
            var (getan, geblieben) = await Task.Run(raum.NimmZurueck);
            return Wert.O(("getan", Wert.Liste(getan.Select(t => (Wert)t))), ("geblieben", Wert.Liste(geblieben.Select(t => (Wert)t))));
        });
    }
    public void Dispose() => lauf?.V.Halt();

    /// <summary>Der Papierkorb will einen Faden, wie ihn die Shell braucht.</summary>
    private static T Aufsonder<T>(Func<T> f) => Nebenbei.Tu(f).GetAwaiter().GetResult();
    private static Werkregel.Lage Lage(Wert a) => new Werkregel.Lage(Orte.Zuhause) with { Streng = a["streng"].Ja == true, Netz = a["netz"].Ja == true };

    private void Beginne(string id, Werkvorgang.Auftrag a, (string Pfad, IReadOnlySet<string> Schalter, IReadOnlyDictionary<string, string> Umgebung) p, int modell)
    {
        void sag(string art, params (string, Wert)[] w) => huelle.MeldeSpaeter("werk.neu", Wert.O([("id", id), ("art", art), .. w]));
        var v = new Werkvorgang((p.Pfad, p.Schalter), p.Umgebung, ablage, a, raum, e =>
        {
            switch (e)
            {
                case Werkvorgang.Ereignis.Schritt s: sag("schritt", ("text", s.Text)); break;
                case Werkvorgang.Ereignis.Sagt s: sag("sagt", ("text", s.Text)); break;
                case Werkvorgang.Ereignis.Frage f: sag("frage", ("frage", f.Id), ("was", f.Was), ("worum", f.Worum)); break;
                case Werkvorgang.Ereignis.Werkzeug w: sag("werkzeug", ("frage", w.Id), ("name", w.Name), ("eingabe", w.Eingabe)); break;
                case Werkvorgang.Ereignis.Ende z:
                    hauptfaden(() =>
                    {
                        if (lauf?.Id != id) return;
                        lauf = null;
                        // Nicht jedes Konto hat jedes Modell. Dann das nächste, von vorn: Getan ist da noch nichts.
                        if (z.Fehler?.Code == "modell" && modell + 1 < ClaudeCodeQuelle.Modelle.Count) try { Beginne(id, a, p, modell + 1); return; } catch (LeoFehler) { }
                        huelle.Melde("werk.neu", Wert.O(("id", id), ("art", "ende"), ("text", z.Text), ("fehler", z.Fehler?.Wert ?? Wert.Nichts), ("geaendert", Wert.Liste(raum.Geaendert.Select(s => Wert.O(("art", s.Art), ("pfad", s.Pfad)))))));
                    });
                    break;
            }
        }, modell);
        lauf = (id, v);
        try { v.Beginne(); } catch { lauf = null; throw; }
    }
    /// <summary>Wo Claude Code liegt und was es versteht. Nachgesehen wird höchstens alle zehn Minuten.</summary>
    private async Task<(string Pfad, IReadOnlySet<string> Schalter, IReadOnlyDictionary<string, string> Umgebung)?> Programm()
    {
        if (gefunden is { } g && (DateTime.UtcNow - g.Um).TotalMinutes < 10 && File.Exists(g.P.Pfad)) return g.P;
        if (await ClaudeCodeQuelle.Fuer(ablage) is not { } p || !Werkvorgang.Reicht(p.Schalter)) return null;
        gefunden = (p, DateTime.UtcNow);
        return p;
    }
}
