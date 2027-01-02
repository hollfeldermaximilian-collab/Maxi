#if PRUEFUNG
using System.Diagnostics;
using System.Drawing.Imaging;
using NAudio.Wave;

namespace Leo;

/// <summary>
/// Prüffassung der Windows-App: <c>Leo.exe --selbsttest Ordner [--leise] [--schirm]</c>. Sie sieht nach, ob Seite, Brücke, Fenster und Stimme zusammenspielen, schreibt <c>ergebnis1.json</c>
/// oder <c>ergebnis2.json</c> und Bilder der eigenen Seite in den Ordner und beendet sich. Alles, was nach außen ginge oder um Erlaubnis bäte, ist abgeschaltet.
/// Beim ersten Lauf ist alles leer wie nach dem Einrichten, beim zweiten (mit <c>--leise</c>, wie nach einem Neustart des PCs) muss der Rest noch da sein.
/// </summary>
internal static class Selbsttest
{
    private static string ordner = "";
    private static bool zweiter, schirm;
    private static readonly List<Wert> punkte = [];
    private static bool aus;
    private static readonly Stopwatch laeuft = Stopwatch.StartNew();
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
        // Eine Rückfrage, die niemand beantwortet, hielte den ganzen Lauf an.
        Dialoge.ImTest = t => Punkt("Rückfrage, die hier niemand beantwortet", false, t);
        return true;
    }

    public const string Zusatz = """
        if(self===top){self.__fehler=[];addEventListener('error',e=>__fehler.push(String(e.message||e.type).slice(0,300)));addEventListener('unhandledrejection',e=>__fehler.push('Zusage: '+String(e.reason?.message||e.reason).slice(0,300)));
        self.__klicks=[];addEventListener('click',e=>__klicks.push([e.clientX,e.clientY]),true)}

        """;

    /// <summary>Sperrt alles, was außerhalb dieses Programms etwas bewirkt.</summary>
    public static void Sperre(Huelle h)
    {
        string[] draussen = ["bildschirm.foto", "werk.beginne", "werk.tu", "werk.zurueck", "system.aussehen", "anordnung.legen", "arbeit.", "besitzer.pruefen", "telefon.", "nachricht.", "freigabe.frage", "freigabe.oeffne", "bildschirm.sehen", "blickschutz.setze", "adresse.", "programm.", "datei.", "zwischenablage.", "ordnen.", "projekt.", "wolke.waehlen", "wolke.kennwort", "spiele.start", "spiele.dazu", "spiele.weg", "spiele.zeigen", "spielstand.sichern", "spielstand.zurueck", "spielstand.zeigen", "leistung.modus", "leistung.schliessen", "leistung.raeume", "leistung.zurueck", "leistung.autostart.setze", "leistung.einstellung", "steuern.erlauben", "steuern.sehen", "steuern.tu", "steuern.vorab", "zeigen.sehen", "zeigen.male", "musik.tu", "anmeldung.", "mitteilung.", "system.helligkeit", "system.lautstaerke", "ton.waehle", "ton.regle", "verstand.senden", "verstand.einrichten", "konto.", "wetter.", "boerse.", "ort."];
        // Auf dem Wegwerfrechner sieht er wirklich hin und fasst eine eigene Prüfdatei an: Blick() und Markiert().
        bool Echt(string n) => github && (n is "bildschirm.sehen" or "blickschutz.setze" or "datei.auswahl" or "datei.packen" or "datei.zurueck");
        foreach (var n in h.Kann.Where(n => !Echt(n) && draussen.Any(d => n.StartsWith(d, StringComparison.Ordinal)))) h.Sperre(n, _ => throw LeoFehler.NichtErlaubt("Im Selbsttest gesperrt."));
        h.Sperre("verstand.vorwaermen", _ => Task.FromResult(Wert.Leer));
    }

    /// <param name="streng">Sonst ist ein schlechtes Ergebnis nur ein Hinweis, kein Fehler.</param>
    private static void Punkt(string name, bool gut, object? wert = null, bool streng = true)
    {
        var w = Convert.ToString(wert, System.Globalization.CultureInfo.InvariantCulture) ?? "";
        // Die Uhr dahinter zeigt, welcher Schritt wie lange brauchte.
        punkte.Add(Wert.O(("name", $"{name} [{laeuft.Elapsed.TotalSeconds:0} s]"), ("gut", gut || !streng), ("hinweis", !gut && !streng), ("wert", w.Length > 400 ? w[..400] : w)));
        Schreibe();
    }
    /// <summary>Nach jedem Punkt, damit auch nach einem Absturz dasteht, wie weit er kam.</summary>
    private static void Schreibe(bool fertig = false) => File.WriteAllBytes(Path.Combine(ordner, $"ergebnis{(zweiter ? 2 : 1)}.json"), Wert.O(("gut", fertig && punkte.All(p => p["gut"].Ja == true)), ("fertig", fertig), ("punkte", Wert.Liste(punkte))).Daten(true));

    private static void Schluss(Leitung l) { if (aus) return; aus = true; Schreibe(true); l.Ende(); }

    public static async void Laufe(Leitung l, Seite s)
    {
        // Was auch geschieht: Nach vier Minuten ist Schluss, auf GitHub nach gut dreizehn.
        _ = Task.Delay(TimeSpan.FromSeconds(github ? 540 : 240)).ContinueWith(_ => l.Hauptfaden(() => { if (aus) return; Punkt("Zeitgrenze", false, "nicht fertig geworden"); Schluss(l); }), TaskScheduler.Default);
        try { await Alles(l, s); } catch (Exception e) { Protokoll.Fehler("Selbsttest", e); Punkt("Selbsttest lief durch", false, e.GetType().Name + ": " + e.Message); }
        Schluss(l);
    }
    /// <summary>Spiele und Leistung: lesen mit den echten Diensten, ändern nur gesperrt. Ins Ergebnis kommen Zahlen, keine Namen.</summary>
    private static async Task Leistung(Func<string, Task<Wert>> js)
    {
        var u = await js("return await __ionHuelle.tu('lage.stand')");
        Punkt("Vollbild, Mikrofon, Kamera und Strom lassen sich lesen", u["vollbild"].Ja is not null && u["mikrofon"].Ja is not null && u["kamera"].Ja is not null && u["akku"].Ja is not null, u.Json());
        var o = await js("const t=__ionHuelle.tu,a=await t('anordnung.lesen'),g=await t('ton.geraete'),p=await t('ton.programme').catch(e=>e.message.startsWith('nicht_da|')?{programme:[]}:null);return {fenster:a.fenster.length,schirme:a.schirme,gut:a.fenster.every(f=>f.name&&f.programm&&f.b>0&&!('titel' in f)),geraete:g.geraete.length,an:g.geraete.filter(q=>q.an).length,ton:!!p}");
        Punkt("Fensterplätze und Tongeräte lassen sich lesen", o["gut"].Ja == true && o["schirme"].Zahl >= 1 && o["ton"].Ja == true && o["an"].Zahl == Math.Min(1, o["geraete"].Zahl ?? 0), o.Json());
        var g = await js("const r=await __ionHuelle.tu('spiele.liste');return {n:r.spiele.length,gut:r.spiele.every(s=>s.id&&s.name&&s.quelle),fehler:r.fehler}");
        Punkt("Die Spieleliste lässt sich lesen", g["gut"].Ja == true && g["fehler"].Elemente.Count == 0, g.Json());
        var s = await js("return await __ionHuelle.tu('leistung.stand')");
        Punkt("Laufwerke, Speicher und Energieplan stehen da", s["an"].Ja == false && s["laufwerke"].Elemente.Any(d => d["ganz"].Zahl > d["frei"].Zahl) && s["ram"]["frei"].Zahl > 1e7 && s["prozesse"].Zahl > 10 && s["plan"]["name"].Wort is not null, $"{s["laufwerke"].Elemente.Count} Laufwerke, Plan {s["plan"].Json()}");
        var a = await js("const l=await __ionHuelle.tu('leistung.autostart');return {n:l.length,gut:l.every(e=>e.id&&e.name&&typeof e.an==='boolean')}");
        Punkt("Der Autostart lässt sich lesen", a["gut"].Ja == true, a.Json());
        var p = await js("const l=await __ionHuelle.tu('leistung.programme'),r=await __ionHuelle.tu('leistung.reste');return {offen:l.programme.length,dahinter:l.dahinter.length,explorer:l.programme.every(p=>p.id!=='explorer'||p.sperre),reste:r.reste.length,groesse:r.reste.every(x=>x.groesse>=0&&x.zahl>0)}");
        Punkt("Programme und Zwischenspeicher lassen sich zählen, Windows selbst ist geschützt", p["explorer"].Ja == true && p["groesse"].Ja == true, p.Json());
        Punkt("Ändern ist im Selbsttest gesperrt", (await js("const n=[];for(const f of ['spiele.start','leistung.modus','leistung.raeume','leistung.schliessen','leistung.autostart.setze'])try{await __ionHuelle.tu(f,{});n.push(f)}catch(e){if(!e.message.startsWith('nicht_erlaubt|'))n.push(f)}return n.join(' ')")).Text == "");
        Punkt("Ein Programm gibt sein Zeichen her", Win32.Zeichen(Path.Combine(Environment.SystemDirectory, "notepad.exe")) is { Length: > 200 } z && z[1] == 'P');
        // Der Energieplan wechselt wirklich und kommt zurück. Nur auf dem Wegwerfrechner.
        if (!github) return;
        var strom = new Win32.Energie();
        var vorher = strom.Aktiv;
        var w = new Energiewechsel(strom, new(null));
        var grund = w.Beginne();
        var hoch = strom.Aktiv == Energiewechsel.Hoechst;
        Punkt("Höchstleistung geht an und wieder aus", (hoch || grund is not null) && w.Ende() is null && strom.Aktiv == vorher, grund);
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
            Punkt("Erster Start zeigt die Einrichtung im großen Fenster", f.Form == Fenster.Gestalt.Gross && f.Gross.Visible && (await js("return document.body.innerText")).Text?.Contains("L.E.O.") == true);
            Punkt("Die Seite spricht vom PC, nicht vom Mac", (await js("return document.body.innerText")).Text is { } t && t.Contains("PC") && !t.Contains("Mac"));
            await js("localStorage.setItem('ion.eingerichtet','1');localStorage.setItem('ion.profilfrage','1');localStorage.setItem('ion.probe','7')");
            await Seitenfehler(js);
            await Task.Delay(1500);
            return;
        }

        // ---- Brücke
        string[] kann = [.. ((await js("return [...__ionHuelle.kann]")).Elemente ?? []).Select(w => w.Text ?? "")];
        string[] soll = ["wolke.stand", "wolke.waehlen", "wolke.jetzt", "wolke.kennwort", "wolke.aus", "werk.antwort", "werk.beginne", "werk.dazu", "werk.halt", "werk.pause", "werk.stand", "werk.tu", "werk.zurueck", "system.aussehen", "bildschirm.foto", "recht.stand", "datei.auswahl", "datei.doppelte", "datei.drucken", "datei.grosse", "datei.holen", "datei.kopieren", "datei.packen", "datei.zeigen", "datei.zurueck", "ablage.alles", "ablage.lies", "ablage.loesche", "ablage.setze", "ablage.uebernimm", "adresse.oeffnen", "anmeldung.start", "anordnung.legen", "anordnung.lesen", "arbeit.lesen", "auftakt.lied", "besitzer.pruefen", "besitzer.stand", "bildschirm.sehen", "bildschirm.vorne", "blickschutz.setze", "blickschutz.stand", "boerse.lesen", "datei.binaer", "datei.oeffnen", "datei.sichern", "datei.suchen", "fenster.arbeit", "fenster.ecke", "fenster.form", "fenster.lage", "fenster.zieh", "freigabe.frage", "freigabe.oeffne", "freigabe.stand", "hintergrund",
            "hintergrund.sag", "hintergrund.setze", "hintergrund.stand", "kalender.lesen", "kalender.stand", "kalender.trennen", "kalender.verbinden", "lage.stand", "leistung.autostart", "leistung.autostart.setze", "leistung.einstellung", "leistung.modus", "leistung.programme", "leistung.raeume", "leistung.reste", "leistung.schliessen", "leistung.stand", "leistung.zurueck", "mail.anhang", "mail.archivieren", "mail.entwurf", "mail.gesendet", "mail.lesen", "mail.senden", "mail.stand", "mail.trennen", "mail.verbinden", "mitteilung.planen", "musik.stand", "musik.tu", "nachricht.senden", "ohr.abschrift", "ohr.modus", "ordnen.tu", "ordnen.vorschau", "ordnen.zurueck", "ordner.anlegen", "ordner.weg", "ordner.wache", "ort.lesen", "projekt.halt", "projekt.lies", "projekt.pruefe", "projekt.schreibe", "projekt.stand", "projekt.suche", "projekt.vorschlag", "projekt.waehlen", "projekt.zu", "projekt.zurueck", "programm.fenster", "programm.oeffnen", "programm.offen", "programm.schliessen", "programm.vorn", "rechner.stand", "start.fertig", "start.setze", "start.spielt", "start.stand", "steuern.ende", "steuern.sehen", "steuern.stand", "steuern.tu", "steuern.vorab",
            "spiele.bild", "spiele.dazu", "spiele.liste", "spiele.start", "spiele.weg", "spiele.zeigen", "spielstand.finde", "spielstand.liste", "spielstand.sichern", "spielstand.zeigen", "spielstand.zurueck",
            "stimme.sprich", "system.helligkeit", "system.lautstaerke", "system.stand", "takt.warte", "telefon.anrufen", "ton.geraete", "ton.regle", "ton.programme", "ton.waehle", "verstand.kosten", "verstand.senden", "verstand.stand", "wetter.lesen", "zeigen.male", "zeigen.sehen", "zeigen.weg", "zwischenablage.lesen", "zwischenablage.schreiben", "konto.halt", "konto.ruf", "konto.stand", "profil.oeffnen"];
        Punkt("Alle Aufrufe der Absprachen sind da", soll.All(kann.Contains), string.Join(' ', soll.Except(kann)));
        // Prüfsatz und Person sind erfunden (profil/kiste.py).
        var kiste = Wert.Lies("""{"leo":"profil","v":1,"runden":600000,"salz":"WCoIuIo2ggFHCGYcGrOHWA==","wege":[{"n":"AAAAAAAAAAAAAAAA","c":"krF6ig+z1RCHi5tQvx+r4nOKaAkFVEwrZerWyWthk3qsO8Nzy2Cz0u3nDPXlSW8d"},{"n":"DpvyAavG3SmtCQ1K","c":"krF6ig+z1RCHi5tQvx+r4nOKaAkFVEwrZerWyWthk3qsO8Nzy2Cz0u3nDPXlSW8d"}],"inhalt":{"n":"O2WJPzX4PQtJnz3+","c":"nGLHbsEFoneighOWfFlQ2GlsF6LhY/nIb3NdNIvC+SuzSORELm3dEkzJYhxpUzZTr9eGymTHtXjB5HTRFKgl9qWmGUSvSDZCaw/MbsOIZhk="}}""");
        Punkt("Das Profil öffnet nur das richtige Kennwort", Profilkiste.Oeffne(kiste, "ABCDE fghjk-mnpqr-stuvw")?["felder"]["name"].Text == "Erika Beispiel" && Profilkiste.Oeffne(kiste, "abcde-fghjk-mnpqr-stuvx") is null);
        // Derselbe Prüfsatz wie auf dem Mac (WolkeProben.cs): Beide Geräte müssen die Dateien des anderen lesen können.
        var wolke = new Wolkenschloss(" K7MN p2qr-S9TU-v4wx ").Auf("""{"c":"73gAji8RFHO7OIQgIGwQwKuRbcZsgP4=","n":"AQIDBAUGBwgJCgsM","v":1}"""u8.ToArray(), "gedaechtnis-aaaaaa.leo");
        Punkt("Gemeinsames Gedächtnis: dasselbe Schloss wie auf dem Mac", wolke is not null && System.Text.Encoding.UTF8.GetString(wolke) == "Grüße");
        string[] nicht = ["kalender.eintragen", "kontakte.suchen", "nachricht.lesen", "kurzbefehl.starten", "telefon.auflegen"];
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
        await Kalender(s, js);
        await Post(js);
        await Dateien();
        await Geraet(js);
        await Leistung(js);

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
        Punkt("und zeigt sich auch, nachdem sie weg war", s.Sichtbar);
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
        await Auftakt(s, js);
        await Task.Delay(1800);
        await Bild(s, "gross");
        await Leihgabe(f, s, grund, js);
        grund.Hide();
        await Bedienen(l, f, js);
        await Foto(l, f);
        if (github) { await Blick(l); await Markiert(l); await Hologramm(s, js); }

        // ---- Programme und Stimme
        var p = await Programmdienst.Lies();
        Punkt("Installierte Programme sind lesbar", p.Count > 5 && Namenssuche.Beste("Editor", [.. p.Select(e => e.Namen)]) is var i1 && (i1 >= 0 || Namenssuche.Beste("Notepad", [.. p.Select(e => e.Namen)]) >= 0), p.Count, streng: false);
        using (var ich = Process.GetCurrentProcess()) Punkt("Last in Ruhe", true, $"Leo {ich.WorkingSet64 >> 20} MB");
        await Reden(l, js, ereignisse);
        await Hochfahren(l, f, js);
        await Schreibtisch(l, f, js);
        await Seitenfehler(js);
    }

    /// <summary>Eine Mausbewegung ohne Leos Zeichen, wie von der Hand des Nutzers.</summary>
    private static unsafe void Handbewegung(int dx, int dy)
    {
        var e = new Win32.Eingabe { X = dx, Y = dy, MausWie = 1 };
        Win32.SendInput(1, &e, sizeof(Win32.Eingabe));
    }

    /// <summary>Geht das große Fenster auf, fährt er hoch. Für die übrigen Prüfungen bleibt der Auftakt danach aus, ohne Begrüßung.</summary>
    private static async Task Auftakt(Seite s, Func<string, Task<Wert>> js)
    {
        const string warten = "const w=ms=>new Promise(r=>setTimeout(r,ms));";
        var da = (await js(warten + "for(let i=0;i<60&&!document.getElementById('auftakt');i++)await w(50);return !!document.getElementById('auftakt')")).Ja == true;
        await Task.Delay(5000);
        await Bild(s, "auftakt");
        var weg = (await js(warten + "const b=document.body.dataset;b.z='hoert';await w(300);b.z='ruhe';document.getElementById('e-auftakt').click();for(let i=0;i<40&&document.getElementById('auftakt');i++)await w(50);return !document.getElementById('auftakt')")).Ja == true;
        Punkt("Beim Öffnen fährt er hoch und räumt danach auf", da && weg, $"{da}, {weg}");
    }

    /// <summary>Der ganze Weg ohne Claude: Bild aus dem Netz, freistellen, Tiefe, Schwarm. Wie schnell und wie schön, ist hier ein Hinweis; ohne Grafikkern dauert es.</summary>
    private static async Task Hologramm(Seite s, Func<string, Task<Wert>> js)
    {
        var t = (await js("return await new Promise(f=>{setTimeout(f,150000,'schlecht: nicht fertig geworden');dispatchEvent(new CustomEvent('ion:holoprobe',{detail:{name:'Eiffelturm',fertig:f}}))})")).Text ?? "keine Antwort";
        Punkt("Hologramm aus einem Bild aus dem Netz", t.StartsWith("gut", StringComparison.Ordinal), t, streng: false);
        await Task.Delay(3000);
        await Bild(s, "hologramm");
    }

    private static async Task Seitenfehler(Func<string, Task<Wert>> js)
    {
        var f = (await js("return __fehler")).Elemente;
        Punkt("Keine Fehler in der Seite", f is { Count: 0 }, f is null ? "unlesbar" : string.Join(" · ", f.Select(t => t.Text)));
    }

    /// <summary>Der PC geht an: Steht das Schwarz sofort über allem, läuft die Seite darin, und geht es wieder, auch wenn sie sich nie meldet?</summary>
    private static async Task Hochfahren(Leitung l, Fenster f, Func<string, Task<Wert>> js)
    {
        var b = l.Start;
        b.Beginne();
        var alle = b.Tafeln.ToList();
        var flaechen = Screen.AllScreens.Select(s => s.Bounds).ToList();
        Punkt("Geht der PC an, ist sofort jeder Bildschirm schwarz", alle.Count == flaechen.Count && alle.All(t => t.Visible && t.TopMost && flaechen.Contains(t.Bounds)), string.Join(" · ", alle.Select(t => t.Bounds)));
        await Task.Delay(400);
        using (var foto = Schirmfoto()) { var dunkel = Anteil(foto, (x, y) => Nah(foto.GetPixel(x, y), Grossfenster.Dunkel)); Punkt("und man sieht nichts anderes mehr", dunkel > .97, $"{dunkel:P0}", streng: false); }
        f.Nimm(b);
        b.Lebenszeichen();
        await Task.Delay(600);
        var breite = flaechen.OrderBy(r => r.X).ThenBy(r => r.Y).First().Width;
        var stand = await js("const t=__ionHuelle.tu,s=await t('start.stand');await t('start.spielt');return [s.laeuft,s.an,document.hidden,Math.round(innerWidth*devicePixelRatio)]");
        Punkt("Darin läuft die Seite, so groß wie der linke Bildschirm", stand[0].Ja == true && stand[1].Ja == true && stand[2].Ja == false && Math.Abs((stand[3].Zahl ?? 0) - breite) < 3 && !f.Gross.Visible, stand.Json());
        if (schirm) { using var foto = Schirmfoto(); Lege("schirm-start", foto); }
        var u = Stopwatch.StartNew();
        await js("await __ionHuelle.tu('start.fertig')");
        var weg = await Warte(6, () => alle.All(t => t.IsDisposed));
        Punkt("Danach gleitet es weg, und er steht im großen Fenster", weg && !b.Laeuft && f.Form == Fenster.Gestalt.Gross && f.Gross.Visible, $"{u.Elapsed.TotalSeconds:0.0} s");
        // Esc geht, auch wenn die Seite noch gar nicht da ist. Und meldet sie sich nie, darf das Schwarz den PC trotzdem nicht versperren.
        b.Beginne();
        alle = [.. b.Tafeln];
        Win32.PostMessage(alle[0].Handle, Win32.WM_HOTKEY, 1, 0);
        Punkt("Esc nimmt es sofort weg", await Warte(3, () => alle.All(t => t.IsDisposed)) && !b.Laeuft);
        b.Beginne();
        alle = [.. b.Tafeln];
        u.Restart();
        Punkt("Meldet sich die Seite nicht, geht es von selbst", await Warte(Startuhr.Laden + 4, () => alle.All(t => t.IsDisposed)) && !b.Laeuft && u.Elapsed.TotalSeconds > Startuhr.Laden - 1, $"{u.Elapsed.TotalSeconds:0.0} s");
    }

    /// <summary>Der Hintergrund: Hängt er wirklich hinter den Symbolen, sieht man ihn, ruht er unter einem Vollbild, und ist danach alles wie vorher?</summary>
    private static async Task Schreibtisch(Leitung l, Fenster f, Func<string, Task<Wert>> js)
    {
        if (Win32.FindWindowEx(0, 0, "Progman", null) == 0) { Punkt("Hintergrund", !github, "nicht geprüft, hier läuft kein Schreibtisch"); return; }
        var h = l.Hintergrund;
        f.StelleBleibt(false);
        f.Zeige(Fenster.Gestalt.Klein);
        await js("await __ionHuelle.tu('fenster.lage',{z:'ruhe'})");
        // Nur auf dem Wegwerfrechner: fremde Fenster aus dem Weg, damit der Schreibtisch zu sehen ist.
        if (github) foreach (var w in Fremdes.Offene()) Win32.ShowWindowAsync(w.F, Win32.SW_MINIMIZE);
        await Warte(14, () => !f.Klein.Visible && !f.Gross.Visible);
        await Task.Delay(1500);
        using var vorher = Schirmfoto();
        var u = Stopwatch.StartNew();
        var st = await js("return await __ionHuelle.tu('hintergrund.setze',{an:true})");
        var schirme = Wand.Ordne(Win32.Bildschirme());
        var n = await h.Drin(t => Task.FromResult(t.Count));
        Punkt("Hintergrund hängt auf jedem Bildschirm", n > 0 && n == schirme.Count && st["an"].Ja == true && st["zeigt"].Zahl == n && st["schirme"].Elemente.Count == n, $"{st.Json()}, nach {u.Elapsed.TotalSeconds:0.0} s");
        if (n == 0) return;
        await Task.Delay(6000);
        var bau = await h.Drin(t => Task.FromResult(t.Select(x =>
        {
            var eltern = Win32.GetAncestor(x.Handle, 1);
            var stamm = Win32.GetAncestor(x.Handle, Win32.GA_ROOT);
            Win32.GetWindowRect(x.Handle, out var k);
            return (Gut: Win32.Klasse(stamm) is "Progman" or "WorkerW" && !Fremdes.Meins(stamm) && Win32.Als(k) == x.Platz.Schirm.Ganz && Win32.IsWindowVisible(x.Handle) && x.Stumm, Wert: $"{Win32.Klasse(eltern)} in {Win32.Klasse(stamm)}, {Win32.Als(k)}");
        }).ToList()));
        Punkt("Er liegt im Schreibtisch, genau so groß wie der Bildschirm, sichtbar und stumm", bau.All(b => b.Gut), string.Join(" · ", bau.Select(b => b.Wert)));
        if (schirm) { using var b = Schirmfoto(); Lege("schirm-hintergrund", b); }
        async Task<List<Wert>> dort(string t) => await h.Drin(async l => { List<Wert> w = []; foreach (var x in l) w.Add(await x.FuehreAus(t)); return w; });
        var d = await dort("const r=await __ionHuelle.tu('hintergrund.bereit');let e='';try{await __ionHuelle.tu('ablage.lies',{liste:'probe'})}catch(x){e=x.message}return [__ionHuelle.kann.join(' '),e.slice(0,8),localStorage.getItem('ion.probe'),location.search,r.nr,innerWidth*devicePixelRatio]");
        Punkt("Dort gibt es keinen Dienst, aber dieselben Einstellungen", d.Select((w, i) => (w[0].Text ?? "").Split(' ').Order(StringComparer.Ordinal).SequenceEqual(["hintergrund.bereit", "hintergrund.musik", "hintergrund.will"]) && w[1].Text == "nicht_da" && w[2].Text == "7" && w[3].Text == schirme[i].Frage && w[4].Zahl == i && Math.Abs((w[5].Zahl ?? 0) - schirme[i].Schirm.Ganz.B) < 3).All(g => g), string.Join(" · ", d.Select(w => w.Json())));

        // Die Anzeigen: echte Werte, je Seite mindestens vier, L.E.O. genau einmal.
        var r = await js("return await __ionHuelle.tu('rechner.stand')");
        Punkt("Der PC nennt echte Werte", r["cpu"].Zahl is >= 0 and <= 100 && r["kerne"].Elemente.Count == Environment.ProcessorCount && r["ram"]["ganz"].Zahl > r["ram"]["voll"].Zahl && r["ram"]["voll"].Zahl > 1e8 && r["laeuft"].Zahl > 0 && r["programme"].Elemente.Count > 0 && r["laufwerke"].Elemente.Count > 0, r.Json());
        Punkt("Ohne Akku und Grafikchip steht auch nichts davon da", (r["akku"].IstNichts || r["akku"]["prozent"].Zahl is >= 0 and <= 100) && (r["gpu"].IstNichts || r["gpu"]["prozent"].Zahl is >= 0 and <= 100), $"Akku {r["akku"].Json()}, Grafik {r["gpu"].Json()}");
        await Task.Delay(4000);
        var felder = await dort("const n=s=>[...document.querySelectorAll(s)].map(e=>e.dataset.f);return {l:n('.ws-l>.w'),r:n('.ws-r>.w'),m:n('.ws-m>.w'),leo:__wand.W.motiv==='kern',cpu:document.querySelector('[data-f=cpu]')?.innerText??'',fehler:self.__wandfehler?.message??''}");
        Punkt("Auf jedem Bildschirm links und rechts mindestens vier Anzeigen", felder.All(w => w["l"].Elemente.Count >= 4 && w["r"].Elemente.Count >= 4 && w["fehler"].Text == ""), string.Join(" · ", felder.Select(w => w.Json())));
        Punkt("L.E.O. steht genau einmal da, auf dem linken Bildschirm", felder.Count(w => w["leo"].Ja == true) == 1 && felder[0]["leo"].Ja == true);
        // Jeder Bildschirm fährt im Takt des Auftakts hoch. Hier ohne Lied, nur das Bild: mitten darin und am Ende.
        // Für die übrigen Prüfungen ist der Auftakt aus, und der Schreibtisch hält sich daran. Hier muss er an sein.
        await js("const e=document.getElementById('e-auftakt');if(!e.checked)e.click();await new Promise(r=>setTimeout(r,400));await __ionHuelle.tu('hintergrund.sag',{art:'auftakt',um:Date.now()})");
        await Task.Delay(1600);
        var start = await dort("return __wand.W.s");
        if (schirm) { using var b = Schirmfoto(); Lege("schirm-hintergrund-start", b); }
        // Der Auftakt dauert hier 18,4 Sekunden. Danach noch etwas Luft, falls der Rechner langsam zeichnet.
        await Task.Delay(18000);
        await js("const e=document.getElementById('e-auftakt');if(e.checked)e.click()");
        Punkt("Jeder Bildschirm hat seine Startanimation, danach steht alles", start.All(w => w.Zahl is > .5 and < 18.4) && (await dort("return __wand.W.s")).All(w => w.Zahl == 99), string.Join(" · ", start.Select(w => w.Json())));
        Punkt("Der Prozessor steht mit seinem Wert da", felder.Any(w => (w["cpu"].Text ?? "").Any(char.IsAsciiDigit)), string.Join(" · ", felder.Select(w => w["cpu"].Text)));
        // Ein erfundenes Lied. Der Klick geht den ganzen Weg bis zum Musikdienst, dort endet er: Im Selbsttest ist er gesperrt.
        await js("await __ionHuelle.tu('hintergrund.sag',{art:'musik',titel:'Probelied',von:'Probeband',album:'',laeuft:true,wo:'Probe',kann:['pause','vorheriges','naechstes','stelle'],dauer:200,tempo:1,stelle:65,um:Date.now()})");
        await Task.Delay(600);
        var lied = await dort("const k=document.querySelector('[data-tu=pause]');if(!k)return null;const z=document.querySelector('.wzeit span')?.textContent,q=k.getBoundingClientRect();__ionEreignis('hintergrund.klick',{x:q.left+q.width/2,y:q.top+q.height/2});await new Promise(r=>setTimeout(r,900));return [z,document.querySelector('.ws-m')?.innerText??'']");
        Punkt("Das Lied steht mit seiner Minute da, und ein Klick auf Pause kommt bei der App an", lied.Count(w => (w[0].Text ?? "").StartsWith("1:0", StringComparison.Ordinal) && (w[1].Text ?? "").Contains("gesperrt")) == 1, string.Join(" · ", lied.Select(w => w.Json())));
        // Der wirkliche Weg: die Maus über freiem Schreibtisch. Gedrückt wird nur auf dem Wegwerfrechner.
        if (github)
        {
            await dort("self.__klick=[];const a=self.__ionEreignis;self.__ionEreignis=(n,d)=>{if(n==='hintergrund.klick')__klick.push(d);a?.(n,d)}");
            var haupt = schirme.First(p => p.Schirm.Haupt).Schirm.Ganz;
            int kx = (int)(haupt.X + haupt.B / 2), ky = (int)(haupt.Y + haupt.H / 2);
            await new Hand(() => { }).Klicke(new(kx, ky), Steuern.Klick.Einfach);
            await Task.Delay(700);
            Punkt("Ein echter Klick auf den freien Schreibtisch kommt auf der Seite an", (await dort("return __klick.length")).Sum(w => w.Zahl ?? 0) == 1, string.Join(" · ", (await dort("return __klick")).Select(w => w.Json())), streng: false);
        }
        if (schirm) { using var b = Schirmfoto(); Lege("schirm-hintergrund-anzeigen", b); }

        // Eine Farbe je Bildschirm, damit man auf dem Foto zählen kann. Dazu merken, was ankommt.
        await dort("self.__post=[];const a=self.__ionEreignis;self.__ionEreignis=(n,d)=>{__post.push([n,d]);a?.(n,d)};const e=document.createElement('div');e.id='farbprobe';e.style.cssText='position:fixed;inset:0;z-index:2147483647;background:rgb(200,30,160)';(document.querySelector('dialog[open]')||document.body).append(e)");
        await Task.Delay(700);
        double anteil;
        using (var b = Schirmfoto()) { anteil = Anteil(b, (x, y) => Nah(b.GetPixel(x, y), Color.FromArgb(200, 30, 160))); if (schirm) Lege("schirm-hintergrund-farbe", b); }
        Punkt("Man sieht ihn", anteil > .3, $"{anteil:P0} des Bildschirms");
        await js("await __ionHuelle.tu('hintergrund.sag',{probe:1})");
        await Task.Delay(300);
        Punkt("Was die Seite ihm sagt, kommt an", (await dort("return __post.some(p=>p[0]==='hintergrund.sag'&&p[1].probe===1)")).All(w => w.Ja == true));

        // Vollbild davor
        using (var voll = new Form { Text = "Prüfvollbild", FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.Manual, Bounds = Screen.PrimaryScreen!.Bounds, BackColor = Color.Black })
        {
            voll.Show();
            await Fremdes.NachVorn(voll.Handle);
            async Task<bool> haupt(Func<Hintergrund.Tafel, bool> g, double s) { for (var z = Stopwatch.StartNew(); z.Elapsed.TotalSeconds < s; await Task.Delay(100)) if (await h.Drin(t => Task.FromResult(t.Where(x => x.Platz.Schirm.Haupt).All(g)))) return true; return false; }
            Punkt("Unter einem Vollbild ruht er", await haupt(x => x.Ruht && x.Schlaeft, 6));
            Punkt("und die Seite ist angehalten", await haupt(x => x.Angehalten, 4), streng: false);
            await js("for(let i=0;i<30;i++)await __ionHuelle.tu('hintergrund.sag',{probe:100+i})");
            voll.Close();
            Punkt("Ist er wieder zu sehen, läuft er weiter", await haupt(x => !x.Ruht && !x.Schlaeft && !x.Angehalten, 5));
            await Task.Delay(400);
            var post = await dort("return __post.filter(p=>p[0]==='hintergrund.ruhe'||p[1].probe>=100).map(p=>p[0]==='hintergrund.ruhe'?p[1].ruhe:p[1].probe)");
            var p0 = post[schirme.FindIndex(p => p.Schirm.Haupt)];
            Punkt("Er hört von der Ruhe und bekommt nur den letzten Stand nach", p0 == Wert.L(true, 129, false), p0.Json());
        }
        Punkt("Keine Fehler im Hintergrund", (await dort("return __fehler")).All(w => w.Elemente.Count == 0), string.Join(" · ", (await dort("return __fehler")).Select(w => w.Json())), streng: false);

        // Der Explorer stürzt ab. Danach muss er von selbst zurückkommen. Nur auf dem Wegwerfrechner.
        if (github)
        {
            foreach (var x in Process.GetProcessesByName("explorer")) using (x) x.Kill();
            await Task.Delay(2500);
            if (Process.GetProcessesByName("explorer").Length == 0) Process.Start(new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe")) { UseShellExecute = true })?.Dispose();
            var zurueck = false;
            for (var z = Stopwatch.StartNew(); !zurueck && z.Elapsed.TotalSeconds < 45; await Task.Delay(500)) zurueck = await h.Drin(t => Task.FromResult(t.Count == schirme.Count && t.All(x => x.Lebt && Win32.IsWindowVisible(x.Handle))));
            Punkt("Nach einem Neustart des Explorers hängt er wieder", zurueck, streng: false);
            await Task.Delay(2500);
            if (schirm) { using var b = Schirmfoto(); Lege("schirm-hintergrund-neu", b); }
        }
        st = await js("return await __ionHuelle.tu('hintergrund.setze',{an:false})");
        await Task.Delay(1500);
        using var nachher = Schirmfoto();
        if (schirm) Lege("schirm-hintergrund-aus", nachher);
        var gleich = Anteil(nachher, (x, y) => Nah(nachher.GetPixel(x, y), vorher.GetPixel(x, y)));
        Punkt("Ausgeschaltet ist das eigene Bild wieder da", st["an"].Ja == false && st["zeigt"].Zahl == 0 && gleich > .85, $"{gleich:P0} wie vorher");
        // Das gespeicherte „aus“ gilt auch für den nächsten Start.
        h.Beginne();
        await Task.Delay(400);
        Punkt("und er bleibt aus, auch beim nächsten Start", !Hintergrund.An && !h.Zeigt && (await js("return (await __ionHuelle.tu('hintergrund.stand')).zeigt")).Zahl == 0);
        Orte.Merker.Setze("hintergrund", default);
    }
    private static Bitmap Schirmfoto()
    {
        var r = Screen.PrimaryScreen!.Bounds;
        var b = new Bitmap(r.Width, r.Height, PixelFormat.Format32bppRgb);
        using var g = Graphics.FromImage(b);
        g.CopyFromScreen(r.Location, Point.Empty, r.Size);
        return b;
    }
    private static bool Nah(Color a, Color b) => Math.Abs(a.R - b.R) + Math.Abs(a.G - b.G) + Math.Abs(a.B - b.B) < 40;
    private static double Anteil(Bitmap b, Func<int, int, bool> f)
    {
        int gut = 0, alle = 0;
        for (var y = 3; y < b.Height; y += 9) for (var x = 3; x < b.Width; x += 9) { alle++; if (f(x, y)) gut++; }
        return (double)gut / alle;
    }

    /// <summary>Wartet auf ein Eingabefenster der App, legt ein Bild davon ab, füllt die Felder aus und bestätigt.</summary>
    private static System.Windows.Forms.Timer Fuelle(string bild, Action<TextBox[]> tu)
    {
        static IEnumerable<Control> alle(Control c) => c.Controls.Cast<Control>().SelectMany(x => alle(x).Prepend(x));
        var uhr = new System.Windows.Forms.Timer { Interval = 400 };
        uhr.Tick += (_, _) =>
        {
            foreach (var f in Application.OpenForms.Cast<Form>().ToArray())
                if (alle(f).OfType<TextBox>().ToArray() is { Length: > 0 } felder && f.AcceptButton is Button ja)
                {
                    uhr.Stop();
                    using (var b = new Bitmap(f.Width, f.Height)) { f.DrawToBitmap(b, new(Point.Empty, f.Size)); Lege(bild, b); }
                    tu(felder);
                    ja.PerformClick();
                    return;
                }
        };
        uhr.Start();
        return uhr;
    }

    /// <summary>Das Fenster für das Postfach. Kein echtes Konto: Den Server dafür gibt es nicht, also darf auch nichts gespeichert werden.</summary>
    private static async Task Post(Func<string, Task<Wert>> js)
    {
        var verdeckt = "";
        using var uhr = Fuelle("post-fenster", f => { verdeckt = string.Join("", f.Select(e => e.UseSystemPasswordChar ? "x" : "-")); (f[0].Text, f[1].Text, f[2].Text) = ("probe@beispiel.example", "geheim-probe", "gibtesnicht.invalid"); });
        var t = (await js("try{return JSON.stringify(await __ionHuelle.tu('mail.verbinden',{adresse:'aus@der.seite',kennwort:'x'}))}catch(e){return e.message}")).Text ?? "";
        Punkt("Nur das Kennwort ist verdeckt", verdeckt == "-x-", verdeckt);
        Punkt("Unbekannter Mailserver: klarer Satz, nichts gespeichert", t.Contains("finde ich nicht") && !t.Contains("geheim") && !File.Exists(Path.Combine(Orte.Eigene, "post.geheim")), t);
        Punkt("Ohne Postfach keine Mails", (await js("try{await __ionHuelle.tu('mail.lesen',{});return 'gelesen'}catch(e){return e.message}")).Text?.StartsWith("nicht_da|", StringComparison.Ordinal) == true);
    }

    /// <summary>Der ganze Weg mit einem echten, öffentlichen Kalender (Feiertage von Google): verdecktes Feld, Ablage, Netz, Termine, Trennen.</summary>
    private static async Task Kalender(Seite s, Func<string, Task<Wert>> js)
    {
        var (verdeckt, geheim) = (false, Path.Combine(Orte.Eigene, "kalender.geheim"));
        using var uhr = Fuelle("kalender-fenster", f => { verdeckt = f[0].UseSystemPasswordChar; f[0].Text = "https://calendar.google.com/calendar/ical/de.german%23holiday%40group.v.calendar.google.com/public/basic.ics"; });
        var name = (await js("try{return (await __ionHuelle.tu('kalender.verbinden',{adresse:'https://aus.der.seite.invalid/x.ics'})).name}catch(e){return 'Fehler: '+e.message}")).Text ?? "";
        uhr.Stop();
        Punkt("Das Feld für die Kalenderadresse ist verdeckt", verdeckt);
        var da = name.Length > 0 && !name.StartsWith("Fehler", StringComparison.Ordinal);
        Punkt("Ein echter Kalender lässt sich verbinden", da, name, streng: false);
        if (!da) return;
        var jahr = DateTime.UtcNow.Year + 1;
        var t = await js($"const l=await __ionHuelle.tu('kalender.lesen',{{von:'{jahr}-01-01T00:00:00Z',bis:'{jahr}-12-31T00:00:00Z'}});return [l.length,...l.filter(t=>t.beginn==='{jahr}-10-03').map(t=>t.titel+(t.ganztaegig?', ganztägig':''))].join(' | ')");
        Punkt("Seine Termine kommen an: 3. Oktober", t.Text?.Contains("Einheit") == true && t.Text.Contains("ganztägig"), t.Text);
        Punkt("Die Adresse liegt verschlüsselt, die Seite kennt nur den Namen", File.Exists(geheim) && !System.Text.Encoding.UTF8.GetString(await File.ReadAllBytesAsync(geheim)).Contains("google") && (await js("return JSON.stringify(await __ionHuelle.tu('kalender.stand'))")).Text is { } st && st.Contains(name) && !st.Contains("https"));
        Punkt("Trennen löscht die Adresse", (await js("await __ionHuelle.tu('kalender.trennen',{});try{await __ionHuelle.tu('kalender.lesen',{});return 'gelesen'}catch(e){return e.message}")).Text?.StartsWith("nicht_da|", StringComparison.Ordinal) == true && !File.Exists(geheim));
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
        catch (LeoFehler e) { Punkt("Papierkorb nimmt an und gibt zurück", false, e.Satz); }
        File.Delete(d);
    }

    /// <summary>Drucken bis kurz vor den Dialog, ein echter „Download“ in einen beobachteten Ordner, Helligkeit nur lesen.</summary>
    private static async Task Geraet(Func<string, Task<Wert>> js)
    {
        const string text = "BT /F1 24 Tf 60 760 Td (Einkaufsliste: Milch, Brot, Eier) Tj ET";
        string[] teile = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>", $"<</Length {text.Length}>>stream\n{text}\nendstream", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
        var pdf = "%PDF-1.4\n" + string.Concat(teile.Select((t, i) => $"{i + 1} 0 obj{t}endobj\n")) + "trailer<</Root 1 0 R/Size 6>>\n%%EOF";
        foreach (var (name, daten) in new[] { ("Einkaufsliste.pdf", System.Text.Encoding.ASCII.GetBytes(pdf)), ("Notiz.txt", System.Text.Encoding.UTF8.GetBytes("Grüße aus dem Selbsttest")) })
            try
            {
                using var f = await Druckdienst.Zeige(name, daten, false);
                f.TopMost = true;
                await Task.Delay(github ? 2500 : 600);
                using (var b = new Bitmap(f.Width, f.Height)) { using (var g = Graphics.FromImage(b)) g.CopyFromScreen(f.Location, Point.Empty, f.Size); if (github) Lege("druck-" + Path.GetExtension(name)[1..], b); }
                Punkt($"Blatt zum Drucken zeigt sich: {name}", f.Visible);
                f.Close();
            }
            catch (LeoFehler e) { Punkt($"Blatt zum Drucken zeigt sich: {name}", false, e.Satz); }
        try { (await Druckdienst.Zeige("brief.docx", [1], false)).Close(); Punkt("Fremde Dateien druckt er nicht", false); } catch (LeoFehler e) { Punkt("Fremde Dateien druckt er nicht", e.Code == "nicht_erlaubt", e.Satz); }
        try { Punkt("Helligkeit lesen", true, (await Anzeige.Stelle(Wert.Leer)).Json()); } catch (LeoFehler e) { Punkt("Helligkeit lesen", e.Code == "nicht_da", e.Satz); }
        if (!github) return;
        var ziel = await Dateidienst.Ziel("Downloads", Dateidienst.Eigene());
        var (halb, fertig) = (Path.Combine(ziel, "leo-probe.bin.crdownload"), Path.Combine(ziel, "leo-probe.bin"));
        try
        {
            await File.WriteAllBytesAsync(halb, new byte[2000]);
            var laeuftNoch = await js("self.__neu=[];const a=self.__ionEreignis;self.__ionEreignis=(n,d)=>{if(n==='ordner.neu')__neu.push(d);a?.(n,d)};return (await __ionHuelle.tu('ordner.wache',{orte:['Downloads']})).orte[0].laufend");
            Punkt("Ein laufender Download wird gesehen", laeuftNoch.Ganz == 1, laeuftNoch.Json());
            await Task.Delay(7000);
            Punkt("Halbe Dateien meldet er nicht", (await js("return __neu.length")).Ganz == 0);
            File.Move(halb, fertig);
            for (var i = 0; i < 20 && (await js("return __neu.length")).Ganz is not > 0; i++) await Task.Delay(1000);
            var neu = await js("return __neu.map(n=>[n.ort,n.name,n.zahl,...n.dateien.map(d=>d.name+' '+d.groesse)].join('|')).join(';')");
            Punkt("Der fertige Download wird gemeldet, einmal", neu.Text == "Downloads|Downloads|1|leo-probe.bin 2000", neu.Text);
            await js("await __ionHuelle.tu('ordner.wache',{orte:[]})");
        }
        finally { File.Delete(halb); File.Delete(fertig); }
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
        await Verdeckt(f, s, js);
    }

    /// <summary>Vom großen Fenster ist gar nichts zu sehen: ganz verdeckt, dann in der Taskleiste. Er kommt trotzdem, jedes Mal, geht wieder, und das große Fenster lässt sich danach öffnen wie sonst. Nur auf dem Wegwerfrechner, denn der Bildschirm ist solange zu.</summary>
    private static async Task Verdeckt(Fenster f, Seite s, Func<string, Task<Wert>> js)
    {
        if (!github) return;
        using var decke = new Form { Text = "Prüfdecke", FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.Manual, Bounds = SystemInformation.VirtualScreen, BackColor = Color.SlateGray };
        decke.Show();
        await Fremdes.NachVorn(decke.Handle);
        await Task.Delay(1500);
        var u = Stopwatch.StartNew();
        using (var b = await s.Bild(4000)) Punkt("Aufnahme der ganz verdeckten Seite", b is not null, b is null ? $"bleibt aus, nach {u.Elapsed.TotalSeconds:0.0} s aufgegeben" : $"kommt nach {u.Elapsed.TotalSeconds:0.00} s", streng: false);
        async Task besuch(string wo, bool zweimal)
        {
            var z = Stopwatch.StartNew();
            f.Rufe();
            Punkt($"{wo}: Er kommt in die Ecke", await Warte(4, () => f.Klein.Visible && f.ZuBesuch && f.Form == Fenster.Gestalt.Klein) && ((long)Win32.GetWindowLongPtr(f.Klein.Handle, -20) & 0x8) != 0, $"nach {z.Elapsed.TotalSeconds:0.0} s");
            await Task.Delay(1700);
            if (zweimal)
            {
                f.Rufe();
                await js("await __ionHuelle.tu('fenster.lage',{z:'hoert'})");
                await Task.Delay(300);
                Punkt("Noch einmal gerufen, während er da ist: Er bleibt", f.Klein.Visible && f.ZuBesuch);
                if (schirm) { using var b = Schirmfoto(); Lege("schirm-verdeckt", b); }
            }
            await js("await __ionHuelle.tu('fenster.lage',{z:'ruhe'})");
            Punkt($"{wo}: Er geht wieder, und die Seite ist zurück im großen Fenster", await Warte(15, () => !f.Klein.Visible && !f.ZuBesuch && f.Form == Fenster.Gestalt.Gross));
        }
        await besuch("Ganz verdeckt", true);
        await besuch("Ganz verdeckt, zum zweiten Mal", false);
        f.Gross.WindowState = FormWindowState.Minimized;
        await Warte(2, () => !s.Sichtbar);
        await besuch("In der Taskleiste", false);
        Punkt("und bleibt dort abgelegt", f.Gross.WindowState == FormWindowState.Minimized);
        decke.Close();
        f.Zeige(Fenster.Gestalt.Gross);
        Punkt("Danach geht das große Fenster auf wie sonst", await Warte(4, () => f.Gross.Visible && f.Gross.WindowState != FormWindowState.Minimized && !f.Klein.Visible && s.Sichtbar) && !f.ZuBesuch);
        await Task.Delay(500);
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
        // Ein Kennwortfeld und ein erfundener Schlüssel: beides darf auf keinem Bild und in keiner Liste stehen.
        var wort = new TextBox { Bounds = new(30, 126, 150, 30), AccessibleName = "Zugang", UseSystemPasswordChar = true, Text = "falsch123" };
        var zettel = new Label { Bounds = new(190, 130, 180, 20), Text = "sk-test-AAAAAAAAAAAAAAAAAAAA" };
        p.Controls.AddRange([knopf, feld, wort, zettel]);
        p.Show();
        await Fremdes.NachVorn(p.Handle);
        await Task.Delay(500);
        if (Win32.GetForegroundWindow() != p.Handle) { Punkt("Klicken und Tippen nicht geprüft", true, "Das Prüffenster kam nicht nach vorn."); return; }
        var flaeche = new Feld(p.Left, p.Top, p.Width, p.Height);
        var fund = await Task.Run(() => Abtaster.Lies(p.Handle, flaeche));
        Punkt("Fenster lassen sich ablesen", fund.Teile.Any(t => t.Teil is { Rolle: Steuern.Rolle.Knopf, Name: "Prüfen" }) && fund.Teile.Any(t => t.Teil is { Rolle: Steuern.Rolle.Feld, Name: "Eingabe" }), string.Join(", ", fund.Teile.Select(t => t.Teil.Rolle + " " + t.Teil.Name)));
        var flecken = await Task.Run(() => Abtaster.Flecken(fund.Geheim));
        bool schwarz(Control c) { var m = c.RectangleToScreen(c.ClientRectangle); return flecken.Exists(x => x.X <= m.X + m.Width / 2 && x.Rechts >= m.X + m.Width / 2 && x.Y <= m.Y + m.Height / 2 && x.Unten >= m.Y + m.Height / 2); }
        Punkt("Kennwortfeld und Schlüssel werden auf Bildern schwarz", schwarz(wort) && schwarz(zettel) && !schwarz(knopf) && !schwarz(feld), string.Join(", ", flecken));
        Punkt("und ihr Text geht nicht hinaus", !fund.Teile.Any(t => (t.Teil.Name + t.Teil.Wert).Contains("falsch123") || t.Teil.Name.Contains("sk-test")) && fund.Teile.Any(t => t.Teil is { Verdeckt: true, Name: Geheimtext.Ersatz }));
        using (var blatt = new Blatt())
        {
            using var b = new Bitmap(40, 40);
            blatt.Lege(b, new(p.Left + 20, p.Top + 20), 1);
            Ausweiche.Sieh([p.Bounds]);
            var weg = blatt.Weicht;
            Ausweiche.Sieh([]);
            Punkt("Vor einer Abfrage von Windows tritt alles zurück", weg && !blatt.Weicht);
        }
        var bemerkt = false;
        using var w = new Waechter(_ => bemerkt = true);
        // Sobald jemand anders vorn ist, hört die Hand auf.
        var hand = new Hand(() => { if (!Fremdes.Meins(Win32.GetForegroundWindow())) throw new LeoFehler("abgebrochen", "Ein anderes Fenster kam nach vorn."); });
        Point mitte(Control c) { var r = c.RectangleToScreen(c.ClientRectangle); return new(r.X + r.Width / 2, r.Y + r.Height / 2); }
        try
        {
            await Task.Delay(800);
            await hand.Klicke(mitte(knopf), Steuern.Klick.Einfach);
            await Task.Delay(300);
            Punkt("Klick trifft den Knopf", zahl == 1, zahl);
            Punkt("Unter dem Zeiger erkennt er den Knopf", await Task.Run(() => Abtaster.Unter(mitte(knopf))) is { Name: "Prüfen" });
            await Zeigeprobe(p, knopf, mitte(knopf), () => zahl);
            await hand.Klicke(mitte(feld), Steuern.Klick.Einfach);
            await hand.Tippe("Grüße, 3 € und ß");
            await Task.Delay(300);
            Punkt("Getipptes kommt unverändert an", feld.Text == "Grüße, 3 € und ß", feld.Text);
            Punkt("Er merkt, dass ein Textfeld aktiv ist", await Task.Run(Abtaster.NimmtText) == true && await Task.Run(Abtaster.Feldtext) == feld.Text);
            await hand.Druecke(new(0, 'a', Leo.Zusatz.Strg));
            await hand.Tippe("neu");
            await Task.Delay(300);
            Punkt("Strg A wählt alles", feld.Text == "neu", feld.Text);
            await hand.Tippe(" Satz.");
            await Task.Delay(200);
            var vor = await Task.Run(() => Abtaster.VorMarke(10));
            Punkt("Beim Diktat sieht er, was vor der Schreibmarke steht", vor is not null && Steuern.StehtDavor(vor, " Satz."), vor ?? "nichts zu lesen");
            for (var i = Steuern.Rueckschritte(" Satz."); i-- > 0;) await hand.Druecke(new(Tastendruck.Rueck));
            await Task.Delay(200);
            Punkt("Und nimmt genau das zurück", feld.Text == "neu", feld.Text);
            Punkt("Eigene Bewegungen gelten nicht als Eingriff", w.Ruhig && !bemerkt, streng: false);
            // Eine Bewegung ohne Leos Zeichen gilt als die des Nutzers.
            for (var i = 0; i < 4 && !bemerkt; i++) { Handbewegung(30, 20); await Task.Delay(40); }
            Punkt("Ein Eingriff hält sofort an", await Warte(2, () => bemerkt) && !w.Ruhig, streng: false);
            Punkt("Ist wieder Ruhe, geht es weiter", await Warte(4, w.Weiter) && w.Ruhig, streng: false);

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

            await l.Huelle.Tu("fenster.arbeit", Wert.O(("an", true)));
            var oben = await Warte(4, () => f.Arbeitet && f.Klein.Visible);
            await Task.Delay(700);
            var s = Schirm.Bei(f.Klein.Bounds);
            Punkt("Beim Bedienen liegt er als flache Leiste oben", oben && Math.Abs(f.Klein.Top - s.Nutzbar.Y * s.Mal - Arbeitsform.Rand * s.Mal) < 4 && Math.Abs(f.Klein.Height - Arbeitsform.H * s.Mal) < 4, f.Klein.Bounds, streng: false);
            f.Zeige(Fenster.Gestalt.Gross);
        }
        catch (LeoFehler e) { Punkt("Klicken und Tippen", false, e.Satz, streng: false); }
    }
    /// <summary>Ring, Pfeil, Notiz und Lichtpunkt liegen über dem Knopf des eigenen Prüffensters und nehmen ihm keinen Klick weg.</summary>
    private static async Task Zeigeprobe(Form p, Control knopf, Point mitte, Func<int> zahl)
    {
        const string satz = "Hier klickst du";
        var (m, r, vorher) = (Blatt.Mass(mitte), knopf.RectangleToScreen(knopf.ClientRectangle), zahl());
        var (nb, nh) = Zeichner.Miss(satz, m);
        var schirmfeld = Auge.Flaeche(Screen.FromControl(p));
        var z = Zeigen.Lege(new(r.X, r.Y, r.Width, r.Height), schirmfeld, nb, nh, m);
        using var blatt = new Blatt();
        using var punkt = new Zeiger(new(p.Left - 40, p.Top + 60));
        using (var bild = Zeichner.Male(z, satz, Color.FromArgb(114, 208, 255), m)) blatt.Lege(bild, new((int)z.Flaeche.X, (int)z.Flaeche.Y), 1);
        await new Hand(static () => { }, () => punkt, static () => Tempo.Schnell).Klicke(mitte, Steuern.Klick.Einfach);
        await Task.Delay(250);
        var da = Win32.IsWindowVisible(blatt.Handle) && Win32.IsWindowVisible(punkt.Fenstergriff);
        Punkt("Gezeigtes liegt über dem Knopf und lässt den Klick durch", da && zahl() == vorher + 1, $"{zahl() - vorher} Klick, zu sehen: {da}");
        if (!schirm) return;
        // Auf Fotos ist es sonst nie. Für dieses eine Bild schon.
        foreach (var f in new[] { blatt.Handle, punkt.Fenstergriff }) Win32.SetWindowDisplayAffinity(f, 0);
        await Task.Delay(150);
        var s = Rectangle.Intersect(Rectangle.Inflate(p.Bounds, 260, 120), Screen.FromControl(p).Bounds);
        using var g = new Bitmap(s.Width, s.Height);
        using (var gr = Graphics.FromImage(g)) gr.CopyFromScreen(s.Location, Point.Empty, s.Size);
        Lege("gezeigt", g);
    }

    /// <summary>Foto des Bildschirms: Leo selbst darf nicht darauf sein. Der Rahmen kommt und geht.</summary>
    private static async Task Foto(Leitung l, Fenster f)
    {
        using var rot = new Form { Text = "Prüfgrund", FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.CenterScreen, Size = new(300, 200), BackColor = Color.FromArgb(200, 30, 160), TopMost = true, ShowInTaskbar = false };
        rot.Show();
        await Task.Delay(300);
        var s = Screen.FromHandle(rot.Handle);
        var rahmen = new Leuchtrahmen(s, "L.E.O. bedient den Bildschirm. Esc hält an.");
        await Task.Delay(500);
        if (schirm) { using var g = new Bitmap(s.Bounds.Width, s.Bounds.Height); using (var z = Graphics.FromImage(g)) z.CopyFromScreen(s.Bounds.Location, Point.Empty, s.Bounds.Size); Lege("schirm-bedient", g); }
        using var b = await new Bildschirm(new("windows"), new(new("windows")), () => f).Foto(s);
        var m = b.Width / (double)s.Bounds.Width;
        var c = b.GetPixel((int)((rot.Left + 150 - s.Bounds.X) * m), (int)((rot.Top + 100 - s.Bounds.Y) * m));
        Punkt("Foto des Bildschirms gelingt, Leo ist nicht darauf", Math.Max(b.Width, b.Height) <= 1568 && !(c.R > 170 && c.G < 60 && c.B > 130) && Bildschirm.Jpeg(b).Length > 1000, $"{b.Width} × {b.Height}");
        rahmen.Angehalten();
        await Task.Delay(1800);
    }

    /// <summary>Ein echtes fremdes Fenster: allein ansehen, sperren, dann fehlt es auf jedem Bild, und wieder freigeben.</summary>
    private static async Task Blick(Leitung l)
    {
        const string wen = "Prüfblatt";
        var datei = Path.Combine(ordner, wen + ".txt");
        await File.WriteAllTextAsync(datei, "Probe 4111 1111 1111 1111\r\n" + string.Concat(Enumerable.Repeat("Prüfzeile für den Blickschutz\r\n", 60)));
        // Sonst fragt er hier, ob er hinsehen darf, und niemand klickt. Gilt nur in den Einstellungen dieses Selbsttests.
        Orte.Merker.Setze("darf.bildschirm", true);
        using var p = Process.Start(new ProcessStartInfo("notepad.exe", $"\"{datei}\"") { UseShellExecute = true });
        try
        {
            var griff = IntPtr.Zero;
            await Warte(12, () => (griff = Process.GetProcessesByName("notepad").Select(x => x.MainWindowHandle).FirstOrDefault(h => h != 0)) != 0);
            if (griff == IntPtr.Zero) { Punkt("Blickschutz nicht geprüft", true, "Der Editor ging hier nicht auf."); return; }
            await Task.Delay(700);
            var name = Fremdes.Von(griff).Name;
            var allein = await l.Huelle.Tu("bildschirm.sehen", Wert.O(("programm", name)));
            Punkt("Ein einzelnes Fenster lässt sich ansehen", allein["bild"].Text is { Length: > 2000 } && allein["fenster"].Ja == true && allein["gesperrt"].Text is null, $"{name}: {allein["titel"].Text}, {allein["bild"].Text?.Length} Zeichen");
            Punkt("Eine Kartennummer darauf ist schwarz", allein["geschwaerzt"].Zahl > 0, allein["geschwaerzt"].Json(), streng: false);
            var nachTitel = await l.Huelle.Tu("bildschirm.sehen", Wert.O(("titel", "das Fenster mit dem " + wen)));
            Punkt("Ein Fenster findet er auch am Titel", nachTitel["titel"].Text?.Contains(wen) == true, nachTitel["titel"].Text);
            Beleg("blick-fenster", allein);
            var offen = await l.Huelle.Tu("bildschirm.sehen", Wert.O(("schirm", "haupt")));
            var zu = await l.Huelle.Tu("blickschutz.setze", Wert.O(("programm", name), ("an", true)));
            var weg = await l.Huelle.Tu("bildschirm.sehen", Wert.O(("programm", name)));
            Punkt("Gesperrtes Programm sieht er sich nicht an", zu["neu"].Ja == true && zu["laeuft"].Text == name && weg["gesperrt"].Text is { Length: > 0 } && weg["bild"].Text is null, weg["gesperrt"].Text);
            // Vorn liegt danach wieder der Schreibtisch, das Fenster steht aber noch auf dem Bildschirm.
            Win32.SetForegroundWindow(Win32.GetShellWindow());
            await Task.Delay(500);
            var ganz = await l.Huelle.Tu("bildschirm.sehen", Wert.O(("schirm", "haupt")));
            Beleg("blick-verdeckt", ganz);
            Punkt("Auf dem Bild des Bildschirms ist es abgedeckt", ganz["gesperrt"].Text is { Length: > 0 } || ganz["verdeckt"].Elemente.Any(x => x.Text == name) && ganz["bild"].Text!.Length < offen["bild"].Text!.Length, $"{ganz["gesperrt"].Text}{string.Join(", ", ganz["verdeckt"].Elemente.Select(x => x.Text))}: {offen["bild"].Text?.Length} → {ganz["bild"].Text?.Length} Zeichen");
            var auf = await l.Huelle.Tu("blickschutz.setze", Wert.O(("programm", name), ("an", false)));
            Punkt("Freigegeben sieht er es wieder", auf["neu"].Ja == true && (await l.Huelle.Tu("bildschirm.sehen", Wert.O(("programm", name))))["bild"].Text is { Length: > 2000 });
            Punkt("Ein Bildschirm, den es nicht gibt, bleibt eine Auskunft", Screen.AllScreens.Length > 1 || await Scheitert(l, "bildschirm.sehen", Wert.O(("schirm", "rechts"))) is { Length: > 0 });
        }
        catch (Exception e) { Punkt("Blickschutz", false, e.Message); }
        finally { Orte.Merker.Setze("darf.bildschirm", false); foreach (var x in Process.GetProcessesByName("notepad")) try { x.Kill(); } catch (Exception) { } }

        static void Beleg(string n, Wert w)
        {
            if (w["bild"].Text is not { } b) return;
            using var m = new MemoryStream(Convert.FromBase64String(b[(b.IndexOf(',') + 1)..]));
            using var g = new Bitmap(m);
            Lege(n, g);
        }
    }
    /// <summary>Eine Prüfdatei im echten Explorer markieren: „diese Datei“ muss genau sie sein. Danach als Zip packen und zurücknehmen.</summary>
    private static async Task Markiert(Leitung l)
    {
        var dort = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Prüfordner Auswahl");
        Directory.CreateDirectory(dort);
        var datei = Path.Combine(dort, "Rechnung März.txt");
        await File.WriteAllTextAsync(datei, "Prüfdatei");
        try
        {
            using (Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{datei}\"") { UseShellExecute = true })) { }
            Wert a = Wert.Leer;
            for (var z = Stopwatch.StartNew(); z.Elapsed.TotalSeconds < 20; await Task.Delay(700))
            {
                try { a = await l.Huelle.Tu("datei.auswahl", Wert.Leer); } catch (LeoFehler e) { a = Wert.O(("fehler", e.Message)); }
                if (a["zahl"].Zahl > 0) break;
            }
            var eins = a["dateien"][0];
            Punkt("„Diese Datei“ ist, was im Explorer markiert ist", a["zahl"].Zahl == 1 && string.Equals(eins["pfad"].Text, datei, StringComparison.OrdinalIgnoreCase) && eins["eigen"].Ja == true, a.Json(), streng: false);
            var zip = await l.Huelle.Tu("datei.packen", Wert.O(("pfade", Wert.L(datei))));
            var neu = zip["neu"][0]["pfad"].Text;
            Punkt("Als Zip gepackt und wieder zurückgenommen", File.Exists(neu) && (await l.Huelle.Tu("datei.zurueck", Wert.Leer))["getan"].Zahl == 1 && !File.Exists(neu) && File.Exists(datei), neu is null ? zip.Json() : Path.GetFileName(neu));
        }
        catch (Exception e) { Punkt("Auswahl im Explorer", false, e.Message); }
        finally { try { Directory.Delete(dort, true); } catch (IOException) { } }
    }
    private static async Task<string?> Scheitert(Leitung l, string was, Wert womit)
    {
        try { await l.Huelle.Tu(was, womit); return null; } catch (LeoFehler e) { return e.Message; }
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
        if (await l.Stimme.Probe("Guten Morgen. Heute wird es in Köln sonnig, bei höchstens achtzehn Grad. Um zehn Uhr hast du einen Termin.") is not { } p) return;
        var dauer = p.Ton.Length / (double)Band.Rate;
        Punkt("Rechnet schneller, als gesprochen wird", p.Sekunden < dauer, $"{dauer:0.0} s Ton in {p.Sekunden:0.0} s", streng: !github);
        // Abschreiben: Die eigene Stimme ist die Aufnahme. Dazu die zwei Formate, in denen Sprachnachrichten meist ankommen, je eine halbe Sekunde Ton.
        var leise = new Wandler(Band.Rate, 16000).Nimm(p.Ton);
        var bytes = new byte[leise.Length * 2];
        for (var i = 0; i < leise.Length; i++) BitConverter.TryWriteBytes(bytes.AsSpan(i * 2), (short)(Math.Clamp(leise[i], -1, 1) * 32767));
        var schreibt = Stopwatch.StartNew();
        try
        {
            var text = (await l.Huelle.Tu("ohr.abschrift", Wert.O(("ton", Convert.ToBase64String(bytes)))))["text"].Text ?? "";
            Punkt("Schreibt eine Aufnahme ab", text.Contains("Guten Morgen") && text.Contains("Köln") && text.Contains("Termin"), $"{schreibt.Elapsed.TotalSeconds:0.0} s: {text}");
        }
        catch (LeoFehler e) { Punkt("Schreibt eine Aufnahme ab", false, e.Message); }
        var formate = (await js("const L=[];for(const b of ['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'])try{const x=await new OfflineAudioContext(1,1,16000).decodeAudioData(Uint8Array.from(atob(b),c=>c.charCodeAt(0)).buffer);L.push(x.duration>.4&&x.sampleRate===16000?'ja':'leer')}catch(e){L.push(e.name)}return L.join(' ')")).Text;
        Punkt("Sprachnachrichten gehen auf (Opus, M4A)", formate == "ja ja", formate);
        // Dieselbe Probe dient als Auftaktlied: ohne geht es auch, übernommen kommt es bei der Seite an, entfernt ist es wieder weg.
        var datei = Path.Combine(ordner, "stimme.wav");
        using (var w = new WaveFileWriter(datei, new WaveFormat(Band.Rate, 16, 1))) w.WriteSamples([.. p.Ton], 0, p.Ton.Length);
        const string hole = "const r=await fetch('klang/auftakt.mp3');if(!r.ok)return 'keins';const b=await new OfflineAudioContext(2,1,44100).decodeAudioData(await r.arrayBuffer());return b.duration>1?'da':'leer'";
        var ohne = (await js(hole)).Text;
        await Task.Run(() => Auftaktlied.Uebernimm(datei));
        var mit = (await js(hole)).Text;
        Auftaktlied.Entferne();
        Punkt("Das Auftaktlied kommt an, ohne Kopie ist es still", ohne == "keins" && mit == "da" && (await js(hole)).Text == "keins", $"{ohne}, {mit}");
        // Der ganze Weg: eine Datei mit dem richtigen Namen im Musikordner, L.E.O. findet sie selbst.
        if (Orte.Bekannt("Music") is { } musik && Directory.Exists(musik))
        {
            var da = Path.Combine(musik, "Probe - Back in Black.wav");
            File.Copy(datei, da, true);
            try { var s = await l.Huelle.Tu("auftakt.lied", Wert.O(("tun", "suchen"))); Punkt("Findet „Back in Black“ selbst und nimmt es", s["neu"].Ja == true && s["fest"].Ja == true && (await js(hole)).Text == "da", s.ToString()); }
            finally { File.Delete(da); Auftaktlied.Entferne(); }
        }
    }

    /// <summary>Bild der eigenen Seite, auf Schwarz gelegt, weil sie durchsichtig ist.</summary>
    private static async Task Bild(Seite s, string name)
    {
        using var b = await s.Bild();
        Punkt("Bild " + name, b is not null, b is null ? $"keine Antwort, Seite sichtbar: {s.Sichtbar}" : $"{b.Width} × {b.Height}");
        if (b is null) return;
        using var g = new Bitmap(b.Width, b.Height);
        using (var z = Graphics.FromImage(g)) { z.Clear(Color.FromArgb(5, 5, 6)); z.DrawImage(b, 0, 0, b.Width, b.Height); }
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
