using Microsoft.Win32;

namespace Leo;

/// <summary>Leos Zeichen im Infobereich neben der Uhr. Es zeigt, ob das Mikrofon an ist, und führt zu allem, was auch ohne Fenster gehen muss.</summary>
internal sealed class Infobereich : IDisposable
{
    private readonly NotifyIcon platz = new() { Text = "L.E.O." };
    private readonly Ohr ohr;
    private readonly Fenster fenster;
    private readonly Kuerzel kuerzel;
    private readonly Leitung leitung;
    private bool offen, alles;

    public Infobereich(Leitung l, Huelle h, Ohr o, Fenster f, Kuerzel k)
    {
        (leitung, ohr, fenster, kuerzel) = (l, o, f, k);
        platz.ContextMenuStrip = new() { ShowCheckMargin = true, ShowImageMargin = false };
        platz.ContextMenuStrip.Opening += (_, a) => { Fuelle(platz.ContextMenuStrip.Items); a.Cancel = false; };
        platz.MouseClick += (_, a) => { if (a.Button == MouseButtons.Left) leitung.Sprich(); };
        platz.MouseDoubleClick += (_, a) => { if (a.Button == MouseButtons.Left) fenster.Zeige(Fenster.Gestalt.Gross); };
        h.Hoere((name, d) => { if (name != "ohr.stand") return; offen = d["offen"].Ja == true; alles = d["alles"].Ja == true; Zeichne(); });
        SystemEvents.UserPreferenceChanged += Farbe;
        Zeichne();
        platz.Visible = true;
    }
    private void Farbe(object s, UserPreferenceChangedEventArgs e) { if (e.Category == UserPreferenceCategory.General) leitung.Hauptfaden(Zeichne); }
    private Zeichen.Lage Lage => ohr.Modus == Ohr.Stumm ? Zeichen.Lage.Stumm : !offen ? Zeichen.Lage.Zu : alles ? Zeichen.Lage.Hoert : Zeichen.Lage.Bereit;
    private string Satz => Lage switch
    {
        Zeichen.Lage.Stumm => "Stumm, das Mikrofon ist aus",
        Zeichen.Lage.Zu => ohr.Erlaubt ? "Das Mikrofon ist gerade nicht offen" : "Das Mikrofon ist noch nicht erlaubt",
        Zeichen.Lage.Bereit => "Reagiert nur auf „Hey L.E.O.“",
        _ => "Hört Ihnen zu"
    };
    private void Zeichne()
    {
        // Helle Taskleiste, dunkles Zeichen und umgekehrt.
        var hell = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "SystemUsesLightTheme", 0) is 1;
        var alt = platz.Icon;
        platz.Icon = Zeichen.Bild(Lage, hell);
        platz.Text = "L.E.O.: " + Satz;
        alt?.Dispose();
    }

    private void Fuelle(ToolStripItemCollection m)
    {
        m.Clear();
        ToolStripMenuItem punkt(string t, Action? f, bool an = false, string? taste = null)
        {
            var p = new ToolStripMenuItem(t) { Enabled = f is not null, Checked = an, ShortcutKeyDisplayString = taste };
            if (f is not null) p.Click += (_, _) => leitung.Hauptfaden(f);
            return p;
        }
        void strich() => m.Add(new ToolStripSeparator());
        m.Add(punkt(Satz, null));
        strich();
        m.Add(punkt("Mit L.E.O. sprechen", leitung.Sprich, taste: kuerzel.Gilt(Kuerzel.Sprich)));
        m.Add(punkt("Stumm", ohr.SchalteStumm, ohr.Modus == Ohr.Stumm, kuerzel.Gilt(Kuerzel.Stumm)));
        strich();
        if (fenster.Form == Fenster.Gestalt.Klein || fenster.Versteckt) m.Add(punkt("Großes Fenster", () => fenster.Zeige(Fenster.Gestalt.Gross)));
        m.Add(punkt("Kleine Form immer zeigen", () => { if (fenster.Bleibt) fenster.StelleBleibt(false); else if (fenster.Form == Fenster.Gestalt.Klein) fenster.StelleBleibt(true); else fenster.ZeigeKleinUndBleib(); }, fenster.Bleibt));
        var ecken = new ToolStripMenuItem("Taucht auf");
        foreach (var e in Platz.Ecken) ecken.DropDownItems.Add(punkt(e, () => fenster.StelleEcke(e), fenster.Platz.Ecke == e));
        m.Add(ecken);
        strich();
        m.Add(punkt("L.E.O. als Hintergrund", leitung.SchalteHintergrund, Hintergrund.An));
        if (!ohr.Erlaubt) m.Add(punkt("Mikrofon erlauben …", leitung.ErlaubeMikrofon));
        m.Add(punkt("Mit dem PC starten", () => { try { Anmeldung.Stelle(!Anmeldung.An); } catch (LeoFehler e) { Dialoge.Hinweis("Start mit dem PC", e.Satz); } }, Anmeldung.An));
        m.Add(punkt("Tastenkürzel …", kuerzel.Zeige));
        strich();
        m.Add(punkt("L.E.O. beenden", leitung.Ende));
    }
    public void Dispose() { SystemEvents.UserPreferenceChanged -= Farbe; platz.Visible = false; platz.Icon?.Dispose(); platz.Dispose(); }
}
