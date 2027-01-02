using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;

namespace Leo;

/// <summary>
/// Der lebendige Hintergrund: auf jedem Bildschirm die Seite mit eigenem Motiv, hinter den Symbolen des Schreibtischs. Das Hintergrundbild des Nutzers bleibt, wie es ist; endet Leo, ist es wieder zu sehen.
/// Alles läuft auf einem eigenen Faden, denn wer in ein Fenster des Explorers einzieht, teilt sich mit ihm die Eingaben: Stockt der Explorer, soll nicht auch das Gespräch stocken.
/// </summary>
internal sealed class Hintergrund : IDisposable
{
    private const string merker = "hintergrund";
    private Werk? werk;
    private Bedarf bedarf = Bedarf.Nichts;
    private Action<Bedarf> beiBedarf = static _ => { };
    private readonly Huelle huelle;
    /// <summary>Was ein Knopf auf dem Hintergrund auslösen darf, mehr nicht.</summary>
    private static readonly HashSet<string> erlaubt = ["pause", "weiter", "naechstes", "vorheriges", "stelle"];

    public Hintergrund(Huelle h)
    {
        huelle = h;
        h.Biete("hintergrund", _ => Stand());
        h.Biete("hintergrund.stand", _ => Stand());
        h.Biete("hintergrund.setze", async a => { await Stelle(a["an"].Ja ?? true); return Stand(); });
        h.Biete("hintergrund.sag", a => { werk?.Sag(a); return Wert.Leer; });
    }

    /// <summary>Er ist gerade auf dem Schreibtisch.</summary>
    public bool Zeigt => werk is { Haengt: > 0 };
    /// <summary>Vom Nutzer gewünscht. Vorgabe: ja.</summary>
    public static bool An => Orte.Merker.Ja(merker, true);
    private Wert Stand() => Wert.O(("an", An), ("zeigt", werk?.Haengt ?? 0), ("grund", werk?.Grund), ("schirme", Wert.Liste(Wand.Ordne(Win32.Bildschirme()).Select(p => p.Stand))));

    /// <summary>Was auf dem Hintergrund steht, kommt von hier: die Werte des Rechners und die Musik. Beide arbeiten nur, solange es jemand sieht.</summary>
    public void Verbinde(Rechnerdienst rechner, Musikdienst musik)
    {
        rechner.BeiStand = Sag;
        musik.BeiWand = Sag;
        beiBedarf = b => { rechner.Stelle(b.Rechner); musik.Stelle(b.Musik, b.Klang); };
        beiBedarf(bedarf);
    }
    private void Sag(Wert d) => werk?.Sag(d);
    private void Bedarfe(Bedarf b) => huelle.Hauptfaden(() => { if (b == bedarf) return; bedarf = b; beiBedarf(b); });
    /// <summary>Ein Knopf auf dem Hintergrund. Er darf nur, was in <see cref="erlaubt"/> steht, und geht denselben Weg wie ein gesprochener Wunsch.</summary>
    private Task<Wert> Musik(Wert a)
    {
        var was = a.Pflicht("aktion", "was ich tun soll");
        if (!erlaubt.Contains(was)) throw LeoFehler.NichtErlaubt("Das geht vom Hintergrund aus nicht.");
        var z = new TaskCompletionSource<Wert>(TaskCreationOptions.RunContinuationsAsynchronously);
        huelle.Hauptfaden(async () => { try { z.SetResult(await huelle.Tu("musik.tu", Wert.O(("aktion", was), ("wert", a["wert"])))); } catch (Exception e) { z.SetException(e); } });
        return z.Task;
    }

