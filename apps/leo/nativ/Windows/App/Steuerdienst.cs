namespace Leo;

/// <summary>
/// Bedient auf Befehl den Bildschirm: sehen, klicken, ziehen, scrollen, tippen, Tasten, Programm wechseln. Immer eine Handlung auf einmal.
///
/// Jede Übernahme gilt für einen Auftrag. Solange sie läuft, steht ein leuchtender Rahmen um den Schirm, und ein Lichtpunkt zeigt, wohin Leo greift. Bewegt der Nutzer die Maus, klickt oder tippt er,
/// hält Leo im selben Augenblick an und macht erst weiter, wenn anderthalb Sekunden Ruhe war. Mit Escape ist sofort Schluss. Was erlaubt ist, entscheidet <see cref="Steuern.Pruefe"/> an dem, was wirklich unter dem Zeiger liegt.
/// </summary>
internal sealed class Steuerdienst : IDisposable
{
    private const string fehlt = "Bedienen darf ich andere Programme erst, wenn Sie es erlauben. Sagen Sie „Bildschirm übernehmen“ und antworten Sie mit Ja.";
    private readonly Huelle huelle;
    private readonly Bildschirm bildschirm;
    private readonly Freigaben freigaben;
    private readonly Hand hand;
    private readonly Auge auge;
    private readonly System.Windows.Forms.Timer uhr = new() { Interval = 4000 }, puls = new() { Interval = 120 };
    private Uebernahme? lauf;
    private Waechter? waechter;
    private Leuchtrahmen? anzeige;
    private Zeiger? zeiger;
    private IDisposable? verborgen;
    private Tempo tempo = Tempo.Ausgewogen;
    private bool beschaeftigt;

    public Steuerdienst(Huelle h, Bildschirm b, Freigaben f)
    {
        (huelle, bildschirm, freigaben) = (h, b, f);
        auge = new(b);
        hand = new(Wach, () => zeiger, () => tempo);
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
        h.Biete("steuern.vorab", Vorab);
        // Anhalten geht immer, auch ohne Kennung. Mit Kennung trifft es nur die eigene Übernahme und keine, die inzwischen begonnen hat.
        h.Biete("steuern.ende", a => { if (a["sitzung"].Wort is not { } s || lauf is not { } l || l.Id == s) Beende("fertig"); return Wert.Leer; });
        // Niemand mehr da? Dann steht der Rahmen nicht ewig.
        uhr.Tick += (_, _) => { if (lauf?.Laeuft(DateTime.UtcNow) == false) Beende("still"); };
        puls.Tick += (_, _) => Warte();
    }
    public static void ErbitteBedienung(Freigaben f) => f.Erbitte("bedienung", "Darf ich Programme für Sie bedienen?", "Nur wenn Sie es sagen, klicke und tippe ich an Ihrer Stelle. Solange leuchtet ein blauer Rahmen. Nehmen Sie selbst Maus oder Tastatur, halte ich sofort an und warte. Mit Esc ist Schluss. Senden und Löschen bestätigen Sie einzeln, bezahlen kann ich nie.");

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
    private void Wach()
    {
        if (lauf?.Laeuft(DateTime.UtcNow) != true || waechter is not { Aus: false } w) throw new LeoFehler("abgebrochen", "Ich habe angehalten.");
        if (w.Haelt) throw new LeoFehler("pausiert", "Sie sind gerade dran, ich warte.");
    }

