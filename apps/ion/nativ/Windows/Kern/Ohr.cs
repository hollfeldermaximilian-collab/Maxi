namespace Ion;

/// <summary><c>Stimme</c>: nur sprechen. <c>Lauschen</c>: nur Mikrofon, sparsam. <c>Gespraech</c>: beides mit Echounterdrückung, damit Ion sich nicht selbst hört.</summary>
public enum Tonlage { Aus, Stimme, Lauschen, Gespraech }

/// <summary>Mikrofon und Lautsprecher des Geräts.</summary>
public interface ITonwerk
{
    Aufnahme Aufnahme { get; }
    Tonlage Lage { get; }
    /// <summary>Kommt wirklich Ton heraus?</summary>
    bool Laeuft { get; }
    bool MikrofonOffen { get; }
    /// <summary><c>offen</c> (nie gefragt), <c>erlaubt</c> oder <c>abgelehnt</c>.</summary>
    string Freigabe { get; }
    Task Frage();
    /// <summary>Wirft, wenn es nicht geht.</summary>
    void Stelle(Tonlage l);
    /// <summary>Das Mikrofon ging auf oder zu; der Text nennt den Grund, wenn es zugehen musste.</summary>
    Action<string?> BeiMikrofon { get; set; }
}

/// <summary>
/// Hört zu. <c>stumm</c>: Mikrofon aus und freigegeben. <c>bereit</c>: nur „Hey Ion …“, alles andere wird sofort verworfen. <c>offen</c>: alles, wie am Telefon.
/// Was hier verworfen wird, verlässt diese Datei nicht: Es wird weder gemeldet noch gespeichert noch protokolliert. Regeln wie in <c>Ohr.swift</c>.
/// </summary>
public sealed class Ohr
{
    public const string Stumm = "stumm", Bereit = "bereit", Offen = "offen";
    /// <summary>Was über einen laufenden Satz schon feststeht.</summary>
    private sealed class Satz { public bool Gerufen, Vielleicht, Fertig; public string Letzter = "", Offen = ""; }

    private readonly Huelle huelle;
    private readonly ITonwerk werk;
    private readonly Stimme stimme;
    private readonly Merker merker;
    private readonly Func<string, Task<Func<Action<int, string, bool>, IErkenner>?>> waehle;
    private readonly Dictionary<int, Satz> saetze = [];
    /// <summary>Die Seite möchte gerade alles hören: nach einem Ruf, einem Klick aufs Mikrofon, einer Rückfrage.</summary>
    private bool auf;
    /// <summary>Seit die Seite zuhört, ist mindestens ein Satz zu Ende: Jetzt darf umgebaut werden, ohne dass ein Wort verloren geht.</summary>
    private bool reif;
    private string sprache = "de-DE", erkennung = "";
    /// <summary>Bis dahin bleibt die Gesprächslage stehen, damit nicht nach jedem Satz umgebaut wird.</summary>
    private DateTime lageBis;
    private int bedenke, spaeter;
    private bool zeigt, ohneSprache;
    private string? grund;
    private Wert gemeldet;
    public string Modus { get; private set; }

    /// <param name="waehle">Liefert zu einer Sprache den Bauer einer Erkennung, <c>null</c>, wenn dieses Gerät die Sprache nicht versteht.</param>
    public Ohr(Huelle h, ITonwerk w, Stimme s, Merker m, IRufwache? wache, Func<string, Task<Func<Action<int, string, bool>, IErkenner>?>> waehle)
    {
        (huelle, werk, stimme, merker, this.waehle) = (h, w, s, m, waehle);
        Modus = m.Text("ohr") is { } t and (Stumm or Bereit or Offen) ? t : Bereit;
        w.BeiMikrofon = g => { grund = g; MeldeStand(); };
        w.Aufnahme.Setze(wache, (n, sicher) => h.Hauptfaden(() => Geweckt(n, sicher)));
        s.BeiWechsel = an => { if (!an && lageBis < DateTime.UtcNow.AddSeconds(5)) lageBis = DateTime.UtcNow.AddSeconds(5); Richte(); };
        h.Biete("ohr.modus", a =>
        {
            if (a["modus"].Wort is { } t) { if (t is not (Stumm or Bereit or Offen)) throw IonFehler.Fehler("Diesen Zustand kenne ich nicht."); if (t != Modus) Stelle(t); }
            return Wert.O(("modus", Modus));
        });
        h.Biete("ohr.auf", async a =>
        {
            // Beim Aufheben von stumm kommt dieser Aufruf kurz vor dem neuen Zustand an.
            for (var i = 0; i < 20 && Modus == Stumm; i++) await Task.Delay(20);
            if (Modus == Stumm) throw IonFehler.NichtErlaubt("Ich bin stumm geschaltet.");
            if (werk.Freigabe == "offen") await werk.Frage();
            if (!Erlaubt) throw IonFehler.NichtErlaubt("Das Mikrofon darf ich noch nicht benutzen.");
            sprache = a["sprache"].Wort ?? "de-DE";
            if (!auf)
            {
                (auf, reif) = (true, false);
                // Was vorher gesagt wurde, ohne Ion zu rufen, galt nicht Ion.
                if (werk.Aufnahme.Spricht && saetze.GetValueOrDefault(werk.Aufnahme.Satz)?.Gerufen != true) { saetze.Remove(werk.Aufnahme.Satz); werk.Aufnahme.BeginneNeu(); }
            }
            Richte();
            if (!werk.MikrofonOffen) { auf = false; throw IonFehler.NichtDa("Das Mikrofon lässt sich gerade nicht öffnen."); }
            HoleNach();
            return Wert.O(("offen", true));
        });
        h.Biete("ohr.zu", _ => { auf = false; sprache = "de-DE"; werk.Aufnahme.Schneide(); Richte(); return Wert.O(("offen", werk.MikrofonOffen)); });
    }