    /// <summary>Beim Start der App, ohne auf etwas zu warten.</summary>
    public void Beginne() { if (An) werk ??= Werk.Beginne(this); }
    /// <summary>Schaltet um und sagt es, wenn der Hintergrund nicht erscheint.</summary>
    public async Task Stelle(bool an)
    {
        Orte.Merker.Setze(merker, an);
        if (!an) { Dispose(); return; }
        Beginne();
        for (var u = Stopwatch.StartNew(); werk is { Haengt: 0 } w; await Task.Delay(100))
            if (u.Elapsed.TotalSeconds > (w.Grund is null ? 20 : 3)) throw LeoFehler.Fehler(w.Grund ?? "Der Hintergrund braucht ungewöhnlich lange. Er erscheint, sobald der Schreibtisch bereit ist.");
    }
    /// <summary>Hält an, solange jemand spielt. Der Wunsch des Nutzers bleibt gespeichert, danach geht es damit weiter.</summary>
    public void Ruhe(bool an) { if (an) Dispose(); else Beginne(); }
    public void Dispose() { werk?.Ende(); werk = null; bedarf = Bedarf.Nichts; beiBedarf(bedarf); }
#if PRUEFUNG
    public Task<T> Drin<T>(Func<IReadOnlyList<Tafel>, Task<T>> f) => werk!.Drin(f);
#endif

    /// <summary>Wo der Hintergrund hängt.</summary>
    /// <param name="Symbole">Fenster mit den Symbolen, wenn der Hintergrund gleich dahinter liegen muss</param>
    internal sealed record Traeger(IntPtr F, IntPtr Symbole)
    {
        public bool Lebt => Win32.IsWindow(F) && (Symbole == 0 || Win32.IsWindow(Symbole));
        public Feld Lage => Win32.GetWindowRect(F, out var k) ? Win32.Als(k) : default;

        /// <summary>
        /// Bittet den Schreibtisch, Symbole und Bild zu trennen. Bis Windows 11 23H2 entsteht dabei hinter dem Fenster mit den Symbolen ein leeres namens WorkerW.
        /// Ab 24H2 ist der Schreibtisch selbst durchsichtig und trägt beides: vorn die Symbole, hinten WorkerW mit dem Bild. Dazwischen ist Platz.
        /// </summary>
        public static Traeger? Finde()
        {
            var tisch = Win32.FindWindowEx(0, 0, "Progman", null);
            if (tisch == 0) return null;
            foreach (var (w, l) in new[] { (0xD, 1), (0, 0) })
            {
                Win32.SendMessageTimeout(tisch, 0x52C, w, l, 2, 1000, out _);
                IntPtr innen = Win32.FindWindowEx(tisch, 0, "SHELLDLL_DefView", null), hinten = 0;
                if (innen != 0 && (Win32.GetWindowLongPtr(tisch, -20) & 0x200000) != 0) return new(tisch, innen);
                _ = Win32.EnumWindows((f, _) =>
                {
                    if (Win32.FindWindowEx(f, 0, "SHELLDLL_DefView", null) == 0) return 1;
                    hinten = Win32.FindWindowEx(0, f, "WorkerW", null);
                    return hinten == 0 ? 1 : 0;
                }, 0);
                if (hinten == 0) hinten = Win32.FindWindowEx(tisch, 0, "WorkerW", null);
                if (hinten != 0) return new(hinten, 0);
            }
            return null;
        }
    }

    /// <summary>Hält alle Hintergrundfenster und lebt auf seinem eigenen Faden. Sein eigenes Fenster sieht niemand; es hört nur, was Windows allen Fenstern sagt.</summary>
    private sealed class Werk : NativeWindow
    {
        private static readonly uint taskleisteNeu = Win32.RegisterWindowMessage("TaskbarCreated");
        private static readonly Guid anzeige = new("2B84C20E-AD23-4DDF-93DB-05FFBD7EFCA5");
        private readonly ManualResetEventSlim bereit = new();
        private readonly List<Tafel> tafeln = [];
        private readonly Verpasst letzte = new();
        private Thread faden = null!;
        private SynchronizationContext takt = null!;
        private System.Windows.Forms.Timer uhr = null!, bald = null!;
        private readonly Hintergrund chef;
        private CoreWebView2Environment? umgebung;
        private Wandmaus? maus;
        private DateTime symbolZeit;
        private Ausweichlage liegt = new();
        private Traeger? traeger;
        private List<Bildflaeche> schirme = [];
        private bool dabei, nochmal, neu, zu, gesperrt, dunkel;
        private DateTime wieder;
        private volatile int haengt;
        private volatile string? grund;

