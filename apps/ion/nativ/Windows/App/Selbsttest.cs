#if PRUEFUNG
using System.Diagnostics;
using System.Drawing.Imaging;
using NAudio.Wave;

namespace Ion;

/// <summary>
/// Prüffassung der Windows-App: <c>Ion.exe --selbsttest Ordner [--leise] [--schirm]</c>. Sie sieht nach, ob Seite, Brücke, Fenster und Stimme zusammenspielen, schreibt <c>ergebnis1.json</c>
/// oder <c>ergebnis2.json</c> und Bilder der eigenen Seite in den Ordner und beendet sich. Alles, was nach außen ginge oder um Erlaubnis bäte, ist abgeschaltet.
/// Beim ersten Lauf ist alles leer wie nach dem Einrichten, beim zweiten (mit <c>--leise</c>, wie nach einem Neustart des PCs) muss der Rest noch da sein.
/// </summary>
internal static class Selbsttest
{
    private static string ordner = "";
    private static bool zweiter, schirm;
    private static readonly List<Wert> punkte = [];
    private static bool aus;
    /// <summary>Nur auf GitHub: Dort ist der Rechner langsam und wird danach weggeworfen.</summary>
    private static readonly bool github = Environment.GetEnvironmentVariable("GITHUB_ACTIONS") == "true";

    public static bool Bereite(string[] a)
    {
        var i = Array.IndexOf(a, "--selbsttest");
        if (i < 0 || i + 1 >= a.Length) return false;
        ordner = Path.GetFullPath(a[i + 1]);
        schirm = a.Contains("--schirm");
        // Ein eigener Ordner, damit nichts Echtes berührt wird.
        Orte.Eigene = Path.Combine(ordner, "Daten");
        Directory.CreateDirectory(Orte.Eigene);
        zweiter = File.Exists(Path.Combine(ordner, "ergebnis1.json"));
        return true;
    }

    public const string Zusatz = """
        if(self===top){self.__fehler=[];addEventListener('error',e=>__fehler.push(String(e.message||e.type).slice(0,300)));addEventListener('unhandledrejection',e=>__fehler.push('Zusage: '+String(e.reason?.message||e.reason).slice(0,300)));
        self.__klicks=[];addEventListener('click',e=>__klicks.push([e.clientX,e.clientY]),true)}

        """;

    /// <summary>Sperrt alles, was außerhalb dieses Programms etwas bewirkt.</summary>
    public static void Sperre(Huelle h)
    {
        string[] draussen = ["telefon.", "nachricht.", "freigabe.frage", "freigabe.oeffne", "bildschirm.sehen", "adresse.", "programm.", "datei.", "zwischenablage.", "ordnen.", "steuern.erlauben", "steuern.sehen", "steuern.tu", "musik.tu", "anmeldung.", "mitteilung.", "system.lautstaerke", "verstand.senden", "verstand.einrichten", "wetter.", "ort."];
        foreach (var n in h.Kann.Where(n => draussen.Any(d => n.StartsWith(d, StringComparison.Ordinal)))) h.Sperre(n, _ => throw IonFehler.NichtErlaubt("Im Selbsttest gesperrt."));
        h.Sperre("verstand.vorwaermen", _ => Task.FromResult(Wert.Leer));
    }

    /// <param name="streng">Sonst ist ein schlechtes Ergebnis nur ein Hinweis, kein Fehler.</param>
    private static void Punkt(string name, bool gut, object? wert = null, bool streng = true)
    {
        var w = Convert.ToString(wert, System.Globalization.CultureInfo.InvariantCulture) ?? "";
        punkte.Add(Wert.O(("name", name), ("gut", gut || !streng), ("hinweis", !gut && !streng), ("wert", w.Length > 400 ? w[..400] : w)));
        Schreibe();
    }
    /// <summary>Nach jedem Punkt, damit auch nach einem Absturz dasteht, wie weit er kam.</summary>
    private static void Schreibe(bool fertig = false) => File.WriteAllBytes(Path.Combine(ordner, $"ergebnis{(zweiter ? 2 : 1)}.json"), Wert.O(("gut", fertig && punkte.All(p => p["gut"].Ja == true)), ("fertig", fertig), ("punkte", Wert.Liste(punkte))).Daten(true));

