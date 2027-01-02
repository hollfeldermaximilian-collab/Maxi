using System.Globalization;
using Microsoft.Win32;

namespace Leo;

/// <summary>Die kleine Form: rahmenlos, durchsichtig, über allem, nimmt anderen Programmen nicht die Tastatur weg.</summary>
internal sealed class Kleinfenster : Form
{
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)] public Action BeiHingelegt { get; set; } = static () => { };
    public Kleinfenster()
    {
        Text = "L.E.O.";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        Size = new(132, 132);
    }
    protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000088; return p; } }      // immer oben, nicht in der Taskleiste, wird nie aktiv
    protected override bool ShowWithoutActivation => true;
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        Win32.Durchsichtig(Handle);
        Win32.DwmSetWindowAttribute(Handle, 33, 1, 4);                       // keine runden Ecken, kein Rand
        Win32.DwmSetWindowAttribute(Handle, 34, unchecked((int)0xFFFFFFFE), 4);
    }
    /// <summary>Schwarz ohne Deckung: Was die Seite nicht zeichnet, bleibt durchsichtig.</summary>
    protected override void OnPaintBackground(PaintEventArgs e)
    {
        e.Graphics.CompositingMode = System.Drawing.Drawing2D.CompositingMode.SourceCopy;
        e.Graphics.Clear(Color.FromArgb(0, 0, 0, 0));
    }
    protected override void WndProc(ref Message m)
    {
        // Größe und Platz rechnet Fenster selbst, für jeden Bildschirm neu.
        if (m.Msg == Win32.WM_DPICHANGED) { m.Result = 0; return; }
        base.WndProc(ref m);
        if (m.Msg == Win32.WM_EXITSIZEMOVE) BeiHingelegt();
    }
    /// <summary>Alt+F4 schließt nicht Leo.</summary>
    protected override void OnFormClosing(FormClosingEventArgs e) { if (e.CloseReason == CloseReason.UserClosing) e.Cancel = true; base.OnFormClosing(e); }
}

/// <summary>Die große Form: ein gewöhnliches Fenster in der Farbe der Seite.</summary>
internal sealed class Grossfenster : Form
{
    public static readonly Color Dunkel = Color.FromArgb(5, 5, 6);
    /// <summary>Schließen heißt klein werden. Leo bleibt da.</summary>
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)] public Action BeiSchliessen { get; set; } = static () => { };
    public Grossfenster()
    {
        Text = "L.E.O.";
        Icon = Zeichen.App;
        BackColor = Dunkel;
        StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        var s = Schirm.Links();
        var f = s.Nutzbar;
        double b = Math.Min(1180, f.B), h = Math.Min(780, f.H);
        MinimumSize = s.Echt(new(0, 0, Math.Min(1000, f.B), Math.Min(640, f.H))).Size;
        Bounds = s.Echt(new(f.X + (f.B - b) / 2, f.Y + (f.H - h) / 2, b, h));
        // Wie zuletzt, wenn dieser Platz auf dem linken Bildschirm liegt.
        if (Orte.Merker.Text("gross")?.Split('|') is { Length: 5 } l && l[..4].Select(t => int.TryParse(t, CultureInfo.InvariantCulture, out var n) ? n : -99_999).ToArray() is var n && n.Min() > -99_999 && new Rectangle(n[0], n[1], n[2], n[3]) is var r)
        {
            if (s.Hat(r)) Bounds = r;
            if (l[4] == "1") WindowState = FormWindowState.Maximized;
        }
    }
    /// <summary>Geht das Fenster neu auf, dann auf dem linken Bildschirm, auch wenn es zuletzt auf einen anderen gezogen war.</summary>
    public void NachLinks()
    {
        var s = Schirm.Links();
        if (s.Hat(WindowState == FormWindowState.Normal ? Bounds : RestoreBounds)) return;
        var voll = WindowState == FormWindowState.Maximized;
        WindowState = FormWindowState.Normal;
        var f = s.Nutzbar;
        double b = Math.Min(1180, f.B), h = Math.Min(780, f.H);
        Bounds = s.Echt(new(f.X + (f.B - b) / 2, f.Y + (f.H - h) / 2, b, h));
        if (voll) WindowState = FormWindowState.Maximized;
    }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Win32.Titelfarbe(Handle, BackColor); Win32.TitelOhneSymbol(Handle); }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        Orte.Merker.Setze("gross", string.Create(CultureInfo.InvariantCulture, $"{r.X}|{r.Y}|{r.Width}|{r.Height}|{(WindowState == FormWindowState.Maximized ? 1 : 0)}"));
        if (e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; BeiSchliessen(); }
        base.OnFormClosing(e);
    }
}

