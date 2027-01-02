using System.Diagnostics;
using Microsoft.Win32;

namespace Leo;

/// <summary>Setzt die Windows-App zusammen: Dienste, Seite, Fenster, Infobereich, Tastenkürzel.</summary>
internal sealed class Leitung : ApplicationContext
{
    /// <summary>Ein Fenster, das niemand sieht: Es gehört dem Hauptfaden und nimmt Tastenkürzel entgegen.</summary>
    private sealed class Leitfenster : Form
    {
        private readonly Action<int> kuerzel;
        public Leitfenster(Action<int> k) { kuerzel = k; ShowInTaskbar = false; FormBorderStyle = FormBorderStyle.None; _ = Handle; }
        protected override void WndProc(ref Message m) { if (m.Msg == Win32.WM_HOTKEY) kuerzel((int)m.WParam); base.WndProc(ref m); }
        protected override void SetVisibleCore(bool value) => base.SetVisibleCore(false);
    }

    public Huelle Huelle { get; } = new("windows");
    public Ohr Ohr { get; }
    public Stimme Stimme { get; }
    public Ablage Ablage { get; }
    public Fenster? Fenster { get; private set; }
    public Seite? Seite { get; private set; }
    public Freigaben Freigaben { get; }
    public Hintergrund Hintergrund { get; }
    public Zeigedienst Zeigedienst { get; }
    public Startbild Start { get; }
    private readonly Leitfenster leitfenster;
    private readonly Kuerzel kuerzel;
    private readonly Tonwerk werk;
    private readonly Gehoer? gehoer;
    private readonly Rufkern? rufkern;
    private readonly Mitteiler mitteiler;
    private readonly Tagdienst tag;
    private readonly List<IDisposable> dienste = [];
    private Infobereich? leiste;
    private int planung;
    private bool amEnde;