    private static void Schluss(Leitung l) { if (aus) return; aus = true; Schreibe(true); l.Ende(); }

    public static async void Laufe(Leitung l, Seite s)
    {
        // Was auch geschieht: Nach drei Minuten ist Schluss, auf langsamen Rechnern nach sechs.
        _ = Task.Delay(TimeSpan.FromSeconds(github ? 360 : 180)).ContinueWith(_ => l.Hauptfaden(() => { if (aus) return; Punkt("Zeitgrenze", false, "nicht fertig geworden"); Schluss(l); }), TaskScheduler.Default);
        try { await Alles(l, s); } catch (Exception e) { Protokoll.Fehler("Selbsttest", e); Punkt("Selbsttest lief durch", false, e.GetType().Name + ": " + e.Message); }
        Schluss(l);
    }
    private static async Task<bool> Warte(double sekunden, Func<bool> bis) { var u = Stopwatch.StartNew(); while (u.Elapsed.TotalSeconds < sekunden) { if (bis()) return true; await Task.Delay(50); } return bis(); }

    private static async Task Alles(Leitung l, Seite s)
    {
        var ereignisse = new List<string>();
        l.Huelle.Hoere((n, _) => ereignisse.Add(n));
        async Task<Wert> js(string t) { try { return await s.FuehreAus(t); } catch (Exception e) when (e is InvalidOperationException or System.Runtime.InteropServices.COMException) { return "Fehler: " + e.Message; } }

        var uhr = Stopwatch.StartNew();
        var lebt = false;
        while (!lebt && uhr.Elapsed.TotalSeconds < 40) { lebt = (await js("return !!document.body?.dataset.z")).Ja == true; await Task.Delay(100); }
        Punkt("Seite lebt", lebt, $"{uhr.Elapsed.TotalSeconds:0.0} s");
        var f = l.Fenster!;
        if (!zweiter)
        {
            await Task.Delay(3000);
            await Bild(s, "einrichtung");
            Punkt("Erster Start zeigt die Einrichtung im großen Fenster", f.Form == Fenster.Gestalt.Gross && f.Gross.Visible && (await js("return document.body.innerText")).Text?.Contains("Ion") == true);
            Punkt("Die Seite spricht vom PC, nicht vom Mac", (await js("return document.body.innerText")).Text is { } t && t.Contains("PC") && !t.Contains("Mac"));
            await js("localStorage.setItem('ion.eingerichtet','1');localStorage.setItem('ion.probe','7')");
            await Seitenfehler(js);
            await Task.Delay(1500);
            return;
        }

        // ---- Brücke
        string[] kann = [.. ((await js("return [...__ionHuelle.kann]")).Elemente ?? []).Select(w => w.Text ?? "")];
        string[] soll = ["ablage.alles", "ablage.lies", "ablage.loesche", "ablage.setze", "ablage.uebernimm", "adresse.oeffnen", "anmeldung.start", "auftakt.lied", "bildschirm.sehen", "bildschirm.vorne", "datei.oeffnen", "datei.sichern", "datei.suchen", "fenster.ecke", "fenster.form", "fenster.lage", "fenster.zieh", "freigabe.frage", "freigabe.oeffne", "freigabe.stand",
            "mitteilung.planen", "musik.stand", "musik.tu", "nachricht.senden", "ohr.modus", "ordnen.tu", "ordnen.vorschau", "ordnen.zurueck", "programm.fenster", "programm.oeffnen", "programm.offen", "programm.schliessen", "programm.vorn", "steuern.ende", "steuern.sehen", "steuern.stand", "steuern.tu", "stimme.sprich", "system.lautstaerke", "system.stand", "takt.warte", "telefon.anrufen",
            "verstand.senden", "verstand.stand", "wetter.lesen", "zwischenablage.lesen", "zwischenablage.schreiben"];
        Punkt("Alle Aufrufe der Absprachen sind da", soll.All(kann.Contains), string.Join(' ', soll.Except(kann)));
        string[] nicht = ["kalender.lesen", "kontakte.suchen", "mail.lesen", "nachricht.lesen", "kurzbefehl.starten", "telefon.auflegen"];
        Punkt("Was Windows nicht hergibt, wird nicht angeboten", !nicht.Any(kann.Contains), string.Join(' ', nicht.Intersect(kann)));
        Punkt("Aufruf und Antwort", (await js("const s=await __ionHuelle.tu('system.stand');return typeof s.netz==='string'&&Array.isArray(s.kopfhoerer)")).Ja == true);
        Punkt("Unbekanntes wird abgelehnt", (await js("try{await __ionHuelle.tu('gibt.es.nicht');return 'nein'}catch(e){return e.message}")).Text?.StartsWith("nicht_da|", StringComparison.Ordinal) == true);
        Punkt("Ablage schreibt, liest, löscht", (await js("const t=__ionHuelle.tu;await t('ablage.setze',{liste:'probe',id:'a',daten:{text:'Grüße „ß“ 😀',zahl:1.5}});const l=await t('ablage.lies',{liste:'probe'});await t('ablage.loesche',{liste:'probe',id:'a'});const m=await t('ablage.lies',{liste:'probe'});return JSON.stringify(l).includes('Grüße „ß“ 😀')&&JSON.stringify(l).includes('1.5')&&!JSON.stringify(m).includes('Grüße')")).Ja == true);
        Punkt("Einstellungen überleben den Neustart", (await js("return localStorage.getItem('ion.probe')")).Text == "7");
        var v = await js("const s=await __ionHuelle.tu('verstand.stand');return s.bereit?'bereit: '+s.name:s.hinweis");
        Punkt("Verstand sagt, was fehlt", v.Text is { Length: > 0 } vt && !vt.StartsWith("Fehler", StringComparison.Ordinal), v.Text);
        Punkt("Musik antwortet", (await js("const m=await __ionHuelle.tu('musik.stand');return typeof m.titel==='string'&&typeof m.laeuft==='boolean'")).Ja == true, streng: false);
        Schluesselbund.Setze("probe", "Grüße 😀");
        var roh = await File.ReadAllBytesAsync(Path.Combine(Orte.Eigene, "probe.geheim"));
        Punkt("Geheimes liegt verschlüsselt und kommt zurück", Schluesselbund.Text("probe") == "Grüße 😀" && !System.Text.Encoding.UTF8.GetString(roh).Contains("Gr"));
        Schluesselbund.Setze("probe", null);
        await Dateien();

        // ---- Fenster
        Punkt("Zweiter Start: nichts im Weg, er kommt auf Zuruf", f is { Form: Fenster.Gestalt.Klein, Versteckt: true } && !f.Klein.Visible && !f.Gross.Visible);
        using var grund = new Form { Text = "Prüfgrund", FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.Manual, Bounds = Screen.PrimaryScreen!.WorkingArea, BackColor = Color.FromArgb(200, 30, 160), ShowInTaskbar = false };
        grund.Show();
        grund.Activate();
        Win32.SetForegroundWindow(grund.Handle);
        await Task.Delay(400);
        var vorn = Win32.GetForegroundWindow();
        f.Rufe();
        var da = await Warte(4, () => f.Klein.Visible);
        await Task.Delay(900);
        var nutzbar = Screen.FromHandle(f.Klein.Handle).WorkingArea;
        var r = f.Klein.Bounds;
        Punkt("Auf Zuruf erscheint er unten rechts über allem", da && f.ZuBesuch && r.Right > nutzbar.Right - 60 && r.Bottom > nutzbar.Bottom - 60 && nutzbar.Contains(r) && (Win32.GetWindowLongPtr(f.Klein.Handle, -20) & 8) != 0, r);
        Punkt("und nimmt niemandem die Tastatur", Win32.GetForegroundWindow() == vorn);
        await js("document.querySelector('#blase span').textContent='Guten Tag, Sir. Wie kann ich helfen?';document.body.dataset.blase=''");
        await Task.Delay(1700);
        await js("await __ionHuelle.tu('fenster.lage',{z:'hoert'})");
        var passt = await js("const q=i=>document.getElementById(i).getBoundingClientRect(),k=q('buehne'),b=q('blase');return[k.width,k.height,k.right-innerWidth,b.left,b.right-innerWidth,b.top,b.bottom,k.top,k.bottom].map(Math.round)");
        double z(int i) => passt[i].Zahl ?? double.NaN;
        Punkt("Kern außen, Sprechblase daneben, beides ganz zu sehen", Math.Abs(z(0) - 132) < 2 && Math.Abs(z(2)) < 2 && z(3) >= 0 && z(4) <= 0 && (z(5) >= z(8) - 2 || z(6) <= z(7) + 2), passt.Json());
        await Bild(s, "ruf");
        await Durchsicht(f, grund.BackColor);
        await Task.Delay(4000);
        Punkt("Solange er zuhört, bleibt er", f.Klein.Visible && f.ZuBesuch);
        await js("delete document.body.dataset.blase;await __ionHuelle.tu('fenster.lage',{z:'ruhe'})");
        Punkt("Nach dem Gespräch verschwindet er wieder", await Warte(14, () => !f.Klein.Visible && f.Versteckt && !f.ZuBesuch));

        f.ZeigeKleinUndBleib();
        Punkt("Kleine Form bleibt auf Wunsch liegen", await Warte(3, () => f.Klein.Visible) && !f.ZuBesuch && f.Bleibt);
        await Task.Delay(1000);
        await Bild(s, "klein");
        var kern = f.Klein.Bounds;
        f.StelleEcke(Platz.ObenLinks);
        Punkt("Andere Ecke gilt sofort", f.Klein.Left < nutzbar.X + nutzbar.Width / 2 && f.Klein.Top < nutzbar.Y + nutzbar.Height / 2 && f.Klein.Bounds != kern, f.Klein.Bounds);
        f.StelleEcke(Platz.UntenRechts);

        // Verdeckt: Die Uhren der Seite müssen weitergehen.
        f.StelleBleibt(false);
        await js("await __ionHuelle.tu('fenster.lage',{z:'ruhe'})");
        await Warte(14, () => f.Versteckt);
        var u = await js("let n=0;const a=performance.now(),i=setInterval(()=>n++,100);await __ionHuelle.tu('takt.warte',{ms:6000});clearInterval(i);return [n,Math.round(performance.now()-a),document.hidden?1:0]");
        Punkt("Uhren laufen ohne sichtbares Fenster", f.Versteckt && u[0].Zahl >= 5 && u[1].Zahl < 6800, u.Json());

        f.Zeige(Fenster.Gestalt.Gross);
        Punkt("Großes Fenster kommt", await Warte(4, () => f.Gross.Visible && !f.Klein.Visible));
        await Task.Delay(1800);
        await Bild(s, "gross");
        await Leihgabe(f, s, grund, js);
        grund.Hide();
        await Bedienen(l, f, js);
        await Foto(l, f);

        // ---- Programme und Stimme
        var p = await Programmdienst.Lies();
        Punkt("Installierte Programme sind lesbar", p.Count > 5 && Namenssuche.Beste("Editor", [.. p.Select(e => e.Namen)]) is var i1 && (i1 >= 0 || Namenssuche.Beste("Notepad", [.. p.Select(e => e.Namen)]) >= 0), p.Count, streng: false);
        using (var ich = Process.GetCurrentProcess()) Punkt("Last in Ruhe", true, $"Ion {ich.WorkingSet64 >> 20} MB");
        await Reden(l, js, ereignisse);
        await Seitenfehler(js);
    }