/// <summary>
/// Ein Leo, zwei Formen, dieselbe Seite: <c>klein</c> schwebt über allem, <c>gross</c> ist ein gewöhnliches Fenster.
/// Auf „Hey Leo“ kommt die kleine Form als Besuch in ihre Ecke, auf den Bildschirm mit dem Mauszeiger. Nach dem Gespräch ist wieder alles wie zuvor. Regeln wie in <c>Fenster.swift</c>.
/// </summary>
internal sealed class Fenster : IDisposable
{
    public enum Gestalt { Gross, Klein }
    private enum Zurueck { Weg, Platz, Gross }
    private sealed class Besuch(Zurueck z, Schirm s) { public Zurueck Zurueck = z; public readonly Auftritt Auftritt = new(DateTime.UtcNow); public Schirm Schirm = s; public bool Geht, Arbeit; }

    /// <summary>Kern oben, Sprechblase darunter; liegt er ganz unten am Rand, steht sie darüber. Und die App erfährt, wann etwas zu lesen ist, damit daneben Klicks durchgehen.</summary>
    public const string Zusatz = """
        if(self===top)addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style'),k='body[data-form=klein]',L=k+'[data-links]',U=k+'[data-drunter]';s.textContent=
        'html{transition:opacity .22s}html.weg{opacity:0}html.fort{opacity:0;transition:none}'+
        L+' #app>#buehne{right:auto;left:0}'+L+' #app::before{right:auto;left:9px}'+L+' #kknoepfe{right:auto;left:0}'+
        U+' #app>#buehne{bottom:auto;top:0}'+U+' #app::before{bottom:auto;top:9px}'+U+' #kknoepfe{bottom:auto;top:88px}'+
        k+' #blase,'+k+'[data-a] #blase{left:auto;right:4px;bottom:136px;max-width:calc(100% - 8px);border-radius:20px;transform:translateY(8px) scale(.96);transform-origin:calc(100% - 62px) 100%}'+
        k+'[data-blase] #blase{transform:none}'+k+' #app>#fuss{left:4px;right:4px;bottom:134px}'+k+'[data-a] #blase{bottom:184px}'+
        L+' #blase{right:auto!important;left:4px!important;transform-origin:62px 100%}'+
        U+' #blase,'+U+'[data-a] #blase{bottom:auto;top:134px;transform-origin:calc(100% - 62px) 0}'+U+' #app>#fuss{bottom:0}'+L+'[data-drunter] #blase{transform-origin:62px 0}';
        document.head.append(s);let war=false;const sag=()=>{const b=document.body,da=b.hasAttribute('data-blase')||b.hasAttribute('data-a');if(da!==war)chrome.webview.postMessage((war=da)?'blase':'keine-blase')};
        new MutationObserver(sag).observe(document.body,{attributes:true,attributeFilter:['data-blase','data-a']})});

        """;

    private readonly Huelle huelle;
    private readonly Seite seite;
    /// <summary>Solange der PC startet, läuft die Seite dort. Danach gehört sie diesen Fenstern.</summary>
    private Startbild? start;
    public bool Startet => start is not null;
    private readonly System.Windows.Forms.Timer uhr = new() { Interval = 500 }, gleiten = new() { Interval = 15 };
    private readonly EventHandler schirme;
    public Kleinfenster Klein { get; } = new();
    public Grossfenster Gross { get; } = new();
    public Gestalt Form { get; private set; }
    /// <summary>Nicht zu sehen. Leo hört weiter und kommt auf Zuruf.</summary>
    public bool Versteckt { get; private set; }
    /// <summary>Die kleine Form bleibt immer liegen, statt nur auf Zuruf zu kommen.</summary>
    public bool Bleibt { get; private set; } = Orte.Merker.Ja("klein.bleibt");
    public Platz Platz { get; private set; } = Platz.Gemerkt(Orte.Merker.Text("platz")) ?? new();
    public Action BeiWechsel { get; set; } = static () => { };
    /// <summary>Klingt die Stimme noch?</summary>
    public Func<bool> Spricht { get; set; } = static () => false;
    public bool ZuBesuch => besuch is not null;
    /// <summary>Er bedient gerade und liegt dafür als flache Leiste oben.</summary>
    public bool Arbeitet => besuch?.Arbeit == true;