    public bool Erlaubt => werk.Freigabe == "erlaubt";
    /// <summary>Bekommt die Seite gerade alles zu hören?</summary>
    private bool Alles => Modus == Offen || Modus == Bereit && auf;

    public void Stelle(string m)
    {
        Modus = m;
        merker.Setze("ohr", m);
        if (m == Stumm) { auf = reif = false; lageBis = default; bedenke++; saetze.Clear(); werk.Aufnahme.Vergiss(); }
        Richte();
        MeldeStand();
    }
    /// <summary>Kürzel und Infobereich. Wirkt auch, wenn die Seite gerade nicht antwortet.</summary>
    public void SchalteStumm() { Stelle(Modus == Stumm ? Bereit : Stumm); huelle.Melde("taste.stumm", Wert.O(("an", Modus == Stumm))); }

    // ---- Mikrofon und Erkennung

    /// <summary>Stellt Ton und Erkennung auf das ein, was gerade gelten soll.</summary>
    public void Richte()
    {
        var diese = ++spaeter;
        var hoert = Modus != Stumm && Erlaubt;
        var soll = stimme.Spricht ? hoert ? Tonlage.Gespraech : Tonlage.Stimme : !hoert ? Tonlage.Aus : Alles ? Tonlage.Gespraech : Tonlage.Lauschen;
        double? warte = null;
        if (!stimme.Spricht)
        {
            var rest = (lageBis - DateTime.UtcNow).TotalSeconds;
            // Nie mitten im Satz umbauen: Dabei ändert sich der Ton.
            if (werk.Lage == Tonlage.Lauschen && soll == Tonlage.Gespraech && (!reif || werk.Aufnahme.Spricht)) { soll = Tonlage.Lauschen; if (reif) warte = 0.3; }
            else if (werk.Lage == Tonlage.Gespraech && soll == Tonlage.Lauschen && (rest > 0 || werk.Aufnahme.Spricht)) { soll = Tonlage.Gespraech; warte = Math.Max(0.4, rest); }
            // Was der Lautsprecher noch nicht gespielt hat, soll ausklingen.
            else if (werk.Lage == Tonlage.Stimme && soll == Tonlage.Aus && rest > 4.2) { soll = Tonlage.Stimme; warte = 0.8; }
        }
        if (warte is { } s) _ = Nach(s, () => { if (spaeter == diese) Richte(); });
        werk.Aufnahme.NurRuf = !Alles && werk.Aufnahme.HatWache;
        werk.Aufnahme.Grundruhe = Alles ? 0.7 : 0.6;
        if (hoert) _ = HoleErkennung();
        try { werk.Stelle(soll); }
        catch (Exception e)
        {
            Protokoll.Fehler("Ton", e);
            // Ohne Mikrofon soll Ion wenigstens sprechen können.
            if (soll == Tonlage.Gespraech && stimme.Spricht) try { werk.Stelle(Tonlage.Stimme); } catch (Exception f) { Protokoll.Fehler("Ton", f); }
        }
        MeldeStand();
        ZeigePegel();
    }
    private async Task Nach(double sekunden, Action f) { await Task.Delay(TimeSpan.FromSeconds(sekunden)); huelle.Hauptfaden(f); }

    private async Task HoleErkennung()
    {
        var s = sprache;
        if (erkennung == s) return;
        (erkennung, ohneSprache) = (s, false);
        var baue = await waehle(s);
        if (erkennung != s) return;
        werk.Aufnahme.Erkenner = baue?.Invoke((n, t, f) => huelle.Hauptfaden(() => Hoerte(n, t, f)));
        ohneSprache = baue is null;
        // Das Mikrofon ist offen, aber niemand hier versteht die gewünschte Sprache. Das muss die Seite wissen, sonst wartet sie vergeblich.
        grund = ohneSprache ? "sprache" : null;
        MeldeStand();
    }

    // ---- Gehörtes