        /// <summary>So viele Bildschirme haben ihn gerade.</summary>
        public int Haengt => haengt;
        /// <summary>Warum nichts zu sehen ist.</summary>
        public string? Grund => grund;

        private Werk(Hintergrund c) => chef = c;
        public static Werk Beginne(Hintergrund c)
        {
            var w = new Werk(c);
            w.faden = new(w.Laufe) { IsBackground = true, Name = "Hintergrund" };
            w.faden.SetApartmentState(ApartmentState.STA);
            w.faden.Start();
            w.bereit.Wait(5000);
            return w;
        }
        public void Sag(Wert d) => takt.Post(_ => { letzte.Merke(d); foreach (var t in tafeln) t.Sag(d); }, null);
        public void Ende()
        {
            takt.Post(_ => { zu = true; Application.ExitThread(); }, null);
            if (Thread.CurrentThread != faden) faden.Join(4000);
        }
#if PRUEFUNG
        public Task<T> Drin<T>(Func<IReadOnlyList<Tafel>, Task<T>> f)
        {
            var z = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
            takt.Post(async _ => { try { z.SetResult(await f(tafeln)); } catch (Exception e) { z.SetException(e); } }, null);
            return z.Task;
        }
#endif

        private void Laufe()
        {
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException, true);
            Application.ThreadException += (_, e) => Protokoll.Fehler("Hintergrund", e.Exception);
            SynchronizationContext.SetSynchronizationContext(takt = new WindowsFormsSynchronizationContext());
            bereit.Set();
            IntPtr strom = 0;
            List<IntPtr> haken = [];
            // Ein anderes Fenster vorn, eines verkleinert oder zurückgeholt: gleich nachsehen, was noch zu sehen ist.
            Win32.EreignisRuf ruf = (_, _, _, _, _, _, _) => { if (!dabei) Ruhe(); };
            try
            {
                CreateHandle(new() { Style = unchecked((int)0x80000000), ExStyle = 0x80 });
                Win32.WTSRegisterSessionNotification(Handle, 0);
                strom = Win32.RegisterPowerSettingNotification(Handle, anzeige, 0);
                haken.Add(Win32.SetWinEventHook(3, 3, 0, ruf, 0, 0, 0));
                haken.Add(Win32.SetWinEventHook(0x16, 0x17, 0, ruf, 0, 0, 0));
                maus = new(Handle, (x, y) => tafeln.Find(t => t.Regel.Sichtbar && t.Will.Maus && x >= t.Platz.Schirm.Ganz.X && x < t.Platz.Schirm.Ganz.Rechts && y >= t.Platz.Schirm.Ganz.Y && y < t.Platz.Schirm.Ganz.Unten));
                uhr = new() { Interval = 1000 };
                uhr.Tick += (_, _) => Sieh();
                bald = new();
                bald.Tick += (_, _) => { bald.Stop(); Richte(); };
                uhr.Start();
                takt.Post(_ => Richte(), null);
                Application.Run();
            }
            catch (Exception e) { Protokoll.Fehler("Hintergrund", e); grund = "Der Hintergrund ließ sich nicht starten."; }
            zu = true;
            maus?.Dispose();
            uhr?.Dispose();
            bald?.Dispose();
            foreach (var h in haken) Win32.UnhookWinEvent(h);
            GC.KeepAlive(ruf);
            Raeume();
            if (strom != 0) Win32.UnregisterPowerSettingNotification(strom);
            if (Handle != 0) { Win32.WTSUnRegisterSessionNotification(Handle); DestroyHandle(); }
        }