    /// <summary>Wohin der Nutzer die kleine Form gezogen hat. Beim nächsten Start ist sie wieder links.</summary>
    private string? daheim;
    private bool breit, liest;
    private Kleinform lage;
    private Schirm schirm = Schirm.Links();
    private Besuch? besuch;
    private int fahrt;
    /// <summary>Hält im großen Fenster das letzte Bild, solange die Seite zu Besuch ist.</summary>
    private PictureBox? standbild;
    /// <summary>Zählt die Umzüge aus dem großen Fenster. Ist einer überholt, findet er nicht mehr statt.</summary>
    private int umzug;
    private bool ziehtUm;

    public Fenster(Huelle h, Seite s, Gestalt f, Startbild? b = null)
    {
        (huelle, seite, Form) = (h, s, f);
        Versteckt = f == Gestalt.Klein && !Bleibt;
        Klein.BeiHingelegt = Hingelegt;
        Gross.BeiSchliessen = () => { Zeige(Gestalt.Klein); if (!Bleibt) Besuche(Zurueck.Weg, Schirm.Links()); };
        // Er ist gerade zu Besuch, und jemand holt das große Fenster nach vorn: Dann gehört die Seite sofort dorthin.
        Gross.Activated += (_, _) =>
        {
            if (besuch?.Zurueck != Zurueck.Gross) return;
            if (Form == Gestalt.Klein) Zeige(Gestalt.Gross); else { EndeBesuch(); BeiWechsel(); }
        };
        Gross.SizeChanged += (_, _) => { if (Form == Gestalt.Gross) s.Sichtbar = Gross.WindowState != FormWindowState.Minimized; };
        uhr.Tick += (_, _) =>
        {
            if (besuch is not { Geht: false } b) return;
            b.Auftritt.Nah = Form == Gestalt.Klein && (Arbeitet ? Klein.Bounds.Contains(Cursor.Position) : Klein.Region?.IsVisible(Klein.PointToClient(Cursor.Position)) == true);
            if (b.Auftritt.SollGehen(DateTime.UtcNow, Spricht())) Geh();
        };
        schirme = (_, _) => Klein.BeginInvoke(() => { if (Form != Gestalt.Klein) return; if (besuch is { } b) b.Schirm = Schirm.Genannt(b.Schirm.Name); Lege(); });
        SystemEvents.DisplaySettingsChanged += schirme;
        s.BeiZeichen = t =>
        {
            liest = t == "blase";
            // Erst wenn die Sprechblase verblasst ist, gehen Klicks dort wieder durch.
            if (liest) Klickflaeche(); else _ = Spaeter(420, () => { if (!liest) Klickflaeche(); });
        };
        s.BeiLeben = () => { start?.Lebenszeichen(); if (Form == Gestalt.Klein) { h.Melde("fenster.form", Wert.O(("form", "klein"))); SageLage(); } };
        _ = Klein.Handle;
        if (b is { Laeuft: true }) Nimm(b); else Wechsle();
    }
    /// <summary>Die Seite läuft im Startbild, bis es geht.</summary>
    public void Nimm(Startbild b)
    {
        (start, Form, Versteckt) = (b, Gestalt.Gross, false);
        EndeBesuch();
        Klein.Hide();
        Gross.Hide();
        b.Uebergib = Uebernimm;
        b.Nimm(seite);
    }
    /// <summary>Das Startbild geht, die Seite zieht hierher um.</summary>
    private void Uebernimm(Gestalt f)
    {
        start = null;
        Form = f;
        Versteckt = f == Gestalt.Klein && !Bleibt;
        if (f == Gestalt.Klein) huelle.Melde("fenster.form", Wert.O(("form", "klein"))); else Gross.NachLinks();
        Wechsle();
        BeiWechsel();
    }
    /// <summary>Was die Seite dazu fragen kann. Meldet sich an, bevor es die Seite gibt, denn dann steht fest, was sie anbietet.</summary>
    public static void Biete(Huelle h, Func<Fenster?> f)
    {
        h.Biete("fenster.form", a =>
        {
            if (f() is not { } w) return Wert.Leer;
            if (a["form"].Wort is { } t) w.Bitte(t == "klein" ? Gestalt.Klein : t == "gross" ? Gestalt.Gross : throw LeoFehler.Fehler("Diese Form kenne ich nicht."), a["breite"].Zahl > Kleinform.Kern + 1);
            return Wert.O(("form", w.Form == Gestalt.Klein ? "klein" : "gross"));
        });
        h.Biete("fenster.zieh", a => { f()?.Zieh(a["zwei"].Ja == true); return Wert.Leer; });
        // Was die Seite gerade tut. Davon hängt ab, wann der Besuch endet.
        h.Biete("fenster.lage", a => { f()?.besuch?.Auftritt.Lage(a["z"].Wort ?? "ruhe", a["dabei"].Ja == true, a["wartet"].Ja == true, DateTime.UtcNow); return Wert.Leer; });
        // Solange er bedient: flache Leiste oben. Danach geht er wie jeder Besuch dorthin zurück, wo er war.
        h.Biete("fenster.arbeit", a => { if (f() is { } w) w.Arbeite(a["an"].Ja ?? true); return Wert.O(("arbeit", f()?.Arbeitet == true)); });
        h.Biete("fenster.ecke", a =>
        {
            if (f() is not { } w) return Wert.Leer;
            if (a["ecke"].Wort is { } t) w.StelleEcke(Platz.Gesagt(t) ?? throw LeoFehler.Fehler("Diese Ecke kenne ich nicht."));
            if (a["bleibt"].Ja is { } b) w.StelleBleibt(b);
            return Wert.O(("ecke", w.Platz.Ecke), ("bleibt", w.Bleibt));
        });
    }

