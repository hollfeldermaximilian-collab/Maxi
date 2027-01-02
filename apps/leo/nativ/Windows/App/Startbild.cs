using Microsoft.Win32;

namespace Leo;

/// <summary>
/// Geht Leo mit dem PC an, steht sofort ein schwarzes Bild über allen Bildschirmen, und links darin fährt er hoch. Danach gleitet es weg, und er steht im großen Fenster, wie nach jedem Öffnen.
/// Das Startbild von Windows und die Anmeldung davor lassen sich nicht ersetzen. Und nichts hier darf den PC versperren: Esc oder ein Klick überspringt, und wenn etwas hängt, geht das Bild nach wenigen Sekunden von selbst.
/// Regeln wie in <c>Startbild.swift</c>.
/// </summary>
internal sealed class Startbild : IDisposable
{
    private const string merker = "startbild";
    private readonly Huelle huelle;
    private readonly Func<bool> dahinter;
    private readonly System.Windows.Forms.Timer takt = new() { Interval = 200 };
    private readonly EventHandler schirme;
    private List<Startfenster> tafeln = [];
    private Startuhr uhr = new(DateTime.UtcNow);
    private bool lebt, spielt;
    private DateTime? esc;
    /// <summary>Auf dem Weg hinaus: diese Fenster, und wohin die Seite danach gehört.</summary>
    private (List<Startfenster> Fenster, Fenster.Gestalt Form)? abgang;
    private Seite? seite;

    /// <summary>Vorgabe: ja. Es kommt nur, wenn Leo mit dem PC startet, nie beim Öffnen von Hand.</summary>
    public static bool An => Orte.Merker.Ja(merker, true);
    public bool Laeuft { get; private set; }
    /// <summary>Gibt die Seite an das große Fenster weiter oder versteckt sie.</summary>
    public Action<Fenster.Gestalt> Uebergib { get; set; } = static _ => { };

    /// <param name="dahinter">Lebt hinter dem Schwarz schon etwas, oder soll dort gar nichts leben?</param>
    public Startbild(Huelle h, Func<bool> dahinter)
    {
        (huelle, this.dahinter) = (h, dahinter);
        takt.Tick += (_, _) => Schlag();
        schirme = (_, _) => { if (Laeuft && tafeln.Count > 0) tafeln[0].BeginInvoke(() => { if (Laeuft) Ordne(); }); };
        h.Biete("start.stand", _ => Stand());
        h.Biete("start.setze", a => { Orte.Merker.Setze(merker, a["an"].Ja ?? true); return Stand(); });
        h.Biete("start.spielt", _ =>
        {
            if (!Laeuft) return Wert.Leer;
            spielt = true;
            uhr.Intro(DateTime.UtcNow);
            OeffneAndere();
            return Wert.Leer;
        });
        h.Biete("start.fertig", _ => { Schluss(Fenster.Gestalt.Gross); return Wert.Leer; });
    }
    private Wert Stand() => Wert.O(("laeuft", Laeuft), ("an", An));

    // ---- Anfang