    private static async Task Seitenfehler(Func<string, Task<Wert>> js)
    {
        var f = (await js("return __fehler")).Elemente;
        Punkt("Keine Fehler in der Seite", f is { Count: 0 }, f is null ? "unlesbar" : string.Join(" · ", f.Select(t => t.Text)));
    }

    /// <summary>Eine eigene Datei in den Papierkorb und zurück.</summary>
    private static async Task Dateien()
    {
        var d = Path.Combine(Orte.Eigene, "Prüfdatei ä.txt");
        await File.WriteAllTextAsync(d, "Probe");
        try
        {
            var ort = await Nebenbei.Tu(() => Dateidienst.InDenPapierkorb(d));
            var weg = !File.Exists(d) && File.Exists(ort);
            Punkt("Papierkorb nimmt an und gibt zurück", weg && Papierkorb.Hole(ort, d) && await File.ReadAllTextAsync(d) == "Probe");
        }
        catch (IonFehler e) { Punkt("Papierkorb nimmt an und gibt zurück", false, e.Satz); }
        File.Delete(d);
    }

    /// <summary>Hinter der kleinen Form liegt eine farbige Fläche. Neben dem Kern muss sie durchscheinen.</summary>
    private static async Task Durchsicht(Fenster f, Color grund)
    {
        await Task.Delay(300);
        var r = f.Klein.Bounds;
        using var b = new Bitmap(r.Width, r.Height, PixelFormat.Format32bppRgb);
        using (var g = Graphics.FromImage(b)) g.CopyFromScreen(r.Location, Point.Empty, r.Size);
        if (schirm) Lege("schirm-ruf", b);
        int durch = 0, alle = 0;
        for (var y = 2; y < b.Height; y += 3) for (var x = 2; x < b.Width; x += 3)
        {
            var c = b.GetPixel(x, y);
            alle++;
            if (Math.Abs(c.R - grund.R) + Math.Abs(c.G - grund.G) + Math.Abs(c.B - grund.B) < 40) durch++;
        }
        var anteil = (double)durch / alle;
        Punkt("Neben dem Hologramm sieht man den Schreibtisch", anteil is > 0.1 and < 0.97, $"{anteil:P0} der Fläche durchsichtig");
    }

