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
        Assert.Equal(["?hintergrund=0&von=4&haupt=0", "?hintergrund=1&von=4&haupt=0", "?hintergrund=2&von=4&haupt=1", "?hintergrund=3&von=4&haupt=0"], l.Select(p => p.Frage));
        Assert.Equal(Wert.Lies("""{"nr":2,"name":"Bildschirm 3","breite":2560,"hoehe":1440,"haupt":true}"""), l[2].Stand);
        Assert.Empty(Wand.Ordne([]));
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
        foreach (var j in new[] { """{"pegel":0.1}""", """{"motiv":[1,2]}""", """{"pegel":0.7}""", """{"art":"ansicht","wert":"blau"}""", """{"art":"zustand","wert":"denkt"}""", """{"art":"ansicht","wert":"weiss"}""" }) v.Merke(Wert.Lies(j));
        Assert.Equal(["""{"motiv":[1,2]}""", """{"pegel":0.7}""", """{"art":"zustand","wert":"denkt"}""", """{"art":"ansicht","wert":"weiss"}"""], v.Alle.Select(w => w.Json()));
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