    /// <summary>Als Allererstes: schwarz auf allen Bildschirmen, ehe irgendetwas lädt.</summary>
    public void Beginne()
    {
        if (Laeuft || Screen.AllScreens.Length == 0) return;
        (Laeuft, lebt, spielt, esc) = (true, false, false, null);
        uhr = new(DateTime.UtcNow);
        Ordne();
        var l = tafeln[0];
        l.Activate();
        Win32.SetForegroundWindow(l.Handle);
        // Windows lässt ein Programm nach der Anmeldung nicht immer nach vorn. Esc geht trotzdem, solange das Bild steht.
        l.HoereEsc(Esc);
        // Was jetzt kommt, belegt den Hauptfaden eine Weile. Das Schwarz soll vorher wirklich da sein.
        foreach (var t in tafeln) t.Update();
        takt.Start();
        SystemEvents.DisplaySettingsChanged += schirme;
    }
    /// <summary>Je Bildschirm ein Fenster, das linke zuerst. Auch wenn nach der Anmeldung noch ein Bildschirm aufwacht.</summary>
    private void Ordne()
    {
        var alle = Screen.AllScreens.OrderBy(s => s.Bounds.X).ThenBy(s => s.Bounds.Y).Select(s => s.Bounds).ToList();
        while (tafeln.Count > Math.Max(1, alle.Count)) { tafeln[^1].Dispose(); tafeln.RemoveAt(tafeln.Count - 1); }
        for (var i = 0; i < alle.Count; i++)
        {
            if (i < tafeln.Count) { tafeln[i].Bounds = alle[i]; continue; }
            var t = new Startfenster(alle[i], i == 0);
            var nr = i;
            t.MouseDown += (_, _) => Klick(nr);
            tafeln.Add(t);
            // Läuft das Intro schon, bleibt ein später Bildschirm, wie er ist.
            if (!spielt) t.Show();
        }
    }
    /// <summary>Die Seite zieht ein. Sie ist durchsichtig, darunter ist es schwarz.</summary>
    public void Nimm(Seite s)
    {
        seite = s;
        if (!Laeuft) return;
        s.Zieh(tafeln[0]);
        s.Sichtbar = true;
        tafeln[0].Activate();
    }
    public void Lebenszeichen() { if (!Laeuft || lebt) return; lebt = true; uhr.Lebenszeichen(DateTime.UtcNow); }

    // ---- Lauf

    private void Schlag()
    {
        if (!Laeuft) return;
        if (spielt) OeffneAndere();
        if (uhr.Schluss(DateTime.UtcNow) is not { } g) return;
        Protokoll.Notiz("Startbild: " + g);
        // Ohne Seite gibt es nichts zu zeigen. Sie kommt später, still und auf Zuruf.
        Schluss(lebt ? Fenster.Gestalt.Gross : Fenster.Gestalt.Klein);
    }
    /// <summary>Auf den übrigen Bildschirmen geht das Schwarz auf, sobald darunter etwas lebt.</summary>
    private void OeffneAndere() { if (dahinter()) foreach (var t in tafeln.Skip(1)) t.Geh(500); }
    private void Klick(int nr)
    {
        if (!Laeuft) return;
        if (!lebt) Schluss(Fenster.Gestalt.Klein);
        // Links gehört der Klick der Seite, auf den übrigen Bildschirmen reicht die App ihn weiter.
        else if (nr > 0) huelle.Melde("start.weiter");
    }
    /// <summary>Die Seite überspringt ihr Intro selbst und sagt dann Bescheid. Tut sie das nicht, genügt ein zweites Esc.</summary>
    private void Esc()
    {
        if (!Laeuft) return;
        if (!lebt) { Schluss(Fenster.Gestalt.Klein); return; }
        if (esc is { } e && (DateTime.UtcNow - e).TotalSeconds > .8) { Schluss(Fenster.Gestalt.Gross); return; }
        esc ??= DateTime.UtcNow;
        huelle.Melde("start.weiter");
    }

    // ---- Ende