    /// <summary>Das große Fenster liegt hinter einem anderen. Auf Zuruf kommt er trotzdem in die Ecke, und das Fenster bleibt, wo es ist.</summary>
    private static async Task Leihgabe(Fenster f, Seite s, Form davor, Func<string, Task<Wert>> js)
    {
        await Fremdes.NachVorn(davor.Handle);
        if (Win32.GetForegroundWindow() != davor.Handle) { Punkt("Ruf bei verdecktem großen Fenster", true, "nicht geprüft, das andere Fenster kam nicht nach vorn"); return; }
        f.Rufe();
        Punkt("Großes Fenster dahinter: Er kommt trotzdem in die Ecke", await Warte(5, () => f.Klein.Visible && f.ZuBesuch) && f.Gross.Visible && Win32.GetForegroundWindow() == davor.Handle);
        await Task.Delay(1700);
        await js("await __ionHuelle.tu('fenster.lage',{z:'hoert'})");
        await Bild(s, "leihgabe");
        await js("await __ionHuelle.tu('fenster.lage',{z:'ruhe'})");
        Punkt("und kehrt ins Fenster zurück, ohne es nach vorn zu holen", await Warte(15, () => !f.Klein.Visible && f.Form == Fenster.Gestalt.Gross) && f.Gross.Visible && Win32.GetForegroundWindow() == davor.Handle);
    }