    private async Task Beginne()
    {
        Beende("neu");
        Waechter? w = null;
        w = waechter = new(esc => huelle.Hauptfaden(() => { if (waechter == w) Eingegriffen(esc); }));
        lauf = new(Guid.NewGuid().ToString(), DateTime.UtcNow);
        verborgen = bildschirm.Verbirg();
        uhr.Start();
        try { await NachVorn(); } catch { Beende("fehler"); throw; }
    }
    private void Eingegriffen(bool esc)
    {
        if (lauf is null) return;
        if (esc)
        {
            lauf.Halt("nutzer");
            Beende("nutzer");
            huelle.Melde("steuern.halt", Wert.O(("grund", "esc")));
            return;
        }
        lauf.Ruhe(DateTime.UtcNow);
        hand.Vergiss();
        Ruht(true);
        puls.Start();
        huelle.Melde("steuern.pause");
    }
    /// <summary>Er wartet, bis der Nutzer fertig ist. Dauert das lange, ist der Auftrag vorbei, statt später überraschend weiterzugehen.</summary>
    private void Warte()
    {
        if (lauf is null || waechter is not { } w) { puls.Stop(); return; }
        if (w.ZuLang) { Beende("still"); huelle.Melde("steuern.halt", Wert.O(("grund", "still"))); return; }
        if (!w.Weiter()) return;
        puls.Stop();
        lauf.Ruhe(DateTime.UtcNow);
        Ruht(false);
        huelle.Melde("steuern.weiter");
    }
    private void Ruht(bool r) { zeiger?.Ruht(r); anzeige?.Ruht(r); }
    private void Beende(string grund)
    {
        // Erst die Maus zurück, solange der Wächter noch weiß, dass sie Leo gehört.
        if (grund != "nutzer") hand.Zurueck(); else hand.Vergiss();
        lauf?.Halt(grund);
        waechter?.Dispose();
        waechter = null;
        uhr.Stop();
        puls.Stop();
        if (grund == "nutzer") anzeige?.Angehalten(); else anzeige?.Dispose();
        anzeige = null;
        zeiger?.Dispose();
        zeiger = null;
        verborgen?.Dispose();
        verborgen = null;
        if (grund != "neu") auge.Vergiss();
    }
    public void Dispose() { Beende("fertig"); uhr.Dispose(); puls.Dispose(); }

    /// <summary>Liegt Leo selbst vorn, holt er das Programm dahinter zurück. Sonst landete Getipptes in der eigenen Seite.</summary>
    public static async Task<Fremdfenster> NachVorn()
    {
        var f = Win32.GetForegroundWindow();
        if (f != 0 && !Fremdes.Meins(f)) return Fremdes.Von(f);
        var v = Fremdes.Vorn() ?? throw LeoFehler.NichtDa("Es ist gerade kein Programm offen, das ich bedienen könnte.");
        return await Fremdes.NachVorn(v.F) ? v : throw LeoFehler.Fehler($"{v.Name} kam nicht nach vorn.");
    }
    private static string? Rechte(Fremdfenster w) => Win32.Erhoeht(w.Pid) ? $"{(w.Name.Length > 0 ? w.Name : "Dieses Programm")} läuft mit Administratorrechten. Windows lässt mich dort nicht hinein." : null;

    // ---- Sehen