        protected override unsafe void WndProc(ref Message m)
        {
            if (m.Msg == 0xFF) maus?.Nimm(m.LParam);
            else if (m.Msg == 0x7E) Bald(600);
            // Der Explorer ist neu gestartet, die alten Fenster gingen mit ihm unter.
            else if (m.Msg == (int)taskleisteNeu) { neu = true; Bald(1000); }
            else if (m.Msg == 0x2B1 && (int)m.WParam is 7 or 8) { gesperrt = (int)m.WParam == 7; if (!dabei) Ruhe(); }
            else if (m.Msg == 0x218 && (int)m.WParam == 0x8013 && ((Win32.Stromlage*)m.LParam)->Was == anzeige) { dunkel = ((Win32.Stromlage*)m.LParam)->Wert == 0; if (!dabei) Ruhe(); }
            base.WndProc(ref m);
        }
        private void Bald(int ms) { if (bald is null) return; bald.Stop(); bald.Interval = ms; bald.Start(); }

        /// <summary>Jede Sekunde: Hängt noch alles, wo es hingehört? Windows meldet nicht jeden Umbau des Schreibtischs.</summary>
        private void Sieh()
        {
            if (dabei || bald.Enabled) return;
            if (traeger is not { Lebt: true } t || tafeln.Count == 0 || tafeln.Any(f => !f.Lebt) || !Win32.Bildschirme().SequenceEqual(schirme)) { if (DateTime.UtcNow >= wieder) Richte(); return; }
            var lage = t.Lage;
            foreach (var f in tafeln) f.Rueck(f.Platz, lage);
            Ruhe();
        }

        private async void Richte()
        {
            if (dabei) { nochmal = true; return; }
            dabei = true;
            try { do { nochmal = false; await Verteile(); } while (nochmal && !zu); }
            catch (Exception e)
            {
                Protokoll.Fehler("Hintergrund", e);
                Raeume();
                (grund, wieder) = (e is LeoFehler i ? i.Satz : "Der Hintergrund ließ sich nicht aufbauen.", DateTime.UtcNow.AddSeconds(15));
            }
            finally { dabei = false; }
        }
        private async Task Verteile()
        {
            if (neu || traeger is not { Lebt: true } || tafeln.Any(t => !t.Lebt)) { neu = false; Raeume(); traeger = Traeger.Finde(); }
            if (traeger is not { } tr) { (grund, wieder) = ("Windows gibt gerade keinen Platz hinter den Symbolen des Schreibtischs frei.", DateTime.UtcNow.AddSeconds(3)); return; }
            schirme = Win32.Bildschirme();
            var plan = Wand.Ordne(schirme);
            if (!tafeln.Select(t => t.Platz.Frage).SequenceEqual(plan.Select(p => p.Frage))) Leere();
            umgebung ??= await Seite.Umgebung();
            for (var i = 0; i < plan.Count && !zu; i++)
            {
                if (i < tafeln.Count) { tafeln[i].Rueck(plan[i], tr.Lage); continue; }
                var t = new Tafel(tr, plan[i], takt, chef.Musik, () => { symbolZeit = default; if (!dabei) Ruhe(); });
                tafeln.Add(t);
                await t.Baue(umgebung, letzte.Alle);
            }
            if (zu) return;
            (haengt, grund) = (tafeln.Count, null);
            Ruhe();
        }