    /// <summary>Der sparsame Baustein hat „Hey Ion“ gehört.</summary>
    private void Geweckt(int n, bool sicher)
    {
        // Sagt Ion selbst gerade „Hey Ion“, war niemand sonst gemeint.
        if (Modus != Bereit || auf || stimme.Spricht && Rufwort.Enthalten(stimme.ZuletztGesagt)) return;
        // Mitten in fremder Rede genügt der Baustein nicht, dann muss es auch im Text stehen.
        if (sicher && !Rufwort.Mitten(saetze.GetValueOrDefault(n)?.Letzter ?? "")) Rufe(n); else Hole(n).Vielleicht = true;
    }
    private Satz Hole(int n) => saetze.TryGetValue(n, out var s) ? s : saetze[n] = new();

    private void Hoerte(int n, string roh, bool fertig)
    {
        if (Modus == Stumm) return;
        var s = Hole(n);
        s.Fertig = fertig;
        if (roh.Trim() is { Length: > 0 } t) s.Letzter = t;
        if (s.Letzter.Length > 0) Deute(n, s, fertig);
        if (fertig)
        {
            if (s.Offen.Length == 0) saetze.Remove(n);
            if (Alles && s.Letzter.Length > 0) { reif = true; Richte(); }
        }
        foreach (var k in saetze.Keys.Where(k => k < n - 3).ToList()) saetze.Remove(k);
    }
    private void Deute(int n, Satz s, bool fertig)
    {
        if (s.Gerufen)
        {
            var rest = Rufwort.Ohne(s.Letzter);
            werk.Aufnahme.Geduld(n, Geduld.Sekunden(rest));
            Sende(n, rest, fertig);
        }
        else if (Alles) { werk.Aufnahme.Geduld(n, Geduld.Sekunden(s.Letzter)); Sende(n, s.Letzter, fertig); }
        else if ((Rufwort.ImText(s.Letzter) ?? (s.Vielleicht && Rufwort.Enthalten(s.Letzter) ? Rufwort.Ohne(s.Letzter) : null)) is { } rest)
        {
            if (stimme.Spricht && Echo.IstEigenes(s.Letzter, stimme.ZuletztGesagt)) return;
            werk.Aufnahme.Geduld(n, Geduld.Sekunden(rest));
            // Kommt schon mehr als der Ruf, steht er fest. Sonst kurz warten, ob daraus noch ein anderes Wort wird.
            if (fertig || rest.Length > 0) { Rufe(n); Sende(n, rest, fertig); return; }
            var diese = ++bedenke;
            _ = Nach(0.26, () => { if (bedenke == diese && saetze.TryGetValue(n, out var x) && !x.Gerufen && Rufwort.ImText(x.Letzter) is not null) Rufe(n); });
        }
        // Alles andere galt nicht Ion: Hoerte vergisst es.
    }
    private void Rufe(int n)
    {
        var s = Hole(n);
        if (s.Gerufen) return;
        s.Gerufen = true;
        lageBis = DateTime.UtcNow.AddSeconds(20);
        huelle.Melde("ohr.ruf");
        ZeigePegel();
    }
    /// <summary>Die Seite nimmt Text erst an, wenn sie ihr Ohr geöffnet hat. Bis dahin wartet er hier.</summary>
    private void Sende(int n, string t, bool fertig)
    {
        var s = Hole(n);
        if (!Alles) { (s.Offen, s.Fertig) = (t, fertig); return; }
        s.Offen = "";
        if (t.Length > 0) huelle.Melde("ohr.text", Wert.O(("text", t), ("fertig", fertig)));
    }
    private void HoleNach()
    {
        foreach (var n in saetze.Keys.Order().ToList()) if (saetze[n] is { Offen.Length: > 0 } s) { Sende(n, s.Offen, s.Fertig); if (s.Fertig) saetze.Remove(n); }
    }

    // ---- Melden

    private void MeldeStand()
    {
        var offen = werk.MikrofonOffen;
        Wert g = offen ? ohneSprache ? "sprache" : default : Modus == Stumm ? "stumm" : !Erlaubt ? "nicht_erlaubt" : grund;
        var neu = Wert.O(("offen", offen), ("modus", Modus), ("alles", offen && Alles), ("grund", g));
        if (neu == gemeldet) return;
        gemeldet = neu;
        huelle.Melde("ohr.stand", neu);
    }
    /// <summary>Pegel nur, solange jemand etwas davon hat: Vorher ist niemand gemeint, also zeigt auch nichts, dass jemand spricht.</summary>
    private async void ZeigePegel()
    {
        if (zeigt || !werk.MikrofonOffen || !Alles) return;
        zeigt = true;
        double letzter = -1;
        while (werk.MikrofonOffen && Alles)
        {
            var p = Math.Round(werk.Aufnahme.Pegel, 2);
            if (p != letzter) huelle.Melde("ohr.pegel", Wert.O(("wert", letzter = p)));
            await Task.Delay(50);
        }
        zeigt = false;
        huelle.Melde("ohr.pegel", Wert.O(("wert", 0)));
    }
}