    /// <summary>Gleitet weg. Solange die Seite umzieht, steht ihr letztes Bild an ihrer Stelle.</summary>
    /// <param name="sofort">ohne auf das letzte Bild zu warten, weil die Seite gleich woanders gebraucht wird</param>
    public async void Schluss(Fenster.Gestalt f, bool sofort = false)
    {
        if (!Laeuft) { if (abgang is { } a) { abgang = (a.Fenster, f); if (sofort) Gleite(null); } return; }
        Laeuft = false;
        takt.Stop();
        SystemEvents.DisplaySettingsChanged -= schirme;
        if (tafeln.Count > 0) tafeln[0].LassEsc();
        abgang = (tafeln, f);
        tafeln = [];
        if (f != Fenster.Gestalt.Gross || sofort || !lebt || seite is not { } s) { Gleite(null); return; }
        var b = await s.Bild(700);
        if (abgang is null) b?.Dispose(); else Gleite(b);
    }
    private void Gleite(Bitmap? b)
    {
        if (abgang is not { } a) { b?.Dispose(); return; }
        abgang = null;
        if (a.Fenster.Count > 0 && b is not null) a.Fenster[0].Zeige(b); else b?.Dispose();
        Uebergib(a.Form);
        foreach (var t in a.Fenster) t.Geh(700);
    }
    public void Dispose()
    {
        Laeuft = false;
        takt.Dispose();
        SystemEvents.DisplaySettingsChanged -= schirme;
        foreach (var t in tafeln) t.Dispose();
        tafeln = [];
    }
#if PRUEFUNG
    public IReadOnlyList<Startfenster> Tafeln => tafeln;
#endif
}

/// <summary>Schwarz und ohne Rand über dem ganzen Bildschirm, auch über der Taskleiste.</summary>
internal sealed class Startfenster : Form
{
    private readonly bool links;
    private bool durch;
    private System.Windows.Forms.Timer? uhr;
    private Action? esc;
    /// <param name="links">Hier läuft die Seite. Was dahinter liegt, darf ruhen; auf den übrigen Bildschirmen fährt es unter dem Schwarz schon mit hoch.</param>
    public Startfenster(Rectangle r, bool links)
    {
        this.links = links;
        Text = "L.E.O.";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        BackColor = Grossfenster.Dunkel;
        Bounds = r;
    }
    /// <summary>Werkzeugfenster zählen für den Hintergrund nicht als Verdeckung.</summary>
    protected override CreateParams CreateParams { get { var p = base.CreateParams; if (!links) p.ExStyle |= 0x08000080; if (durch) p.ExStyle |= 0x20; return p; } }
    protected override bool ShowWithoutActivation => !links;
    public void HoereEsc(Action f) { esc = f; Win32.RegisterHotKey(Handle, 1, 0x4000, (uint)Keys.Escape); }
    public void LassEsc() { esc = null; if (IsHandleCreated) Win32.UnregisterHotKey(Handle, 1); }
    protected override void WndProc(ref Message m)
    {
        // Größe und Platz stehen fest, gleich wie fein der Bildschirm auflöst.
        if (m.Msg == Win32.WM_DPICHANGED) { m.Result = 0; return; }
        if (m.Msg == Win32.WM_HOTKEY) { esc?.Invoke(); return; }
        base.WndProc(ref m);
    }
    public void Zeige(Bitmap b) => Controls.Add(new PictureBox { Image = b, SizeMode = PictureBoxSizeMode.StretchImage, Dock = DockStyle.Fill });
    /// <summary>Verblasst und schließt sich. Ab jetzt gehören Klicks wieder dem, was darunter liegt.</summary>
    public void Geh(int ms)
    {
        if (uhr is not null || IsDisposed) return;
        uhr = new() { Interval = 15 };
        if (Fenster.Ruhig) ms = Math.Min(ms, 200);
        var z = System.Diagnostics.Stopwatch.StartNew();
        Opacity = .99;
        durch = true;
        UpdateStyles();
        uhr.Tick += (_, _) => { var w = z.Elapsed.TotalMilliseconds / ms; if (w >= 1) Dispose(); else Opacity = .99 * (1 - w * w * (3 - 2 * w)); };
        uhr.Start();
    }
    protected override void Dispose(bool b)
    {
        if (b) { uhr?.Dispose(); LassEsc(); foreach (var p in Controls.OfType<PictureBox>()) p.Image?.Dispose(); }
        base.Dispose(b);
    }
    /// <summary>Alt+F4 überspringt nur, wie Esc.</summary>
    protected override void OnFormClosing(FormClosingEventArgs e) { if (e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; esc?.Invoke(); } base.OnFormClosing(e); }
}