    private void Zieh(bool zwei)
    {
        if (start is not null) return;
        var f = Form == Gestalt.Klein ? (Form)Klein : Gross;
        if (zwei) { if (f == Gross) Gross.WindowState = Gross.WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; return; }
        Win32.ReleaseCapture();
        var p = Cursor.Position;
        Win32.PostMessage(f.Handle, Win32.WM_NCLBUTTONDOWN, Win32.HTCAPTION, (p.Y << 16) | (p.X & 0xFFFF));
    }

    // ---- Auf Zuruf

    /// <summary>„Hey Leo“, Tastenkürzel oder Infobereich. Ist die Seite schon vor Augen, bleibt alles, wie es ist.</summary>
    public void Rufe()
    {
        if (start is not null) return;
        var s = Schirm.Links();
        if (besuch is { } b)
        {
            b.Auftritt.Ruf(DateTime.UtcNow);
            huelle.Melde("fenster.besuch");
            // Er war schon am Gehen, oder ein Bildschirm ist dazugekommen.
            bool anderswo = b.Schirm.Name != s.Name, ging = b.Geht;
            (b.Schirm, b.Geht) = (s, false);
            if (Form == Gestalt.Gross) _ = Leihe(); else if (ging || anderswo || !Klein.Visible) Erscheine(!anderswo && Klein.Visible);
            return;
        }
        if (Form == Gestalt.Gross && WirdGesehen) return;
        if (Form == Gestalt.Klein && !Versteckt) return;
        Besuche(Form == Gestalt.Gross ? Zurueck.Gross : Versteckt ? Zurueck.Weg : Zurueck.Platz, s);
    }
    /// <summary>Leo hat etwas zu sagen, etwa weil ein Wecker klingelt, und ist nicht zu sehen.</summary>
    public void MeldeSich() { if (besuch is null && Form == Gestalt.Klein && Versteckt) Besuche(Zurueck.Weg, Schirm.Links()); }