        private void Ruhe()
        {
            if (tafeln.Count == 0) return;
            bool unsichtbar = gesperrt || dunkel, sparsam = Win32.Sparsam, langsam = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;
            var fenster = unsichtbar ? [] : Davor();
            foreach (var t in tafeln) { var (ruhe, schlaf) = t.Regel.Pruefe(Wand.Verdeckt(t.Platz.Schirm, fenster), unsichtbar, sparsam, DateTime.UtcNow); t.Stelle(ruhe, schlaf, langsam); }
            var b = tafeln.Where(t => t.Regel.Sichtbar).Aggregate(Bedarf.Nichts, (b, t) => b.Und(t.Will));
            maus?.Stelle(b.Maus);
            chef.Bedarfe(b);
            // Die Anzeigen weichen den Symbolen aus. Die wandern selten, darum genügt ein Blick ab und zu. Hat sich etwas geändert, folgt gleich ein zweiter: Erst wenn er dasselbe zeigt, rücken die Anzeigen.
            if (b == Bedarf.Nichts || DateTime.UtcNow - symbolZeit < TimeSpan.FromSeconds(liegt.Unsicher ? 1.5 : 12)) return;
            symbolZeit = DateTime.UtcNow;
            if (liegt.Sieh(Wandmaus.Symbole()) is { } symbole) foreach (var t in tafeln) t.Weiche(symbole);
        }
        /// <summary>Alle Fenster, die etwas verdecken können. Überlagerungen, durch die man klickt, und Werkzeugfenster zählen nicht.</summary>
        private static List<Feld> Davor()
        {
            List<Feld> l = [];
            _ = Win32.EnumWindows((f, _) =>
            {
                if (Win32.IsWindowVisible(f) && !Win32.IsIconic(f) && ((long)Win32.GetWindowLongPtr(f, -20) & 0x080000A0) == 0 && !Win32.Verhuellt(f) && !Fremdes.Grund(Win32.Klasse(f)) && Win32.Rahmen(f) is { } k) l.Add(Win32.Als(k));
                return 1;
            }, 0);
            return l;
        }