    /// <summary>Bildschirm bedienen, ungefährlich: nur im eigenen Prüffenster und in der eigenen Seite. Fremde Fenster fasst er nicht an.</summary>
    private static async Task Bedienen(Leitung l, Fenster f, Func<string, Task<Wert>> js)
    {
        var st = await l.Huelle.Tu("steuern.stand", Wert.Leer);
        Punkt("Steuerung sagt, was erlaubt ist und was fehlt", st["bedienung"].Ja == false && st["laeuft"].Ja == false && st["fehlt"].Text?.Length > 20, st["fehlt"].Text);
        using var p = new Form { Text = "Prüffenster", ClientSize = new(380, 170), StartPosition = FormStartPosition.CenterScreen, TopMost = true };
        var zahl = 0;
        var knopf = new Button { Text = "Prüfen", Bounds = new(120, 20, 140, 40) };
        var feld = new TextBox { Bounds = new(30, 90, 320, 30), AccessibleName = "Eingabe" };
        knopf.Click += (_, _) => zahl++;
        p.Controls.AddRange([knopf, feld]);
        p.Show();
        await Fremdes.NachVorn(p.Handle);
        await Task.Delay(500);
        if (Win32.GetForegroundWindow() != p.Handle) { Punkt("Klicken und Tippen nicht geprüft", true, "Das Prüffenster kam nicht nach vorn."); return; }
        var flaeche = new Feld(p.Left, p.Top, p.Width, p.Height);
        var fund = await Task.Run(() => Abtaster.Lies(p.Handle, flaeche));
        Punkt("Fenster lassen sich ablesen", fund.Teile.Any(t => t.Teil is { Rolle: Steuern.Rolle.Knopf, Name: "Prüfen" }) && fund.Teile.Any(t => t.Teil is { Rolle: Steuern.Rolle.Feld, Name: "Eingabe" }), string.Join(", ", fund.Teile.Select(t => t.Teil.Rolle + " " + t.Teil.Name)));
        var bemerkt = false;
        using var w = new Waechter(_ => bemerkt = true);
        // Sobald jemand anders vorn ist, hört die Hand auf.
        var hand = new Hand(() => { if (!Fremdes.Meins(Win32.GetForegroundWindow())) throw new IonFehler("abgebrochen", "Ein anderes Fenster kam nach vorn."); });
        Point mitte(Control c) { var r = c.RectangleToScreen(c.ClientRectangle); return new(r.X + r.Width / 2, r.Y + r.Height / 2); }
        try
        {
            await Task.Delay(800);
            await hand.Klicke(mitte(knopf), Steuern.Klick.Einfach);
            await Task.Delay(300);
            Punkt("Klick trifft den Knopf", zahl == 1, zahl);
            Punkt("Unter dem Zeiger erkennt er den Knopf", await Task.Run(() => Abtaster.Unter(mitte(knopf))) is { Name: "Prüfen" });
            await hand.Klicke(mitte(feld), Steuern.Klick.Einfach);
            await hand.Tippe("Grüße, 3 € und ß");
            await Task.Delay(300);
            Punkt("Getipptes kommt unverändert an", feld.Text == "Grüße, 3 € und ß", feld.Text);
            Punkt("Er merkt, dass ein Textfeld aktiv ist", await Task.Run(Abtaster.NimmtText) == true && await Task.Run(Abtaster.Feldtext) == feld.Text);
            await hand.Druecke(new(0, 'a', Ion.Zusatz.Strg));
            await hand.Tippe("neu");
            await Task.Delay(300);
            Punkt("Strg A wählt alles", feld.Text == "neu", feld.Text);
            Punkt("Eigene Bewegungen gelten nicht als Eingriff", w.Ruhig && !bemerkt, streng: false);
            // Eine Bewegung ohne Ions Zeichen gilt als die des Nutzers.
            Cursor.Position = new(Cursor.Position.X + 60, Cursor.Position.Y + 40);
            Punkt("Ein Eingriff hält sofort an", await Warte(2, () => bemerkt) && !w.Ruhig, streng: false);

            p.Hide();
            f.Zeige(Fenster.Gestalt.Gross);
            await Task.Delay(700);
            await js("__klicks.length=0");
            var ziel = f.Gross.PointToScreen(new(f.Gross.ClientSize.Width / 2, f.Gross.ClientSize.Height / 2));
            await hand.Klicke(ziel, Steuern.Klick.Rechts);
            await hand.Druecke(new(Tastendruck.Esc));
            await hand.Klicke(new(ziel.X, f.Gross.PointToScreen(Point.Empty).Y + f.Gross.ClientSize.Height - 6), Steuern.Klick.Einfach);
            await Task.Delay(400);
            Punkt("Klicks kommen in der Seite an", (await js("return __klicks.length")).Zahl >= 1);
        }
        catch (IonFehler e) { Punkt("Klicken und Tippen", false, e.Satz, streng: false); }
    }