    /// <param name="leise">Nicht von Hand geöffnet: nichts zeigen, nur zuhören.</param><param name="mitDemPc">Der PC ist eben angegangen: über allem hochfahren.</param>
    public Leitung(bool leise, bool mitDemPc = false)
    {
        leitfenster = new(n => kuerzel!.Gedrueckt(n));
        kuerzel = new(leitfenster);
        var h = Huelle;
        h.Hauptfaden = Hauptfaden;
        // Vor allem anderen: Geht der PC an, soll gleich Leo zu sehen sein und nicht erst nach dem Laden.
        Start = new(h, () => !Hintergrund.An || Hintergrund!.Zeigt);
        if (mitDemPc && Orte.Merker.Ja("war.da") && Startbild.An) Start.Beginne();
        // Nach der Anmeldung soll der Schreibtisch gleich leben. Beim allerersten Start kommt erst das Fenster.
        Hintergrund = new(h);
#if !PRUEFUNG
        if (Orte.Merker.Ja("war.da")) Hintergrund.Beginne();
#endif
        Freigaben = new(h);
        Ablage = new(Path.Combine(Orte.Eigene, "Ablage"));
        Ablagedienst.Biete(h, Ablage);
        mitteiler = new(h) { Sichtbar = () => Fenster?.WirdGesehen == true };
        Freigaben.Nimm("mitteilungen", mitteiler.Stand, () => { if (mitteiler.Stand() == "abgelehnt") Freigaben.Oeffne("mitteilungen"); return Task.FromResult(mitteiler.Stand()); });
        _ = new Wetterdienst(h, Freigaben);
        Kalenderdienst.Biete(h);
        Postdienst.Biete(h);
        var boerse = new Boerse();
        h.Biete("boerse.lesen", a => boerse.Lies(a["pfad"].Wort));
        dienste.Add(new Systemdienst(h));

        // Was mitgeliefert wurde, wird benutzt; was fehlt, wird nicht vorgetäuscht.
        werk = new(Hauptfaden, () => Stimme!.Band, () => Freigaben.Stand("mikrofon"), FrageMikrofon);
        var stimmordner = Modellordner.Stimme(Orte.Teile);
        Stimme = new(h, () => werk.Laeuft, File.Exists(Path.Combine(stimmordner, "stimme.json")) ? () => new Sprecher(stimmordner, Path.Combine(Orte.Eigene, "stimme.bin")) : null, new Windowsstimme());
        if (Directory.Exists(Modellordner.Gehoer(Orte.Teile))) gehoer = new(Modellordner.Gehoer(Orte.Teile));
        gehoer?.Biete(h);
        rufkern = Rufkern.Lade(Modellordner.Ruf(Orte.Teile));
        Ohr = new(h, werk, Stimme, Orte.Merker, rufkern, s => gehoer?.Waehle(s) ?? Task.FromResult<Func<Action<int, string, bool>, IErkenner>?>(null));
        werk.BeiGeraet = Ohr.Richte;
        Freigaben.Nimm("mikrofon", "microphone", Ohr.Richte);

        dienste.Add(new Verstanddienst(h));
        h.Biete("profil.oeffnen", new Profilkiste().Lies);
        dienste.Add(tag = new Tagdienst(h, Ablage));
        var wolke = new Wolkendienst(h, Ablage);
        dienste.Add(wolke);
        dienste.Add(new Lagedienst(h));
        // Verdeckte Seiten bekommen vom Browserkern kaum noch Zeit für ihre Uhren. Diese hier geht genau.
        h.Biete("takt.warte", async a => { await Task.Delay((int)Math.Clamp(a["ms"].Zahl ?? 0, 0, 60_000)); return Wert.Leer; });
        Auftaktlied.Biete(h);
        _ = new Programmdienst(h);
        Anordnungsdienst.Biete(h);
        _ = new Dateidienst(h);
        _ = new Auswahldienst(h);
        Druckdienst.Biete(h);
        dienste.Add(new Ordnerdienst(h));
        _ = new Projektdienst(h);
        dienste.Add(new Werkdienst(h, Hauptfaden));
        Arbeitsdienst.Biete(h, () => Fenster is { } f ? f.Form == Fenster.Gestalt.Gross ? f.Gross.Handle : f.Klein.Handle : 0);
        var musik = new Musikdienst(h);
        var rechner = new Rechnerdienst(h);
        dienste.AddRange([musik, rechner]);
        Hintergrund.Verbinde(rechner, musik);
        var spiele = new Spieldienst(h);
        dienste.AddRange([new Leistungsdienst(h, Hintergrund, spiele), spiele]);
        Klangdienst.Biete(h, () => spiele.Laeuft?.Ordner);
        Spielstanddienst.Biete(h, spiele);
        Kontaktwege.Biete(h, Freigaben);
        var sicht = new Bildschirm(h, Freigaben, () => Fenster);
        dienste.Add(new Steuerdienst(h, sicht, Freigaben));
        Handgriffe.Biete(h, sicht, Freigaben);
        dienste.Add(Zeigedienst = new(h, sicht));
        Fremdes.Beginne();
        Anmeldung.Biete(h);
        Leo.Fenster.Biete(h, () => Fenster);
        Ablage.BeiAenderung = (liste, fremd) => Hauptfaden(() =>
        {
            if (liste is "erinnerungen" or "fristen") PlaneBald();
            if (liste == "kontakte") LerneNamen();
            if (fremd) h.Melde("ablage.neu", Wert.O(("liste", liste)));
            wolke.Geaendert(liste, fremd);
        });
#if PRUEFUNG
        Selbsttest.Sperre(h);
#endif
        SystemEvents.SessionEnding += Abmelden;
        Beginne(leise);
#if !PRUEFUNG
        wolke.Starte();
#endif
    }
    /// <summary>Von jedem Faden aus: führt etwas auf dem Hauptfaden aus.</summary>
    public void Hauptfaden(Action f) { if (!amEnde && leitfenster.IsHandleCreated) try { leitfenster.BeginInvoke(f); } catch (InvalidOperationException) { } }

