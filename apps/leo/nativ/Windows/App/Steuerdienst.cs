namespace Leo;

/// <summary>
/// Bedient auf Befehl den Bildschirm: sehen, klicken, ziehen, scrollen, tippen, Tasten, Programm wechseln. Immer eine Handlung auf einmal.
///
/// Jede Übernahme gilt für einen Auftrag. Solange sie läuft, steht ein leuchtender Rahmen um den Schirm. Bewegt der Nutzer die Maus, klickt, tippt er oder drückt Escape,
/// ist sie im selben Augenblick zu Ende. Was erlaubt ist, entscheidet <see cref="Steuern.Pruefe"/> an dem, was wirklich unter dem Zeiger liegt.
/// </summary>
internal sealed class Steuerdienst : IDisposable
{
    private const string fehlt = "Bedienen darf ich andere Programme erst, wenn Sie es erlauben. Sagen Sie „Bildschirm übernehmen“ und bejahen Sie die Frage.";
    private readonly Huelle huelle;
    private readonly Bildschirm bildschirm;
    private readonly Freigaben freigaben;
    private readonly Hand hand;
    private readonly System.Windows.Forms.Timer uhr = new() { Interval = 4000 };
    private readonly HashSet<int> geweckt = [];
    private Uebernahme? lauf;
    private Waechter? waechter;
    private Leuchtrahmen? anzeige;
    private bool beschaeftigt;
    private Abtaster.Fund fund = new();
    private Schirmbild? blick;

    public Steuerdienst(Huelle h, Bildschirm b, Freigaben f)
    {
        (huelle, bildschirm, freigaben) = (h, b, f);
        hand = new(Wach);
        f.Nimm("bedienung");
        h.Biete("steuern.stand", _ => Stand());
        h.Biete("steuern.erlauben", _ =>
        {
            ErbitteBedienung(f);
            b.Erbitte();
            return Stand();
        });
        h.Biete("steuern.sehen", a => Einzeln(a["neu"].Ja == true, () => Sehen(a)));
        h.Biete("steuern.tu", a => Einzeln(false, () => Tu(a)));
        // Anhalten geht immer, auch ohne Kennung. Mit Kennung trifft es nur die eigene Übernahme und keine, die inzwischen begonnen hat.
        h.Biete("steuern.ende", a => { if (a["sitzung"].Wort is not { } s || lauf is not { } l || l.Id == s) Beende("fertig"); return Wert.Leer; });
        // Niemand mehr da? Dann steht der Rahmen nicht ewig.
        uhr.Tick += (_, _) => { if (lauf?.Laeuft(DateTime.UtcNow) == false) Beende("still"); };
    }
    public static void ErbitteBedienung(Freigaben f) => f.Erbitte("bedienung", "Darf ich Programme für Sie bedienen?", "Nur wenn Sie es sagen, klicke und tippe ich an Ihrer Stelle. Solange leuchtet ein blauer Rahmen. Mit Esc, der Maus oder jeder Taste halten Sie mich sofort an. Senden und Löschen bestätigen Sie einzeln, bezahlen kann ich nie.");

    private Wert Stand()
    {
        bool b = freigaben.Stand("bedienung") == "erlaubt", s = freigaben.Stand("bildschirm") == "erlaubt";
        return Wert.O(("bedienung", b), ("bildschirm", s), ("laeuft", lauf?.Laeuft(DateTime.UtcNow) == true), ("fehlt", !b ? fehlt : !s ? "Den Bildschirm darf ich noch nicht sehen." : default(Wert)));
    }
    private async Task<Wert> Einzeln(bool neu, Func<Task<Wert>> f)
    {
        // Ein neuer Auftrag löst den alten ab. Dessen angefangener Schritt bricht erst ab, dann geht es los.
        if (neu && beschaeftigt) { Beende("neu"); for (var i = 0; i < 250 && beschaeftigt; i++) await Task.Delay(20); }
        if (beschaeftigt) throw LeoFehler.Fehler("Einen Schritt nach dem anderen.");
        beschaeftigt = true;
        try { return await f(); } finally { beschaeftigt = false; }
    }

    // ---- Anfang und Ende

    /// <summary>Vor jedem einzelnen Tastendruck und jeder Bewegung gefragt.</summary>
    private void Wach() { if (lauf?.Laeuft(DateTime.UtcNow) != true || waechter?.Ruhig != true) throw new LeoFehler("abgebrochen", "Ich habe angehalten."); }