    private void Arbeite(bool an)
    {
        start?.Schluss(Gestalt.Gross, true);
        if (!an) { if (besuch is { Arbeit: true, Geht: false }) Geh(); return; }
        // Auch wenn er auf einem anderen Bildschirm arbeitet, bleibt er links. Dort sieht man nur seinen Zeiger.
        var s = Schirm.Links();
        if (besuch is not { } b) { Besuche(Form == Gestalt.Gross ? Zurueck.Gross : Versteckt ? Zurueck.Weg : Zurueck.Platz, s, true); return; }
        b.Auftritt.Ruf(DateTime.UtcNow);
        if (b is { Arbeit: true, Geht: false } && b.Schirm.Name == s.Name) return;
        (b.Arbeit, b.Geht, b.Schirm) = (true, false, s);
        if (Form == Gestalt.Gross) _ = Leihe(); else Erscheine(false);
        BeiWechsel();
    }
    private void Besuche(Zurueck z, Schirm s, bool arbeit = false)
    {
        besuch = new(z, s) { Arbeit = arbeit };
        breit = false;
        if (z == Zurueck.Gross) _ = Leihe(); else { Versteckt = false; Erscheine(false); }
        uhr.Start();
        BeiWechsel();
        // Die Seite sagt darauf, was sie gerade tut, auch wenn sich daran nichts geändert hat.
        huelle.Melde("fenster.besuch");
    }

    /// <summary>Gleitet in seine Ecke, über alles andere, ohne die Tastatur zu nehmen.</summary>
    private void Erscheine(bool weiter)
    {
        if (besuch is not { } b || Form != Gestalt.Klein) return;
        Rechne();
        SageLage();
        seite.Sichtbar = true;
        var ziel = schirm.Echt(Flaeche);
        Fahre(weiter ? null : schirm.Echt(Daneben), ziel, true, 420);
    }
    /// <summary>Verabschiedet sich dorthin, wo er vorher war.</summary>
    private void Geh()
    {
        if (besuch is not { } b) return;
        // Die Seite ist nie aus dem großen Fenster herausgekommen. Dann ist auch nichts zurückzubringen.
        if (Form != Gestalt.Klein) { EndeBesuch(); BeiWechsel(); return; }
        b.Geht = true;
        Fahre(null, schirm.Echt(Daneben), false, 300, () =>
        {
            if (besuch is not { Geht: true } || Form != Gestalt.Klein) return;
            EndeBesuch();
            switch (b.Zurueck)
            {
                case Zurueck.Weg: Versteckt = true; Klein.Hide(); seite.Sichtbar = false; break;
                case Zurueck.Platz: Lege(); Blende(true); break;
                case Zurueck.Gross: GibZurueck(); break;
            }
            BeiWechsel();
        });
    }
    private void EndeBesuch() { besuch = null; uhr.Stop(); umzug++; ziehtUm = false; }

    /// <summary>Das große Fenster ist offen, aber nicht vorn: dahinter, verdeckt, auf einem anderen Desktop oder in der Taskleiste. Es bleibt, wo und wie es ist, und zeigt solange ein Standbild.</summary>
    private async Task Leihe()
    {
        if (ziehtUm) return;
        ziehtUm = true;
        var dieser = ++umzug;
        Bitmap? b = null;
        // Ein Standbild braucht nur, was man auch sieht. Ist das Fenster verdeckt, zeichnet der Browserkern nicht, und das Bild kommt nie: Darauf wartet hier niemand länger als einen Wimpernschlag.
        if (Gross.Visible && Gross.WindowState != FormWindowState.Minimized && !Win32.Verhuellt(Gross.Handle))
            try { b = await seite.Bild(350); } catch (Exception e) { Protokoll.Fehler("Standbild", e); }
        if (dieser != umzug) { b?.Dispose(); return; }
        ziehtUm = false;
        if (besuch is null || Form != Gestalt.Gross) { b?.Dispose(); return; }
        NimmStandbild();
        if (b is not null) { standbild = new() { Image = b, SizeMode = PictureBoxSizeMode.StretchImage, Dock = DockStyle.Fill }; Gross.Controls.Add(standbild); }
        Form = Gestalt.Klein;
        seite.Rufe("document.documentElement.className='fort'");
        seite.Zieh(Klein);
        huelle.Melde("fenster.form", Wert.O(("form", "klein")));
        Erscheine(false);
    }
    /// <summary>Die Seite kehrt ins große Fenster zurück, ohne dass es nach vorn kommt.</summary>
    private void GibZurueck()
    {
        Form = Gestalt.Gross;
        Klein.Hide();
        seite.Zieh(Gross);
        seite.Sichtbar = Gross.WindowState != FormWindowState.Minimized;
        huelle.Melde("fenster.form", Wert.O(("form", "gross")));
        seite.Rufe("document.documentElement.className=''");
        // Bis die Seite wieder groß gezeichnet ist, deckt sie das Standbild noch ab.
        standbild?.BringToFront();
        _ = Spaeter(350, NimmStandbild);
    }
    private void NimmStandbild() { if (standbild is not { } v) return; standbild = null; Gross.Controls.Remove(v); v.Image?.Dispose(); v.Dispose(); }