    private async void Beginne(bool leise)
    {
        try
        {
#if PRUEFUNG
            const string dazu = Selbsttest.Zusatz;
#else
            const string dazu = "";
#endif
            var s = Seite = await Leo.Seite.Baue(Huelle, leitfenster, Leo.Fenster.Zusatz + dazu, () => Auftaktlied.Datei);
            s.Oeffne = Oeffne;
            s.BeiAbsturz = () => { Protokoll.Notiz("Neustart nach Absturz des Browserkerns"); Ende(); Process.Start(new ProcessStartInfo(Orte.Programm, "--nach-umzug --leise") { UseShellExecute = false })?.Dispose(); };
            var schon = Orte.Merker.Ja("war.da");
            Orte.Merker.Setze("war.da", true);
            var f = Fenster = new(Huelle, s, leise && schon && !Start.Laeuft ? Leo.Fenster.Gestalt.Klein : Leo.Fenster.Gestalt.Gross, Start) { Spricht = () => Stimme.Spricht };
            s.Lade();
            Huelle.Hoere((name, _) => { if (name == "ohr.ruf") f.Rufe(); else if (name == "stimme.beginnt") f.MeldeSich(); });
            leiste = new(this, Huelle, Ohr, f, kuerzel);
            kuerzel.Stelle(Kuerzel.Sprich, Sprich);
            kuerzel.Stelle(Kuerzel.Stumm, Ohr.SchalteStumm);
            LerneNamen();
            Ohr.Richte();
            PlaneBald();
#if PRUEFUNG
            Selbsttest.Laufe(this, s);
#else
            Hintergrund.Beginne();
            tag.Starte();
#endif
        }
        catch (Exception e)
        {
            Protokoll.Fehler("Start", e);
            Start.Dispose();
            var satz = LeoFehler.Aus(e);
            if (satz.Code == "nicht_da") { if (Dialoge.Frage("L.E.O. kann nicht starten", satz.Satz, "Seite von Microsoft öffnen", "Schließen")) Oeffne(new("https://developer.microsoft.com/microsoft-edge/webview2/")); }
            else Dialoge.Hinweis("L.E.O. kann nicht starten", satz.Satz);
            Ende();
        }
    }
    private static async void Oeffne(Uri u) { try { await Kontaktwege.Oeffne(u.AbsoluteUri, "Dafür ist kein passendes Programm da."); } catch (LeoFehler e) { Dialoge.Hinweis("Das lässt sich hier nicht öffnen", e.Satz); } catch (Exception e) { Protokoll.Fehler("Adresse", e); } }

    /// <summary>Tastenkürzel und Infobereich: Leo zeigen und hinhören.</summary>
    public void Sprich() { Fenster?.Rufe(); Huelle.Melde("taste.sprich"); }
    /// <summary>Ein zweiter Start oder ein Klick auf eine Mitteilung. Fährt der PC gerade hoch, öffnen ihn manchmal zwei zugleich: Das darf das Startbild nicht abbrechen, es führt ohnehin ins große Fenster.</summary>
    public void Zeige() { if (Fenster is { Startet: false } f) f.Zeige(Leo.Fenster.Gestalt.Gross); }

    /// <summary>Aus dem Infobereich.</summary>
    public async void SchalteHintergrund() { try { await Hintergrund.Stelle(!Hintergrund.An); } catch (LeoFehler e) { Dialoge.Hinweis("Hintergrund", e.Satz); } }

    private Task FrageMikrofon()
    {
        if (Dialoge.Frage("Darf ich zuhören?", "Damit Sie mit mir sprechen können, brauche ich Ihr Mikrofon. Ich reagiere nur auf „Hey L.E.O.“. Was sonst gesagt wird, bleibt auf diesem PC und wird sofort verworfen.", "Erlauben", "Nicht jetzt")) Orte.Merker.Setze("darf.mikrofon", true);
        return Task.CompletedTask;
    }
    public async void ErlaubeMikrofon()
    {
        if (Freigaben.Stand("mikrofon") == "abgelehnt") { Freigaben.Oeffne("mikrofon"); return; }
        await FrageMikrofon();
        Ohr.Richte();
    }
    private void LerneNamen() => gehoer?.Namen(Ablage.Lies("kontakte").Select(k => k["name"].Wort ?? "").Where(n => n.Length > 0));
    /// <summary>Stellt die Mitteilungen von Windows auf den Stand der Listen, damit sie auch ohne Leo kommen.</summary>
    private void PlaneBald()
    {
        var diese = ++planung;
        _ = Task.Delay(1000).ContinueWith(_ => Hauptfaden(() => { if (planung == diese) mitteiler.PlaneAus(Ablage); }), TaskScheduler.Default);
    }

    private void Abmelden(object s, SessionEndingEventArgs e) => Ablage.Sichere();
    /// <summary>Nichts Geschriebenes geht verloren, kein Hilfsprogramm bleibt übrig, das Mikrofon ist zu.</summary>
    public void Ende()
    {
        if (amEnde) return;
        amEnde = true;
        SystemEvents.SessionEnding -= Abmelden;
        void versuche(Action f) { try { f(); } catch (Exception e) { Protokoll.Fehler("Ende", e); } }
        versuche(Ablage.Sichere);
        versuche(Start.Dispose);
        versuche(Hintergrund.Dispose);
        versuche(werk.Dispose);
        versuche(Stimme.Dispose);
        versuche(() => gehoer?.Dispose());
        versuche(() => leiste?.Dispose());
        foreach (var d in dienste) versuche(d.Dispose);
        versuche(() => Seite?.Schliesse());
        versuche(() => Fenster?.Dispose());
        versuche(Ablage.Dispose);
        ExitThread();
    }
}
