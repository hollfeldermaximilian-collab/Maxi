namespace Leo.Proben;

public sealed class HintergrundProben
{
    private static Bildflaeche S(string n, double x, double y, double b, double h, bool haupt = false, double mal = 1) => new(n, new(x, y, b, h), new(x, y, b, h - 48), haupt, mal);
    private static readonly DateTime t0 = new(2030, 1, 1, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void ReiheVonLinksNachRechtsDannVonObenNachUnten()
    {
        // Hochkant links vom Hauptbildschirm, einer darüber, einer rechts, der Hauptbildschirm zusätzlich gespiegelt.
        var l = Wand.Ordne([S("haupt", 0, 0, 2560, 1440, true, 1.5), S("rechts", 2560, 200, 1920, 1080), S("oben", 0, -1080, 1920, 1080), S("hochkant", -1080, -300, 1080, 1920), S("spiegel", 0, 0, 2560, 1440), S("aus", 9, 9, 0, 0)]);
        Assert.Equal(["hochkant", "oben", "haupt", "rechts"], l.Select(p => p.Schirm.Name));
        Assert.Equal(["?hintergrund=0&von=4", "?hintergrund=1&von=4", "?hintergrund=2&von=4", "?hintergrund=3&von=4"], l.Select(p => p.Frage));
        Assert.Equal(Wert.Lies("""{"nr":2,"name":"Bildschirm 3","breite":2560,"hoehe":1440,"haupt":true}"""), l[2].Stand);
        Assert.Empty(Wand.Ordne([]));
    }

    [Fact]
    public void GenauEinerIstDerHauptbildschirm()
    {
        static int[] haupt(params Bildflaeche[] s) => [.. Wand.Ordne(s).Where(p => p.Schirm.Haupt).Select(p => p.Nr)];
        Bildflaeche a = S("a", 0, 0, 1920, 1080, true), b = S("b", 1920, 0, 2560, 1440), c = S("c", -1920, 0, 1920, 1080);
        Assert.Equal([0], haupt(a, b));
        Assert.Equal([1], haupt(a with { Haupt = false }, b with { Haupt = true }));
        // L.E.O. steht links, gleich welchen Windows zum Hauptbildschirm macht. Deshalb muss sich dann auch nichts neu aufbauen.
        Assert.Equal(Wand.Ordne([a, b]).Select(p => p.Frage), Wand.Ordne([a with { Haupt = false }, b with { Haupt = true }]).Select(p => p.Frage));
        Assert.Equal(["c", "a", "b"], Wand.Ordne([a, b, c]).Select(p => p.Schirm.Name));
        // Der Hauptbildschirm wird abgezogen, und Windows hat noch keinen neuen genannt.
        Assert.Equal([0], haupt(b));
        Assert.Equal([1], haupt(a with { Haupt = false }, b, c));
        Assert.Equal([1], haupt(c, a, b));
        // Gespiegelt: Der Hauptbildschirm bleibt übrig, auch wenn der andere zuerst genannt wird. Zwei gemeldete zählen als einer.
        Assert.Equal([0], haupt(S("spiegel", 0, 0, 1920, 1080), a));
        Assert.Single(haupt(a, b with { Haupt = true }));
    }

    [Fact]
    public void StelleRandUndSymboleInDenMassenDerSeite()
    {
        var p = Wand.Ordne([S("haupt", 0, 0, 1920, 1080, true, 1.25), S("rechts", 1920, 0, 2560, 1440, mal: 1.5)]);
        Assert.Equal((768, 432), p[0].Dort(960, 540));
        Assert.Equal((20, 40), p[1].Dort(1950, 60));
        Assert.Equal(Wert.Lies("""{"l":0,"o":0,"r":0,"u":38}"""), p[0].Rand);
        List<Feld> symbole = [new(10, 10, 100, 125), new(1950, 60, 90, 120), new(-400, 10, 90, 90), new(5, 5, 0, 0)];
        Assert.Equal(Wert.Lies("[[8,8,80,100]]"), p[0].Symbole(symbole));
        Assert.Equal(Wert.Lies("[[20,40,60,80]]"), p[1].Symbole(symbole));
    }

    [Fact]
    public void AnzeigenRueckenErstNachZweiGleichenBlicken()
    {
        Feld papierkorb = new(10, 10, 100, 125), ordner = new(10, 140, 100, 125);
        var l = new Ausweichlage();
        Assert.Equal([papierkorb, ordner], l.Sieh([ordner, papierkorb])!);
        Assert.Null(l.Sieh([papierkorb, ordner]));
        // Der Explorer antwortet einmal nicht: Nichts rückt.
        Assert.Null(l.Sieh([]));
        Assert.True(l.Unsicher);
        Assert.Null(l.Sieh([papierkorb, ordner]));
        Assert.False(l.Unsicher);
        // Zweimal verschiedenes zählt auch nicht, zweimal dasselbe schon.
        Assert.Null(l.Sieh([]));
        Assert.Null(l.Sieh([ordner]));
        Assert.Equal([ordner], l.Sieh([ordner])!);
        Assert.Null(l.Sieh([ordner with { X = 13 }]));
        Assert.False(l.Unsicher);
        // Ein leerer Schreibtisch ist auch eine Lage.
        var leer = new Ausweichlage();
        Assert.Empty(leer.Sieh([])!);
        Assert.Null(leer.Sieh([]));
    }

    [Fact]
    public void NurEinKlickAufFreiemSchreibtischZaehlt()
    {
        var k = new Wandklick();
        bool klick(double x, double y, double dauer, bool unten = true, bool oben = true) { k.Runter(100, 100, unten, t0); return k.Hoch(x, y, oben, t0.AddSeconds(dauer)); }
        Assert.True(klick(103, 98, .1));
        Assert.False(klick(140, 100, .1)); // ein Auswahlrahmen
        Assert.False(klick(100, 100, 1.5)); // lange gehalten
        Assert.False(klick(100, 100, .1, unten: false)); // auf einem Fenster begonnen
        Assert.False(klick(100, 100, .1, oben: false)); // auf einem Fenster beendet
        Assert.False(k.Hoch(100, 100, true, t0)); // losgelassen, ohne hier gedrückt zu haben
    }

    [Fact]
    public void GemessenWirdNurWasJemandSieht()
    {
        var musik = Bedarf.Aus(Wert.Lies("""{"musik":true,"klang":true,"maus":true}"""));
        Assert.Equal(new(false, true, true, true), musik);
        Assert.Equal(new(true, true, true, true), musik.Und(new(true, false, false, false)));
        Assert.Equal(Bedarf.Nichts, Bedarf.Aus(Wert.Leer));
        var r = new Wandruhe();
        bool sieht(Verdeckung v, double s, bool weg = false, bool spar = false) { r.Pruefe(v, weg, spar, t0.AddSeconds(s)); return r.Sichtbar; }
        Assert.True(sieht(Verdeckung.Frei, 0));
        Assert.True(sieht(Verdeckung.Frei, 1, spar: true)); // sparsam steht das Bild, die Werte stimmen trotzdem
        Assert.False(sieht(Verdeckung.Frei, 2, weg: true));
        sieht(Verdeckung.Arbeitsflaeche, 3);
        Assert.False(sieht(Verdeckung.Arbeitsflaeche, 4));
        Assert.True(sieht(Verdeckung.Frei, 4.1));
    }

    [Fact]
    public void DasStartbildVersperrtDenPcNie()
    {
        Startuhr u = new(t0);
        Assert.Null(u.Schluss(t0.AddSeconds(7.9)));
        Assert.Contains("lädt nicht", u.Schluss(t0.AddSeconds(8.1)));
        u.Lebenszeichen(t0.AddSeconds(5));
        u.Lebenszeichen(t0.AddSeconds(9)); // zählt nur beim ersten Mal
        Assert.Null(u.Schluss(t0.AddSeconds(10.9)));
        Assert.Contains("beginnt nicht", u.Schluss(t0.AddSeconds(11.1)));
        u.Intro(t0.AddSeconds(7));
        Assert.Null(u.Schluss(t0.AddSeconds(32.9)));
        Assert.Contains("nicht zum Ende", u.Schluss(t0.AddSeconds(33.1)));
        Startuhr spaet = new(t0);
        spaet.Intro(t0.AddSeconds(13));
        Assert.Contains("zu lange", spaet.Schluss(t0.AddSeconds(36.1)));
    }

    [Fact]
    public void LageImTraegerAuchBeiNegativenKoordinaten()
    {
        Feld traeger = new(-1080, -1080, 5560, 2700);
        Assert.Equal(new(0, 780, 1080, 1920), Wand.Darin(new(-1080, -300, 1080, 1920), traeger));
        Assert.Equal(new(1080, 1080, 2560, 1440), Wand.Darin(new(0, 0, 2560, 1440), traeger));
        Assert.Equal(new(5, 6, 7, 8), Wand.Darin(new(5, 6, 7, 8), default));
    }

    [Fact]
    public void VerdecktNurWasDenBildschirmFuellt()
    {
        var s = S("links", -1920, 0, 1920, 1080);
        Assert.Equal(Verdeckung.Frei, Wand.Verdeckt(s, []));
        Assert.Equal(Verdeckung.Ganz, Wand.Verdeckt(s, [new(-1920, 0, 1920, 1080)]));
        Assert.Equal(Verdeckung.Arbeitsflaeche, Wand.Verdeckt(s, [new(-1900, 20, 300, 200), new(-1920, 0, 1920, 1032)]));
        // Ein Rahmen, der einen Punkt fehlt, und ein Fenster über beide Bildschirme
        Assert.Equal(Verdeckung.Ganz, Wand.Verdeckt(s, [new(-1919, 0, 1919, 1079)]));
        Assert.Equal(Verdeckung.Ganz, Wand.Verdeckt(s, [new(-1920, 0, 3840, 1080)]));
        // Zwei halbe Fenster, ein Vollbild nebenan und eines, das ein Stück offen lässt
        Assert.Equal(Verdeckung.Frei, Wand.Verdeckt(s, [new(-1920, 0, 960, 1032), new(-960, 0, 960, 1032), new(0, 0, 1920, 1080), new(-1920, 0, 1800, 1080)]));
        // Taskleiste blendet sich aus: maximiert ist dann dasselbe wie Vollbild
        Assert.Equal(Verdeckung.Ganz, Wand.Verdeckt(s with { Frei = s.Ganz }, [new(-1920, 0, 1920, 1080)]));
    }

    [Fact]
    public void RuhtErstNachEinemAugenblickUndWachtSofortAuf()
    {
        var r = new Wandruhe();
        (bool, bool) p(Verdeckung v, double s, bool weg = false, bool spar = false) => r.Pruefe(v, weg, spar, t0.AddSeconds(s));
        Assert.Equal((false, false), p(Verdeckung.Frei, 0));
        Assert.Equal((false, false), p(Verdeckung.Ganz, 1));
        Assert.Equal((false, false), p(Verdeckung.Ganz, 1.5));
        Assert.Equal((true, true), p(Verdeckung.Ganz, 2));
        Assert.Equal((false, false), p(Verdeckung.Frei, 2.1));
        // Ein kurzer Wechsel zählt nicht, die Zeit beginnt neu.
        p(Verdeckung.Arbeitsflaeche, 3); p(Verdeckung.Frei, 3.4);
        Assert.Equal((false, false), p(Verdeckung.Arbeitsflaeche, 4));
        Assert.Equal((true, false), p(Verdeckung.Arbeitsflaeche, 5));
        Assert.Equal((true, false), p(Verdeckung.Ganz, 5.1));
        Assert.Equal((true, true), p(Verdeckung.Ganz, 6));
        Assert.Equal((true, false), p(Verdeckung.Arbeitsflaeche, 6.1));
        // Gesperrt: gleich ganz. Sparmodus: Das Bild bleibt stehen, es ist ja zu sehen.
        Assert.Equal((true, true), p(Verdeckung.Frei, 7, weg: true));
        Assert.Equal((true, false), p(Verdeckung.Frei, 8, spar: true));
        Assert.Equal((false, false), p(Verdeckung.Frei, 9));
    }

    [Fact]
    public void VerpasstesKommtJeArtEinmalNach()
    {
        var v = new Verpasst();
        foreach (var j in new[] { """{"pegel":0.1}""", """{"motiv":[1,2]}""", """{"pegel":0.7}""", """{"art":"motiv","wert":"seide"}""", """{"art":"zustand","wert":"denkt"}""", """{"art":"motiv","wert":"erde"}""" }) v.Merke(Wert.Lies(j));
        Assert.Equal(["""{"motiv":[1,2]}""", """{"pegel":0.7}""", """{"art":"zustand","wert":"denkt"}""", """{"art":"motiv","wert":"erde"}"""], v.Alle.Select(w => w.Json()));
        Assert.Equal(4, v.Nimm().Count);
        Assert.Empty(v.Nimm());
        for (var i = 0; i < 60; i++) v.Merke(Wert.O(("f" + i, i)));
        Assert.Equal(40, v.Alle.Count);
    }

    [Fact]
    public void EreignisseWartenAufDieSeiteAuchWennSieNieRuft()
    {
        var h = new Huelle("windows");
        List<string> gesendet = [];
        var b = new Bruecke(h, gesendet.Add);
        h.Melde("hintergrund.ruhe", Wert.O(("ruhe", true)));
        Assert.Empty(gesendet);
        b.Lebe();
        Assert.True(SpinWait.SpinUntil(() => gesendet.Count == 1, 2000));
        h.Melde("hintergrund.ruhe", Wert.O(("ruhe", false)));
        Assert.Equal(["""["hintergrund.ruhe",{"ruhe":true}]""", """["hintergrund.ruhe",{"ruhe":false}]"""], gesendet);
    }
}