    // ---- Zeigen und verstecken

    /// <summary>Von der App aus: Infobereich, Schließknopf, zweiter Start. Die Seite erfährt es und zeichnet sich passend.</summary>
    public void Zeige(Gestalt f)
    {
        if (start is { } b) { b.Schluss(f); return; }
        var neu = f != Form;
        // Wer nur zu Besuch in der Ecke war, macht nichts auf: Dann läuft das Gespräch schon.
        var auf = f == Gestalt.Gross && besuch is null && (neu || !Gross.Visible);
        EndeBesuch();
        Versteckt = false;
        if (auf && !Gross.Visible) Gross.NachLinks();
        if (neu) huelle.Melde("fenster.form", Wert.O(("form", f == Gestalt.Klein ? "klein" : "gross")));
        Stelle(f);
        if (f == Gestalt.Gross) { NimmStandbild(); NachVorn(); if (auf) huelle.Melde("fenster.auf"); } else if (!neu) { NimmStandbild(); Gross.Hide(); seite.Sichtbar = true; Lege(); Blende(true); }
        BeiWechsel();
    }
    /// <summary>Die kleine Form auf ausdrücklichen Wunsch: Sie bleibt liegen.</summary>
    public void ZeigeKleinUndBleib() { MerkeBleibt(true); Zeige(Gestalt.Klein); }
    public void StelleBleibt(bool b)
    {
        if (b == Bleibt) return;
        MerkeBleibt(b);
        if (Form == Gestalt.Klein)
        {
            if (besuch is { } s) { if (s.Zurueck != Zurueck.Gross) s.Zurueck = b ? Zurueck.Platz : Zurueck.Weg; }
            else if (b && Versteckt) Zeige(Gestalt.Klein);
            else if (!b && !Versteckt) Besuche(Zurueck.Weg, schirm);
        }
        BeiWechsel();
    }
    private void MerkeBleibt(bool b) { Bleibt = b; Orte.Merker.Setze("klein.bleibt", b); }

    /// <summary>Sieht der Nutzer die Seite gerade wirklich?</summary>
    public bool WirdGesehen => start is not null || Form == Gestalt.Gross && Gross.Visible && Gross.WindowState != FormWindowState.Minimized && Win32.GetForegroundWindow() == Gross.Handle;