    private async Task Beginne()
    {
        Beende("neu");
        Waechter? w = null;
        w = waechter = new(esc => huelle.Hauptfaden(() => { if (waechter == w) Eingegriffen(esc); }));
        lauf = new(Guid.NewGuid().ToString(), DateTime.UtcNow);
        uhr.Start();
        try { await NachVorn(); } catch { Beende("fehler"); throw; }
    }
    private void Eingegriffen(bool esc)
    {
        if (lauf is null) return;
        lauf.Halt("nutzer");
        Beende("nutzer");
        huelle.Melde("steuern.halt", Wert.O(("grund", esc ? "esc" : "nutzer")));
    }
    private void Beende(string grund)
    {
        lauf?.Halt(grund);
        waechter?.Dispose();
        waechter = null;
        uhr.Stop();
        if (grund == "nutzer") anzeige?.Angehalten(); else anzeige?.Dispose();
        anzeige = null;
        geweckt.Clear();
        (fund, blick) = (new(), null);
    }
    public void Dispose() { Beende("fertig"); uhr.Dispose(); }

    /// <summary>Liegt Leo selbst vorn, holt er das Programm dahinter zurück. Sonst landete Getipptes in der eigenen Seite.</summary>
    private static async Task<Fremdfenster> NachVorn()
    {
        var f = Win32.GetForegroundWindow();
        if (f != 0 && !Fremdes.Meins(f)) return Fremdes.Von(f);
        var v = Fremdes.Vorn() ?? throw LeoFehler.NichtDa("Es ist gerade kein Programm offen, das ich bedienen könnte.");
        return await Fremdes.NachVorn(v.F) ? v : throw LeoFehler.Fehler($"{v.Name} kam nicht nach vorn.");
    }
    private static string? Rechte(Fremdfenster w) => Win32.Erhoeht(w.Pid) ? $"{(w.Name.Length > 0 ? w.Name : "Dieses Programm")} läuft mit Administratorrechten. Windows lässt mich dort nicht hinein." : null;

    // ---- Sehen

    private async Task<Wert> Sehen(Wert a)
    {
        var mitBild = a["bild"].Ja ?? true;
        if (freigaben.Stand("bedienung") != "erlaubt") throw LeoFehler.NichtErlaubt(fehlt);
        if (mitBild && freigaben.Stand("bildschirm") != "erlaubt") throw LeoFehler.NichtErlaubt("Den Bildschirm darf ich noch nicht sehen.");
        if (a["neu"].Ja == true) await Beginne();
        else (lauf ?? throw new LeoFehler("abgebrochen", "Die Übernahme ist beendet.")).Weiter(a["sitzung"].Wort, DateTime.UtcNow, false);
        Wach();
        var p = await NachVorn();
        var s = Bildschirm.Schirm(p.F);
        if (anzeige?.Schirm.DeviceName != s.DeviceName) { anzeige?.Dispose(); anzeige = new(s, "L.E.O. bedient den Bildschirm. Esc hält an."); }
        var w = Wert.O(("sitzung", lauf?.Id ?? ""), ("programm", p.Name));
        // Was gesperrt ist, sieht er sich gar nicht erst an.
        if ((Steuern.Gesperrt(p.Kennung, p.Name, p.Titel) ?? Rechte(p)) is { } satz) return w.Mit("gesperrt", satz);

        var flaeche = new Feld(s.Bounds.X, s.Bounds.Y, s.Bounds.Width, s.Bounds.Height);
        if (geweckt.Add(p.Pid)) { await Task.Run(() => Abtaster.Wecke(p.F)); if (Steuern.IstBrowser(p.Kennung)) await Task.Delay(450); }
        fund = await Task.Run(() => Abtaster.Lies(p.F, flaeche));
        Wach();
        if (Steuern.GesperrteSeite(fund.Titel, fund.Adresse) is { } seite) return w.Mit("gesperrt", seite);

        var bild = new Schirmbild(flaeche, flaeche.B, flaeche.H);
        if (mitBild)
        {
            using var b = await bildschirm.Foto(s);
            bild = new(flaeche, b.Width, b.Height);
            w = w.Mit("bild", Bildschirm.Jpeg(b));
        }
        Wach();
        blick = bild;
        return w.Mit("titel", Steuern.Kurz(fund.Titel, 160)).Mit("adresse", fund.Adresse.Length == 0 ? default(Wert) : Steuern.Kurz(fund.Adresse, 200)).Mit("breite", bild.Breite).Mit("hoehe", bild.Hoehe).Mit("elemente", Wert.Liste(fund.Teile.Select(t => t.Teil.AlsWert(bild))));
    }

    // ---- Tun

