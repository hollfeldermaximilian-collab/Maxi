using Xunit;

namespace Leo;

public class RechnerProben
{
    [Fact]
    public void LageZaehltNurFremdes()
    {
        Assert.Equal(new Lage(true, false, false, false, false), Lage.Aus(2, false, false, false));
        Assert.Equal(new Lage(true, true, false, true, false), Lage.Aus(3, false, true, false));
        Assert.Equal(new Lage(false, false, true, false, true), Lage.Aus(4, false, false, true));
        // Leos eigenes großes Fenster bringt ihn nicht zum Schweigen.
        Assert.Equal(new Lage(false, false, false, false, false), Lage.Aus(2, true, false, false));
        foreach (var z in new[] { 1, 5, 6, 7 }) Assert.False(Lage.Aus(z, false, false, false).Vollbild);
        // Unbekanntes bleibt unbekannt.
        var w = Lage.Aus(null, false, null, null).Wert;
        Assert.True(w["vollbild"].IstNichts && w["mikrofon"].IstNichts);
        Assert.True(Lage.Aus(3, false, true, false).Wert["spiel"].Ja);
        // Steckt das Netzteil ein, ist das eine neue Lage.
        Assert.NotEqual(Lage.Aus(1, false, false, false) with { Akku = true }, Lage.Aus(1, false, false, false) with { Akku = false });
    }

    [Fact]
    public void AnordnungPasstAufJedenBildschirm()
    {
        Feld links = new(0, 0, 1500, 900), rechts = new(1500, 0, 2560, 1400), f = new(1700, 140, 1280, 700);
        var a = Anordnung.Anteil(f, rechts);
        Assert.Equal(new Feld(.0781, .1, .5, .5), a);
        Assert.Equal(f, Anordnung.Rahmen(a, rechts));
        // Auf dem kleineren Bildschirm bleibt alles sichtbar.
        foreach (var x in new[] { a, new(.9, .9, .8, .8), new(-.5, -1, .01, 2) })
        {
            var r = Anordnung.Rahmen(x, links);
            Assert.True(r.X >= links.X && r.Y >= links.Y && r.Rechts <= links.Rechts && r.Unten <= links.Unten && r.B >= 200 && r.H >= 120, r.ToString());
        }
        Assert.Equal(1, Anordnung.Schirm(new(1400, 100, 800, 600), [links, rechts]));
        Assert.Equal(0, Anordnung.Schirm(new(-900, 100, 300, 300), [links, rechts]));
        Assert.Equal([1, 0, 1], [Anordnung.Gibt(3, 2), Anordnung.Gibt(-1, 2), Anordnung.Gibt(1, 2)]);
        var e = Anordnung.Eintrag.Lies(Wert.O(("programm", "eins"), ("nr", 1), ("schirm", 1), ("x", 0), ("y", 0), ("b", .5), ("h", 1)));
        Assert.Equal(("eins", 1, 1, "normal", new Feld(0, 0, .5, 1)), (e.Programm, e.Nr, e.Schirm, e.Wie, e.Anteil));
        Assert.Equal(0, Anordnung.Eintrag.Lies(Wert.O(("programm", "eins"), ("wie", "gross"))).Nr);
        foreach (var w in new[] { Wert.O(("programm", "a")), Wert.O(("wie", "gross")), Wert.O(("programm", "a"), ("wie", "schräg")), Wert.O(("programm", "a"), ("x", 0), ("y", 0), ("b", 9), ("h", 1)) })
            Assert.Throws<LeoFehler>(() => Anordnung.Eintrag.Lies(w));
    }

    private static string Bau(string wurzel, params (string Pfad, string Inhalt)[] dateien)
    {
        foreach (var (p, i) in dateien) { var d = Path.Combine(wurzel, p); Directory.CreateDirectory(Path.GetDirectoryName(d)!); File.WriteAllText(d, i); }
        return wurzel;
    }