    /// <summary>Foto des Bildschirms: Ion selbst darf nicht darauf sein. Der Rahmen kommt und geht.</summary>
    private static async Task Foto(Leitung l, Fenster f)
    {
        using var rot = new Form { Text = "Prüfgrund", FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.CenterScreen, Size = new(300, 200), BackColor = Color.FromArgb(200, 30, 160), TopMost = true, ShowInTaskbar = false };
        rot.Show();
        await Task.Delay(300);
        var s = Screen.FromHandle(rot.Handle);
        var rahmen = new Leuchtrahmen(s, "ION bedient den Bildschirm. Esc hält an.");
        await Task.Delay(500);
        if (schirm) { using var g = new Bitmap(s.Bounds.Width, s.Bounds.Height); using (var z = Graphics.FromImage(g)) z.CopyFromScreen(s.Bounds.Location, Point.Empty, s.Bounds.Size); Lege("schirm-bedient", g); }
        using var b = await new Bildschirm(new("windows"), new(new("windows")), () => f).Foto(s);
        var m = b.Width / (double)s.Bounds.Width;
        var c = b.GetPixel((int)((rot.Left + 150 - s.Bounds.X) * m), (int)((rot.Top + 100 - s.Bounds.Y) * m));
        Punkt("Foto des Bildschirms gelingt, Ion ist nicht darauf", Math.Max(b.Width, b.Height) <= 1568 && !(c.R > 170 && c.G < 60 && c.B > 130) && Bildschirm.Jpeg(b).Length > 1000, $"{b.Width} × {b.Height}");
        rahmen.Angehalten();
        await Task.Delay(1800);
    }