    private async Task<Wert> Tu(Wert a)
    {
        var h = Steuern.Lies(a);
        if (freigaben.Stand("bedienung") != "erlaubt") throw LeoFehler.NichtErlaubt(fehlt);
        (lauf ?? throw new LeoFehler("abgebrochen", "Die Übernahme ist beendet.")).Weiter(a["sitzung"].Wort, DateTime.UtcNow, true);
        Wach();
        var p = await NachVorn();
        if (Rechte(p) is { } r) throw LeoFehler.NichtErlaubt(r);
        var ja = a["ja"].Wort;

        Wert? pruefe(IEnumerable<Steuern.Umstand> u)
        {
            string? frage = null;
            foreach (var x in u)
                switch (Steuern.Pruefe(h, x with { Ja = ja }))
                {
                    case { Art: Steuern.Urteil.Sorte.Nie } nie: throw LeoFehler.NichtErlaubt(nie.Satz);
                    case { Art: Steuern.Urteil.Sorte.Frage } f: frage ??= f.Satz; break;
                }
            return frage is null ? default(Wert?) : Wert.O(("stand", "frage"), ("was", frage), ("programm", p.Name));
        }
        switch (h)
        {
            case Steuern.Handlung.Warten w: await Task.Delay((int)(w.Sekunden * 1000)); break;
            case Steuern.Handlung.Programm g:
            {
                if (pruefe([await Lage(p, null)]) is { } f) return f;
                var o = await huelle.Tu("programm.oeffnen", Wert.O(("name", g.Name)));
                if (Steuern.Gesperrt("", o["name"].Text ?? "") is { } satz) throw LeoFehler.NichtErlaubt(satz);
                await Task.Delay(600);
                break;
            }
            case Steuern.Handlung.Klicken k:
            {
                var s = await Stelle(k.Wo);
                using var frei = Weiche(s.Ort);
                if (pruefe(await Unter(s, p)) is { } f) return f;
                await hand.Klicke(s.Ort, k.Art);
                break;
            }
            case Steuern.Handlung.Ziehen z:
            {
                Treffer s = await Stelle(z.Von), t = await Stelle(z.Nach);
                using IDisposable eins = Weiche(s.Ort), zwei = Weiche(t.Ort);
                if (pruefe([.. await Unter(s, p), .. (await Unter(t, p)).Select(u => u with { Ziel = null })]) is { } f) return f;
                await hand.Ziehe(s.Ort, t.Ort);
                break;
            }
            case Steuern.Handlung.Scrollen c:
            {
                var s = c.Wo is { } z ? await Stelle(z) : null;
                if (pruefe([await Lage(p, null)]) is { } f) return f;
                // Gescrollt wird, was unter dem Zeiger liegt. Ohne Ziel ist das die Mitte des vorderen Fensters.
                var ort = s?.Ort ?? Mitte(p);
                using var frei = Weiche(ort);
                await hand.Rolle(ort, c.Wohin, c.Menge);
                break;
            }
            case Steuern.Handlung.Tippen t:
            {
                if (t.Wo is { } z)
                {
                    var s = await Stelle(z);
                    using var frei = Weiche(s.Ort);
                    if (pruefe(await Unter(s, p)) is { } f1) return f1;
                    await hand.Klicke(s.Ort, Steuern.Klick.Einfach);
                    await Task.Delay(160);
                }
                // Erst jetzt zählt, wo der Text wirklich landet.
                var u = await Lage(await NachVorn(), null);
                if (pruefe([u]) is { } f) return f;
                if (!(await Task.Run(Abtaster.NimmtText) ?? t.Wo is not null)) throw LeoFehler.NichtDa("Dort ist gerade kein Textfeld aktiv.");
                if (t.Ersetzen) await hand.Druecke(new(0, 'a', Zusatz.Strg));
                await hand.Tippe(Steuern.Tippbar(t.Text, u));
                break;
            }
            case Steuern.Handlung.Taste k:
            {
                var u = await Lage(p, null);
                if (u.Fokus?.Geheim == true && k.Druck.Nummer is not (Tastendruck.Esc or Tastendruck.Tab or Tastendruck.Eingabe)) throw LeoFehler.NichtErlaubt("Gerade ist ein Kennwortfeld aktiv. Das machen Sie bitte selbst.");
                if (pruefe([u]) is { } f) return f;
                await hand.Druecke(k.Druck);
                break;
            }
        }
        await Task.Delay(320);
        Wach();
        var v = Fremdes.Vorn();
        return Wert.O(("stand", "getan"), ("programm", v?.Name ?? ""), ("titel", Steuern.Kurz(v?.Titel ?? "", 160)));
    }