    /// <summary>Die Seite bittet um eine Form: ein Knopf darin, „mach dich groß“, oder etwas, das nur im großen Fenster Platz hat.</summary>
    private void Bitte(Gestalt f, bool b)
    {
        breit = f == Gestalt.Klein && b;
        if (start is { } sb) { if (f == Gestalt.Klein) { MerkeBleibt(true); sb.Schluss(f); } return; }
        if (f == Form)
        {
            // Zu Besuch ist das Fenster von Anfang an groß genug.
            if (f == Gestalt.Klein && besuch is null && !Versteckt) Lege();
            return;
        }
        EndeBesuch();
        if (f == Gestalt.Klein) MerkeBleibt(true);
        Stelle(f);
        NimmStandbild();
    }
    private void Stelle(Gestalt f)
    {
        var neu = f != Form;
        Form = f;
        if (neu) { Versteckt = breit = false; Wechsle(); BeiWechsel(); } else if (f == Gestalt.Klein) Lege();
    }
    private void Wechsle()
    {
        fahrt++;
        gleiten.Stop();
        seite.Rufe("document.documentElement.className='fort'");
        if (Form == Gestalt.Gross)
        {
            Klein.Hide();
            Gross.Show();
            seite.Zieh(Gross);
            seite.Sichtbar = true;
            NachVorn();
            _ = Spaeter(60, () => { if (Form == Gestalt.Gross) seite.Rufe("document.documentElement.className=''"); });
            return;
        }
        Gross.Hide();
        seite.Zieh(Klein);
        Lege();
        seite.Sichtbar = !Versteckt;
        // Einen Augenblick später hat die Seite ihre kleine Form gezeichnet.
        if (!Versteckt) _ = Spaeter(90, () => { if (Form == Gestalt.Klein && !Versteckt && besuch is null) Blende(true); });
    }
    private void NachVorn()
    {
        if (Gross.WindowState == FormWindowState.Minimized) Gross.WindowState = FormWindowState.Normal;
        Gross.Show();
        Gross.Activate();
        Win32.SetForegroundWindow(Gross.Handle);
    }

    // ---- Lage

    /// <summary>Der Nutzer möchte keine Bewegung auf dem Bildschirm.</summary>
    public static bool Ruhig => !SystemInformation.UIEffectsEnabled;
    private async Task Spaeter(int ms, Action f) { await Task.Delay(ms); if (!Klein.IsDisposed) f(); }

    /// <summary>Wo das kleine Fenster liegen soll, und wo es herkommt.</summary>
    private Feld Flaeche => Arbeitet ? Arbeitsform.Lage(Arbeitsform.Gemerkt(Orte.Merker.Text("platz.arbeit")), schirm.Nutzbar) : lage.Fenster;
    private Feld Daneben => Ruhig ? Flaeche : Arbeitet ? Arbeitsform.Daneben(Flaeche) : Kleinform.Daneben(lage.Fenster, lage.Rechts);

    private void Rechne()
    {
        schirm = besuch?.Schirm ?? Schirm.Genannt(daheim);
        var f = schirm.Nutzbar;
        lage = new(besuch is null ? Platz.Rahmen(Kleinform.Kern, Kleinform.Kern, f) : Kleinform.Besuch(Platz, f), besuch is not null || breit, f);
    }
    /// <summary>Legt die kleine Form an ihren Platz. Kommt eine Sprechblase dazu, bleibt der Kern stehen.</summary>
    private void Lege()
    {
        Rechne();
        SageLage();
        gleiten.Stop();
        fahrt++;
        Setze(schirm.Echt(Flaeche), !Versteckt);
    }
    private void Setze(Rectangle r, bool zeigen)
    {
        Win32.SetWindowPos(Klein.Handle, Win32.HWND_TOPMOST, r.X, r.Y, r.Width, r.Height, Win32.SWP_NOACTIVATE);
        if (zeigen && !Klein.Visible) Klein.Show();
        Klickflaeche();
    }
    /// <summary>Klicks gehören Leo nur auf dem Kern und auf einer sichtbaren Sprechblase. Daneben gehen sie an das Programm darunter.</summary>
    private void Klickflaeche()
    {
        var k = schirm.Mal;
        var g = Klein.ClientSize;
        if (Arbeitet) { var ganz = Klein.Region; Klein.Region = null; ganz?.Dispose(); return; }
        var kern = new Rectangle((int)(lage.KernX * k), (int)(lage.KernY * k), (int)Math.Ceiling(Kleinform.Kern * k), (int)Math.Ceiling(Kleinform.Kern * k));
        var r = new Region(kern);
        if (liest) r.Union(new Rectangle(0, lage.Drunter ? kern.Bottom : 0, g.Width, g.Height - kern.Height));
        var alt = Klein.Region;
        Klein.Region = r;
        alt?.Dispose();
    }
    /// <summary>Sagt der Seite, auf welcher Seite der Kern steht und ob die Sprechblase darunter Platz hat.</summary>
    private void SageLage()
    {
        bool l = !lage.Rechts && !Arbeitet, u = lage.Drunter && !Arbeitet;
        seite.Rufe($"(b=>{{if(!b)return;const w=()=>['links','drunter','arbeit'].map(k=>b.hasAttribute('data-'+k))+'',v=w();b.toggleAttribute('data-links',{Js(l)});b.toggleAttribute('data-drunter',{Js(u)});b.toggleAttribute('data-arbeit',{Js(Arbeitet)});if(v!==w())dispatchEvent(new Event('resize'))}})(document.body)");
    }
    private static string Js(bool b) => b ? "true" : "false";