    /// <summary>Der Nutzer spricht noch, aber was er will, steht schon fest. Folgenloses beginnt: ein Programm, das schon läuft, nach vorn holen und seine Liste lesen. Kein Bild, kein Klick.</summary>
    private async Task<Wert> Vorab(Wert a)
    {
        if (lauf is not null || beschaeftigt || freigaben.Stand("bedienung") != "erlaubt") return Wert.O(("voraus", false));
        if (a["programm"].Wort is { } n) try { await huelle.Tu("programm.vorn", Wert.O(("name", n))); } catch (LeoFehler) { }
        if (lauf is not null || Fremdes.Vorn() is not { } p || Rechte(p) is not null) return Wert.O(("voraus", false));
        await auge.Voraus(p);
        return Wert.O(("voraus", true), ("programm", p.Name));
    }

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
        if (anzeige?.Schirm?.DeviceName != s.DeviceName) { anzeige?.Dispose(); anzeige = new(s, bildschirm.Eigenes?.Arbeitet == true ? null : "L.E.O. bedient den Bildschirm. Esc beendet."); }
        zeiger ??= new(Cursor.Position);
        var w = Wert.O(("sitzung", lauf?.Id ?? ""), ("programm", p.Name));
        if (Rechte(p) is { } satz) return w.Mit("gesperrt", satz);
        return await auge.Sieh(p, s, w, mitBild, Auge.Kante(a), a["ganz"].Ja == true, Wach);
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
        // Vorbedingung: Die Handlung gehört zum letzten Blick und zu dem Fenster, das er dabei sah. Drängt sich ein fremder Dialog davor, wird nichts gedrückt.
        if (h is not (Steuern.Handlung.Programm or Steuern.Handlung.Warten) && Steuern.Ueberholt(a["blick"].Zahl, auge.Folge, auge.Fenster == 0 || p.F == auge.Fenster, p.Name) is { } alt) throw LeoFehler.NichtDa(alt);
        var ja = a["ja"].Wort;
        tempo = Tempo.Gesagt(a["tempo"].Wort);
        var sicht = Auge.Sicht(p);
        var vorher = Win32.Graubild(sicht);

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
                // Hat das Programm mehrere Fenster offen, nennt er das gemeinte beim Titel.
                if (a["fenster"].Wort is { } t) await huelle.Tu("programm.vorn", Wert.O(("name", g.Name), ("titel", t)));
                await Task.Delay(250);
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
                var jetzt = await NachVorn();
                if (jetzt.Pid != p.Pid) throw LeoFehler.NichtDa($"Inzwischen liegt {jetzt.Name} vorn.");
                var u = await Lage(jetzt, null);
                if (pruefe([u]) is { } f) return f;
                if (!(await Task.Run(Abtaster.NimmtText) ?? t.Wo is not null)) throw LeoFehler.NichtDa("Dort ist gerade kein Textfeld aktiv.");
                if (t.Ersetzen) await hand.Druecke(new(0, 'a', Zusatz.Strg));
                if (t.Zurueck.Length > 0)
                {
                    // Gelöscht wird nur, was nachweislich vor der Schreibmarke steht.
                    var vor = await Task.Run(() => Abtaster.VorMarke(t.Zurueck.Length + 4)) ?? throw LeoFehler.NichtDa("Ich sehe hier nicht, was vor der Schreibmarke steht. Deshalb lösche ich nichts.");
                    if (!Steuern.StehtDavor(vor, t.Zurueck)) throw LeoFehler.NichtDa("Vor der Schreibmarke steht inzwischen etwas anderes. Deshalb lösche ich nichts.");
                    for (var i = Steuern.Rueckschritte(t.Zurueck); i-- > 0;) await hand.Druecke(new(Tastendruck.Rueck));
                }
                var (soll, halb) = (Steuern.Tippbar(t.Text, u), a["halb"].Ja == true);
                // Der Nutzer griff mitten im Satz ein. Der Rest folgt danach, ohne dass etwas doppelt dasteht.
                try { await hand.Tippe(soll); } catch (LeoFehler e) when (halb && e.Code == "pausiert") { return Wert.O(("stand", "halb"), ("getippt", soll[..hand.Getippt])); }
                if (halb)
                {
                    await Task.Delay(60);
                    var steht = soll.Length == 0 ? null : await Task.Run(() => Abtaster.VorMarke(soll.Length + 4));
                    return steht is null ? Wert.O(("stand", "getan"), ("getippt", soll), ("programm", jetzt.Name)) : Wert.O(("stand", "getan"), ("getippt", soll), ("steht", Steuern.StehtDavor(steht, soll)), ("programm", jetzt.Name));
                }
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
        // Getan ist getan. Greift der Nutzer erst jetzt ein, hört er es beim nächsten Schritt.
        if (h is not Steuern.Handlung.Warten) try { await Auge.Ruhe(sicht, vorher, Wach); } catch (LeoFehler e) when (e.Code == "pausiert") { }
        var v = Fremdes.Vorn();
        return Wert.O(("stand", "getan"), ("programm", v?.Name ?? ""), ("titel", Steuern.Kurz(v?.Titel ?? "", 160)));
    }

    private sealed record Treffer(Point Ort, Steuern.Teil? Teil = null);
    /// <summary>Wo die Handlung hingeht. Ein Element wird noch einmal ausgemessen, denn seit dem Foto kann es gewandert sein.</summary>
    private async Task<Treffer> Stelle(Steuern.Ziel z)
    {
        if (auge.Blick is not { } b) throw LeoFehler.Fehler("Ich muss erst hinsehen.");
        if (z.Nr == 0) return b.Punkt(z.X, z.Y) is { } o ? new(new((int)Math.Round(o.X), (int)Math.Round(o.Y))) : throw LeoFehler.Fehler("Diese Stelle liegt nicht auf dem Bildschirm.");
        var s = auge.Fund.Teile.FirstOrDefault(t => t.Teil.Nr == z.Nr) ?? throw LeoFehler.NichtDa("Dieses Element gibt es nicht mehr.");
        if (s.Teil.Aus) throw LeoFehler.NichtDa($"„{s.Teil.Name}“ ist gerade nicht wählbar.");
        var r = await Task.Run(() => Abtaster.Rahmen(s));
        return r is { B: >= 2, H: >= 2 } ? new(new((int)r.MitteX, (int)r.MitteY), s.Teil) : throw LeoFehler.NichtDa($"„{s.Teil.Name}“ ist nicht mehr zu sehen.");
    }

    private Task<Steuern.Umstand> Lage(Fremdfenster w, Steuern.Teil? ziel)
    {
        // Eine Adresse gehört zum Browserfenster, das zuletzt angesehen wurde.
        var netz = auge.Fund.Netz;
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