    [Fact]
    public void SpielstaendeFindenSichernUndZurueckholen()
    {
        var o = Directory.CreateTempSubdirectory("stand").FullName;
        try
        {
            Bau(o, ("Eigene/Studio/Wildwald/Saves/eins.dat", "Stufe 3"), ("Eigene/Studio/Wildwald/Saves/bilder/a.png", "x"), ("Eigene/Studio/Wildwald/grafik.ini", "hoch"), ("Eigene/Wild/anderes.sav", "n"),
                ("Daten/Wildwald/Cache/gross.bin", new string('c', 5000)), ("Daten/Sternfahrt/lauf.sav", "Mond"), ("Daten/Notizen/plan.txt", "geheim"), ("Steam/userdata/77/4711/remote/wolke.dat", "auch"), ("Steam/userdata/77/9/remote/fremd.dat", "fremd"));
            List<Spielstand.Ort> w = [new(Path.Combine(o, "Eigene"), "Meine Spiele"), new(Path.Combine(o, "Daten"), "Programmdaten", false)];
            string ziel = Path.Combine(o, "Daten", Spielstand.Haus), stand = Path.Combine(o, "Eigene", "Studio", "Wildwald", "Saves");
            var orte = Spielstand.Suche("Wildwald™: Ferne Pfade - Deluxe Edition", "4711", w, Path.Combine(o, "Steam"), "");
            // Nur der Ordner mit den Ständen und die Wolke dieses Spiels, weder Einstellungen noch Zwischenspeicher noch Fremdes.
            Assert.Equal([stand, Path.Combine(o, "Steam", "userdata", "77", "4711", "remote")], orte.Select(x => x.Pfad));
            Assert.Equal([Path.Combine(o, "Daten", "Sternfahrt")], Spielstand.Suche("Sternfahrt", null, w, null, "").Select(x => x.Pfad));
            Assert.Empty(Spielstand.Suche("Notizen", null, w, null, "").Concat(Spielstand.Suche("Unbekannt", "1", w, Path.Combine(o, "Steam"), "")));

            var t = new DateTime(2026, 12, 31, 15, 4, 0);
            var k = Spielstand.Sichere(ziel, "Wildwald: Ferne Pfade", orte, t);
            Assert.Equal((3, "2026-12-31 15.04.00", "nutzer"), (k.Zahl, k.Kennung, k.Von));
            Assert.False(Spielstand.Gleich(k, Spielstand.Miss(orte)));
            Assert.Equal(orte, Spielstand.Suche("Wildwald: Ferne Pfade", "4711", w, Path.Combine(o, "Steam"), ""));
            File.WriteAllText(Path.Combine(stand, "eins.dat"), "verloren"); File.WriteAllText(Path.Combine(stand, "zwei.dat"), "neu");
            Assert.Throws<LeoFehler>(() => Spielstand.HolZurueck(k, p => p == stand));
            Assert.Equal("verloren", File.ReadAllText(Path.Combine(stand, "eins.dat")));
            var gelesen = Assert.Single(Spielstand.Liste(ziel, "Wildwald: Ferne Pfade"));
            Assert.Equal(3, Spielstand.HolZurueck(gelesen, p => orte.Any(x => x.Pfad == p)));
            Assert.Equal("Stufe 3", File.ReadAllText(Path.Combine(stand, "eins.dat")));
            Assert.False(File.Exists(Path.Combine(stand, "zwei.dat")));
            Assert.Empty(Directory.GetDirectories(Path.GetDirectoryName(stand)!, "*.leo-*"));

            // Selbst angelegte räumt er auf, die des Nutzers nie.
            for (var i = 1; i < 8; i++) Spielstand.Sichere(ziel, "Wildwald: Ferne Pfade", orte, t.AddHours(i), "selbst");
            Spielstand.Raeume(ziel, "Wildwald: Ferne Pfade");
            var l = Spielstand.Liste(ziel, "Wildwald: Ferne Pfade");
            Assert.Equal((6, 5, "2026-12-31 15.04.00"), (l.Count, l.Count(x => x.Von == "selbst"), l[^1].Kennung));
            // Fehlt in der Sicherung etwas, wird nichts angefasst.
            File.Delete(Directory.GetFiles(l[0].Ordner, "eins.dat", SearchOption.AllDirectories)[0]);
            Assert.Contains("nicht mehr vollständig", Assert.Throws<LeoFehler>(() => Spielstand.HolZurueck(l[0], _ => true)).Message);
        }
        finally { Directory.Delete(o, true); }
    }
}