    /// <param name="von">Anfang der Fahrt; ohne Angabe von dort, wo er gerade ist.</param>
    private void Fahre(Rectangle? von, Rectangle nach, bool sichtbar, int ms, Action? danach = null)
    {
        var diese = ++fahrt;
        gleiten.Stop();
        if (von is { } a) { seite.Rufe("document.documentElement.className='fort'"); Setze(a, true); }
        var start = Klein.Bounds;
        async Task los()
        {
            // Hinein erst, wenn die Seite sich klein gezeichnet hat.
            if (von is not null) await Task.Delay(80);
            if (fahrt != diese || Klein.IsDisposed) return;
            Blende(sichtbar);
            var t0 = Environment.TickCount64;
            void schritt(object? s, EventArgs e)
            {
                var t = Math.Min(1, (Environment.TickCount64 - t0) / (double)ms);
                if (fahrt == diese)
                {
                    var k = sichtbar ? 1 - Math.Pow(1 - t, 4) : t * t;
                    Win32.SetWindowPos(Klein.Handle, 0, (int)Math.Round(start.X + (nach.X - start.X) * k), (int)Math.Round(start.Y + (nach.Y - start.Y) * k), 0, 0, Win32.SWP_NOACTIVATE | Win32.SWP_NOSIZE | Win32.SWP_NOZORDER);
                    if (t < 1) return;
                    gleiten.Stop();
                }
                gleiten.Tick -= schritt;
                if (fahrt == diese) danach?.Invoke();
            }
            gleiten.Tick += schritt;
            gleiten.Start();
        }
        _ = los();
    }
    private void Blende(bool an) { if (an && !Klein.Visible && Form == Gestalt.Klein) Klein.Show(); seite.Rufe($"document.documentElement.className='{(an ? "" : "weg")}'"); }

    /// <summary>Eine der vier Ecken. Er zeigt gleich, wo das ist.</summary>
    public void StelleEcke(string e) { Merke(new(e)); if (Form == Gestalt.Klein && !Versteckt) Lege(); }
    private void Merke(Platz p) { Platz = p; Orte.Merker.Setze("platz", p.Merken); }

    /// <summary>Hingelegt vom Nutzer: Dort liegt er ab jetzt, auf jedem Bildschirm im selben Abstand zur Ecke.</summary>
    private void Hingelegt()
    {
        if (Form != Gestalt.Klein || Versteckt) return;
        var s = Schirm.Bei(Klein.Bounds);
        if (besuch is { Arbeit: true } a)
        {
            // Beim Bedienen rastet er oben ein: Mitte, links oder rechts. Sein gewöhnlicher Platz bleibt davon unberührt.
            var r = new Feld(Klein.Left / s.Mal, Klein.Top / s.Mal, Klein.Width / s.Mal, Klein.Height / s.Mal);
            Orte.Merker.Setze("platz.arbeit", Arbeitsform.Naechste(r, s.Nutzbar));
            a.Schirm = s;
            Rechne();
            Fahre(null, s.Echt(Flaeche), true, 260);
            return;
        }
        double x = Klein.Left / s.Mal + lage.KernX, y = Klein.Top / s.Mal + lage.KernY;
        Merke(Platz.Von(new(x, y, Kleinform.Kern, Kleinform.Kern), s.Nutzbar));
        if (besuch is { } b) b.Schirm = s;
        if (besuch is null || besuch.Zurueck == Zurueck.Platz) daheim = s.Name;
        // Der andere Bildschirm löst vielleicht anders auf, und die Sprechblase braucht Platz.
        Lege();
    }

    public void Dispose()
    {
        SystemEvents.DisplaySettingsChanged -= schirme;
        uhr.Dispose();
        gleiten.Dispose();
        Klein.Dispose();
        Gross.Dispose();
    }
}