    private static async Task Reden(Leitung l, Func<string, Task<Wert>> js, List<string> ereignisse)
    {
        if (Tongeraete.Lautstaerke is null) Punkt("Abspielen nicht geprüft", true, "Dieser Rechner hat keinen Lautsprecher.");
        else
        {
            ereignisse.Clear();
            var u = Stopwatch.StartNew();
            await l.Huelle.Tu("stimme.sprich", Wert.O(("id", "p1"), ("text", "Guten Morgen. Das ist eine Probe.")));
            Punkt("Stimme beginnt", await Warte(25, () => ereignisse.Contains("stimme.beginnt")), $"{u.Elapsed.TotalSeconds:0.00} s", streng: !github);
            Punkt("Stimme endet von selbst", await Warte(15, () => ereignisse.Contains("stimme.ende")), streng: !github);
        }
        var art = (await l.Huelle.Tu("stimme.liste", Wert.Leer))["art"].Text;
        Punkt("Eigene Stimme, nicht die von Windows", art == "ion", art);
        if (await l.Stimme.Probe("Guten Morgen. Heute wird es in Köln sonnig, bei höchstens achtzehn Grad. Um zehn Uhr haben Sie einen Termin.") is not { } p) return;
        var dauer = p.Ton.Length / (double)Band.Rate;
        Punkt("Rechnet schneller, als gesprochen wird", p.Sekunden < dauer, $"{dauer:0.0} s Ton in {p.Sekunden:0.0} s", streng: !github);
        // Dieselbe Probe dient als Auftaktlied: ohne geht es auch, übernommen kommt es bei der Seite an, entfernt ist es wieder weg.
        var datei = Path.Combine(ordner, "stimme.wav");
        using (var w = new WaveFileWriter(datei, new WaveFormat(Band.Rate, 16, 1))) w.WriteSamples([.. p.Ton], 0, p.Ton.Length);
        const string hole = "const r=await fetch('klang/auftakt.mp3');if(!r.ok)return 'keins';const b=await new OfflineAudioContext(2,1,44100).decodeAudioData(await r.arrayBuffer());return b.duration>1?'da':'leer'";
        var ohne = (await js(hole)).Text;
        await Task.Run(() => Auftaktlied.Uebernimm(datei));
        var mit = (await js(hole)).Text;
        await l.Huelle.Tu("auftakt.lied", Wert.O(("tun", "weg")));
        Punkt("Gewähltes Auftaktlied kommt an und lässt sich entfernen", ohne == "keins" && mit == "da" && (await js(hole)).Text == "keins", $"{ohne}, {mit}");
    }

    /// <summary>Bild der eigenen Seite, auf Nachtblau gelegt, weil sie durchsichtig ist.</summary>
    private static async Task Bild(Seite s, string name)
    {
        using var b = await s.Bild();
        Punkt("Bild " + name, b is not null, b is null ? "" : $"{b.Width} × {b.Height}");
        if (b is null) return;
        using var g = new Bitmap(b.Width, b.Height);
        using (var z = Graphics.FromImage(g)) { z.Clear(Color.FromArgb(8, 15, 31)); z.DrawImage(b, 0, 0, b.Width, b.Height); }
        Lege("seite-" + name, g);
    }
    /// <summary>Dazu eine kleine Fassung fürs Protokoll, damit man sie auch ohne Herunterladen ansehen kann.</summary>
    private static void Lege(string name, Bitmap b)
    {
        b.Save(Path.Combine(ordner, name + ".png"), ImageFormat.Png);
        var m = Math.Min(1, 900.0 / Math.Max(b.Width, b.Height));
        using var k = new Bitmap(b, Math.Max(1, (int)(b.Width * m)), Math.Max(1, (int)(b.Height * m)));
        File.WriteAllText(Path.Combine(ordner, name + ".klein"), Bildschirm.Jpeg(k).Split(',')[^1]);
    }
}
#endif