    private sealed record Treffer(Point Ort, Steuern.Teil? Teil = null);
    /// <summary>Wo die Handlung hingeht. Ein Element wird noch einmal ausgemessen, denn seit dem Foto kann es gewandert sein.</summary>
    private async Task<Treffer> Stelle(Steuern.Ziel z)
    {
        if (blick is not { } b) throw LeoFehler.Fehler("Ich muss erst hinsehen.");
        if (z.Nr == 0) return b.Punkt(z.X, z.Y) is { } o ? new(new((int)Math.Round(o.X), (int)Math.Round(o.Y))) : throw LeoFehler.Fehler("Diese Stelle liegt nicht auf dem Bildschirm.");
        var s = fund.Teile.FirstOrDefault(t => t.Teil.Nr == z.Nr) ?? throw LeoFehler.NichtDa("Dieses Element gibt es nicht mehr.");
        if (s.Teil.Aus) throw LeoFehler.NichtDa($"„{s.Teil.Name}“ ist gerade nicht wählbar.");
        var r = await Task.Run(() => Abtaster.Rahmen(s));
        return r is { B: >= 2, H: >= 2 } ? new(new((int)r.MitteX, (int)r.MitteY), s.Teil) : throw LeoFehler.NichtDa($"„{s.Teil.Name}“ ist nicht mehr zu sehen.");
    }

    private Task<Steuern.Umstand> Lage(Fremdfenster w, Steuern.Teil? ziel)
    {
        // Eine Adresse gehört zum Browserfenster, das zuletzt angesehen wurde.
        var netz = fund.Netz;
        return Task.Run(() => new Steuern.Umstand(w.Kennung, w.Name, w.Kennung == "systemsettings" ? w.Titel + " " + Abtaster.Ueberschrift(w.F) : w.Titel, w.F == Win32.GetForegroundWindow() ? Abtaster.Adresse(netz) : "", Fremdes.Meins(w.F), ziel, Abtaster.Fokus(), Abtaster.Standardknopf(w.F)));
    }
    /// <summary>Was wirklich unter der Stelle liegt, dazu das Element, das gemeint war. Beide müssen erlaubt sein.</summary>
    private async Task<List<Steuern.Umstand>> Unter(Treffer s, Fremdfenster vorn)
    {
        var f = Win32.GetAncestor(Win32.WindowFromPoint(new() { X = s.Ort.X, Y = s.Ort.Y }), Win32.GA_ROOT);
        if (f == 0) return [await Lage(vorn, s.Teil)];
        var p = Fremdes.Von(f);
        if (Rechte(p) is { } r && !Fremdes.Meins(f)) throw LeoFehler.NichtErlaubt(r);
        var t = await Task.Run(() => Abtaster.Unter(s.Ort));
        List<Steuern.Umstand> l = [await Lage(p, t)];
        if (s.Teil is not { } g) return l;
        if (p.Pid != vorn.Pid && t?.Name != g.Name) throw LeoFehler.NichtDa($"„{g.Name}“ ist gerade verdeckt.");
        l.Add(await Lage(vorn, g));
        return l;
    }
    private static Point Mitte(Fremdfenster w)
    {
        var r = Rectangle.Intersect(w.Rahmen, Bildschirm.Schirm(w.F).Bounds);
        if (r.IsEmpty) r = Screen.FromPoint(Cursor.Position).Bounds;
        return new(r.X + r.Width / 2, r.Y + r.Height / 2);
    }

    private sealed class Danach(Action f) : IDisposable { public void Dispose() => f(); }
    /// <summary>Liegt Leo selbst über der Stelle, macht er für diesen Schritt Platz. Sich selbst bedient er nicht.</summary>
    private Danach Weiche(Point p)
    {
        var f = Win32.GetAncestor(Win32.WindowFromPoint(new() { X = p.X, Y = p.Y }), Win32.GA_ROOT);
        if (bildschirm.Eigenes is not { } w || !Fremdes.Meins(f)) return new(static () => { });
        if (f != w.Klein.Handle) { Win32.SetWindowPos(f, 1, 0, 0, 0, 0, Win32.SWP_NOSIZE | Win32.SWP_NOMOVE | Win32.SWP_NOACTIVATE); return new(static () => { }); }
        Win32.ShowWindow(f, Win32.SW_HIDE);
        return new(() => { if (w is { Form: Fenster.Gestalt.Klein, Versteckt: false }) Win32.ShowWindow(f, Win32.SW_SHOWNOACTIVATE); });
    }
}