        private void Leere() { haengt = 0; foreach (var t in tafeln) t.Schliesse(); tafeln.Clear(); maus?.Stelle(false); chef.Bedarfe(Bedarf.Nichts); symbolZeit = default; liegt = new(); }
        /// <summary>Schließt alles und lässt den Schreibtisch sein eigenes Bild neu zeichnen.</summary>
        private void Raeume()
        {
            var da = tafeln.Count > 0;
            Leere();
            if (da && traeger is { Lebt: true } t) Win32.RedrawWindow(t.F, 0, 0, 0x1 | 0x4 | 0x80);
            traeger = null;
        }
    }

    /// <summary>Der Hintergrund eines Bildschirms: ein Kindfenster des Schreibtischs mit der Seite darin. Stumm, ohne Mikrofon, und an die App kommt es nur mit „hintergrund.“ heran.</summary>
    internal sealed class Tafel : NativeWindow
    {
        private static readonly Color dunkel = Color.FromArgb(4, 7, 13);
        private readonly Huelle huelle = new("windows");
        private readonly Verpasst verpasst = new();
        private readonly Traeger traeger;
        private readonly SynchronizationContext takt;
        private readonly Bruecke bruecke;
        private CoreWebView2Controller? regler;
        private Feld lage;
        private int stuerze;
        private bool zu;
        private Wert symbole;
        /// <summary>Was die Anzeigen auf diesem Bildschirm brauchen.</summary>
        public Bedarf Will { get; private set; } = Bedarf.Nichts;
        public Wandplatz Platz { get; private set; }
        public Wandruhe Regel { get; } = new();
        public bool Ruht { get; private set; }
        /// <summary>Auf Akku zeichnet die Seite halb so oft.</summary>
        private bool langsam;
        /// <summary>Nichts von ihm ist zu sehen, die Seite ist angehalten.</summary>
        public bool Schlaeft { get; private set; }
        public bool Lebt => Handle != 0 && Win32.IsWindow(Handle);

        /// <param name="musik">ein Knopf für die Musik</param><param name="neuerBedarf">Die Seite braucht jetzt anderes als vorher.</param>
        public Tafel(Traeger t, Wandplatz p, SynchronizationContext takt, Func<Wert, Task<Wert>> musik, Action neuerBedarf)
        {
            (traeger, Platz, this.takt) = (t, p, takt);
            lage = Wand.Darin(p.Schirm.Ganz, t.Lage);
            // Kind, beschneidet Nachbarn, nimmt weder Maus noch Tastatur (siehe Wandmaus). Im durchsichtigen Schreibtisch ab 24H2 braucht es eine eigene Zeichenfläche (geschichtet).
            CreateHandle(new() { Parent = t.F, X = (int)lage.X, Y = (int)lage.Y, Width = (int)lage.B, Height = (int)lage.H, Style = 0x40000000 | 0x04000000 | 0x02000000 | 0x08000000, ExStyle = 0x08000000 | 0x4 | (t.Symbole != 0 ? 0x80000 : 0) });
            if (t.Symbole != 0) Win32.SetLayeredWindowAttributes(Handle, 0, 255, 2);
            huelle.Hauptfaden = f => takt.Post(_ => { if (!zu) f(); }, null);
            huelle.Biete("hintergrund.bereit", _ => Platz.Stand.Mit("von", Platz.Von).Mit("ruhe", Ruht).Mit("langsam", langsam).Mit("rand", Platz.Rand).Mit("symbole", symbole));
            huelle.Biete("hintergrund.will", a => { Will = Bedarf.Aus(a); neuerBedarf(); return Wert.Leer; });
            huelle.Biete("hintergrund.musik", musik);
            bruecke = new(huelle, t => Versuche(() => regler?.CoreWebView2.PostWebMessageAsJson(t)));
        }

        public async Task Baue(CoreWebView2Environment u, IReadOnlyList<Wert> letzte)
        {
            var r = await u.CreateCoreWebView2ControllerAsync(Handle);
            if (zu) { r.Close(); return; }
            regler = r;
            // Entsteht der Browserkern in einem noch versteckten Fenster, hält er sich selbst für versteckt und zeichnet nie. Man muss es ihm sagen.
            r.IsVisible = true;
            r.DefaultBackgroundColor = dunkel;
            // Das Fenster gehört zum Schreibtisch, und der rechnet mit dem Hauptbildschirm. Darum sagt Leo selbst, wie fein dieser hier auflöst.
            r.ShouldDetectMonitorScaleChanges = false;
            Passe();
            var k = r.CoreWebView2;
            Seite.Sichere(u, k, new(Path.Combine(Orte.Teile, "Seite"), static () => null), static _ => { });
            k.IsMuted = true;
            k.WebMessageReceived += (_, a) => { if (Seite.Eigen(a.Source)) { var t = a.TryGetWebMessageAsString(); huelle.Hauptfaden(() => bruecke.Nimm(t)); } };
            k.NavigationCompleted += (_, a) => { if (a.IsSuccess) huelle.Hauptfaden(bruecke.Lebe); Erscheine(); };
            k.ProcessFailed += (_, a) =>
            {
                Protokoll.Notiz("Hintergrund: " + a.ProcessFailedKind);
                if (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited && ++stuerze < 4) huelle.Hauptfaden(() => Lade([]));
            };
#if PRUEFUNG
            await k.AddScriptToExecuteOnDocumentCreatedAsync(bruecke.Skript() + Selbsttest.Zusatz);
#else
            await k.AddScriptToExecuteOnDocumentCreatedAsync(bruecke.Skript());
#endif
            if (!zu) Lade(letzte);
        }
        private void Lade(IReadOnlyList<Wert> letzte) => Versuche(() =>
        {
            bruecke.Neu();
            Will = Bedarf.Nichts;
            foreach (var d in letzte) huelle.Melde("hintergrund.sag", d);
            if (Ruht || langsam) SageRuhe();
            regler?.CoreWebView2.Navigate(Seitenlader.Start + Platz.Frage);
        });
        /// <summary>Erst wenn die Seite steht. Bis dahin sieht man das Bild des Nutzers.</summary>
        private async void Erscheine()
        {
            await Task.Delay(250);
            if (Lebt && !zu) Win32.SetWindowPos(Handle, traeger.Symbole, 0, 0, 0, 0, Win32.SWP_NOMOVE | Win32.SWP_NOSIZE | Win32.SWP_NOACTIVATE | Win32.SWP_SHOWWINDOW | (traeger.Symbole == 0 ? Win32.SWP_NOZORDER : 0));
        }

        /// <summary>Bildschirm oder Schreibtisch haben sich verschoben oder eine andere Größe.</summary>
        public void Rueck(Wandplatz p, Feld darin)
        {
            var l = Wand.Darin(p.Schirm.Ganz, darin);
            if (l == lage && p == Platz) return;
            (Platz, lage) = (p, l);
            Win32.SetWindowPos(Handle, 0, (int)l.X, (int)l.Y, (int)l.B, (int)l.H, Win32.SWP_NOZORDER | Win32.SWP_NOACTIVATE);
            Passe();
        }
        private void Passe() => Versuche(() => { if (regler is not { } r) return; r.RasterizationScale = Platz.Schirm.Mal; r.Bounds = new(0, 0, (int)lage.B, (int)lage.H); });

        /// <summary>Etwas nur für diesen Bildschirm. Schläft er, ist es verfallen.</summary>
        public void Melde(string was, Wert d) { if (!Schlaeft && !zu) huelle.Melde(was, d); }
        public void Weiche(IEnumerable<Feld> alle)
        {
            var s = Platz.Symbole(alle);
            if (s == symbole) return;
            symbole = s;
            Melde("hintergrund.symbole", Wert.O(("felder", s)));
        }
        public void Sag(Wert d) { if (Schlaeft) verpasst.Merke(d); else huelle.Melde("hintergrund.sag", d); }
        private void SageRuhe() => huelle.Melde("hintergrund.ruhe", Wert.O(("ruhe", Ruht), ("langsam", langsam)));
        public void Stelle(bool ruhe, bool schlaf, bool akku)
        {
            if (Schlaeft && !schlaf)
            {
                Schlaeft = false;
                Versuche(() => { if (regler is not { } r) return; r.IsVisible = true; if (r.CoreWebView2.IsSuspended) r.CoreWebView2.Resume(); });
                foreach (var d in verpasst.Nimm()) huelle.Melde("hintergrund.sag", d);
            }
            if (ruhe != Ruht || akku != langsam) { (Ruht, langsam) = (ruhe, akku); SageRuhe(); }
            if (schlaf && !Schlaeft) { Schlaeft = true; Schlafe(); }
        }
        private async void Schlafe()
        {
            // Die Seite soll die Ruhe noch hören, ehe sie anhält.
            await Task.Delay(500);
            if (!Schlaeft || zu || regler is not { } r) return;
            try { r.IsVisible = false; await r.CoreWebView2.TrySuspendAsync(); }
            catch (Exception e) when (e is COMException or InvalidOperationException) { }
        }
#if PRUEFUNG
        public bool Angehalten => regler?.CoreWebView2.IsSuspended == true;
        public bool Stumm => regler?.CoreWebView2.IsMuted == true;
        public Task<Wert> FuehreAus(string js) => Seite.FuehreAus(regler!.CoreWebView2, js);
#endif
        /// <summary>Geht der Browserkern oder das Fenster gerade unter, ist nichts mehr zu tun. Der Blick jede Sekunde merkt es und baut neu.</summary>
        private static void Versuche(Action f) { try { f(); } catch (Exception e) when (e is COMException or InvalidOperationException) { } }
        public void Schliesse()
        {
            zu = true;
            Versuche(() => regler?.Close());
            regler = null;
            if (Handle != 0) DestroyHandle();
        }
    }
}
