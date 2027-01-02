using Xunit;

namespace Leo.Proben;

/// <summary>Dieselben Fälle wie <c>ZeigenTests.swift</c>.</summary>
public class ZeigenProben
{
    private static readonly Feld schirm = new(0, 0, 1440, 900);
    private static bool Drin(Feld a, Feld b) => a.X >= b.X - .6 && a.Y >= b.Y - .6 && a.Rechts <= b.Rechts + .6 && a.Unten <= b.Unten + .6;
    private static bool Ueber(Feld a, Feld b) => a.X < b.Rechts && b.X < a.Rechts && a.Y < b.Unten && b.Y < a.Unten;

    [Fact] public void RundOderEckig()
    {
        Assert.True(Zeigen.Lege(new(700, 400, 24, 24), schirm, 200, 40).Rund);
        Assert.False(Zeigen.Lege(new(600, 400, 220, 32), schirm, 200, 40).Rund);
        Assert.True(Zeigen.Lege(new(600, 400, 220, 32), schirm, 200, 40, 1, "kreis").Rund);
        Assert.False(Zeigen.Lege(new(700, 400, 24, 24), schirm, 200, 40, 1, "rahmen").Rund);
        var z = Zeigen.Lege(new(600, 400, 220, 32), schirm, 200, 40);
        Assert.Equal(new Feld(593, 393, 234, 46), z.Ring);
        Assert.Equal(44, Zeigen.Lege(new(700, 400, 10, 10), schirm, 0, 0).Ring.B);
    }

    [Fact] public void NotizVerdecktNieDasZiel()
    {
        // Überall auf zwei Bildschirmen, auch links neben dem ersten und bei doppelter Auflösung.
        foreach (var (s, m) in new[] { (schirm, 1.0), (new Feld(-1920, 0, 1920, 1080), 1.0), (new Feld(0, 0, 3840, 2160), 2.0) })
            for (double fx = 0; fx <= 1; fx += .125)
                for (double fy = 0; fy <= 1; fy += .125)
                    foreach (var (b, h) in new[] { (18.0, 18.0), (120.0, 28.0), (320.0, 44.0), (30.0, 300.0) })
                    {
                        var ziel = new Feld(s.X + fx * (s.B - b * m), s.Y + fy * (s.H - h * m), b * m, h * m);
                        var z = Zeigen.Lege(ziel, s, 240 * m, 60 * m, m);
                        Assert.True(z.Pfeil, "ohne Pfeil: " + ziel);
                        Assert.True(Drin(z.Notiz, s), "Notiz draußen: " + ziel);
                        Assert.False(Ueber(z.Notiz, z.Ring), "Notiz auf dem Ziel: " + ziel);
                        Assert.False(Ueber(z.Kreuz, ziel), "X auf dem Ziel: " + ziel + " " + z.Kreuz);
                        Assert.True(Drin(z.Kreuz, s) && Drin(z.Flaeche, s), "außerhalb: " + ziel);
                        // Der Pfeil endet am Ring, nicht darin und nicht weit davor.
                        double lx = Math.Clamp(z.Nach.X, z.Ring.X, z.Ring.Rechts) - z.Nach.X, ly = Math.Clamp(z.Nach.Y, z.Ring.Y, z.Ring.Unten) - z.Nach.Y;
                        Assert.InRange(Math.Sqrt(lx * lx + ly * ly), 0, 7 * m);
                    }
    }

    [Fact] public void EinZielSoGrossWieDerBildschirm()
    {
        var z = Zeigen.Lege(new(10, 10, 1420, 880), schirm, 240, 60);
        Assert.False(z.Pfeil);
        Assert.True(Drin(z.Notiz, schirm) && Drin(z.Ring, schirm));
    }

    [Fact] public void OhneNotizNurDerRing()
    {
        var z = Zeigen.Lege(new(700, 400, 30, 30), schirm, 0, 0);
        Assert.False(z.Pfeil);
        Assert.False(Ueber(z.Kreuz, new(700, 400, 30, 30)));
        Assert.True(Zeigen.Darauf(z, 715, 415));
        Assert.False(Zeigen.Darauf(z, 300, 300));
        Assert.True(Zeigen.Trifft(z, 715, 415));
        Assert.False(Zeigen.Trifft(z, 760, 415));
    }

    [Fact] public void NachziehenOderWeg()
    {
        var a = new Feld(100, 100, 80, 24);
        Assert.Equal(Zeigen.Folge.Bleibt, Zeigen.Danach(a, a));
        Assert.Equal(Zeigen.Folge.Nachziehen, Zeigen.Danach(a, a with { Y = 300 }));
        Assert.Equal(Zeigen.Folge.Weg, Zeigen.Danach(a, default));
        Assert.Equal(Zeigen.Folge.Weg, Zeigen.Danach(a, a with { B = 400 }));
    }

    [Fact] public void Farben()
    {
        Assert.Equal(((byte)0x72, (byte)0xd0, (byte)0xff), Zeigen.Farbe("#72d0ff"));
        foreach (var t in new[] { null, "", "gelb", "#12", "#zzzzzz", "72d0ff0" }) Assert.Null(Zeigen.Farbe(t));
    }

    [Fact] public void TempoDesZeigers()
    {
        Assert.Equal(Tempo.Ausgewogen, Tempo.Gesagt(null));
        Assert.Equal(Tempo.Ausgewogen, Tempo.Gesagt("sofort"));
        Assert.Equal(Tempo.Bedaechtig, Tempo.Gesagt("bedächtig"));
        Assert.Equal(0, Tempo.Schnell.Dauer(1));
        foreach (var w in new[] { 40.0, 300, 900, 3000 }) Assert.True(Tempo.Schnell.Dauer(w) < Tempo.Ausgewogen.Dauer(w) && Tempo.Ausgewogen.Dauer(w) < Tempo.Bedaechtig.Dauer(w));
        Assert.True(Tempo.Ausgewogen.Dauer(100) < Tempo.Ausgewogen.Dauer(1000));
        Assert.Equal(0, Tempo.Bahn(0));
        Assert.Equal(1, Tempo.Bahn(1), 9);
        Assert.Equal(.5, Tempo.Bahn(.5), 9);
    }

    [Fact] public void InnehaltenUndWeitermachen()
    {
        var i = new Innehalten(0);
        // Schonzeit nach dem Befehl, dann zählt ein echtes Stück Weg
        Assert.Equal(Innehalten.Ruf.Nichts, i.Taste(false, .3));
        Assert.Equal(Innehalten.Ruf.Nichts, i.Maus(3, 2, 1));
        Assert.Equal(Innehalten.Ruf.Anhalten, i.Maus(20, 0, 1.1));
        Assert.True(i.Haelt);
        Assert.False(i.Weiter(2));
        Assert.Equal(Innehalten.Ruf.Nichts, i.Taste(false, 2.2));       // tippt noch: Die Zeit beginnt von vorn
        Assert.False(i.Weiter(3.6));
        i.Ruehrt(3.65);
        Assert.False(i.Weiter(5));
        Assert.True(i.Weiter(5.2));
        Assert.False(i.Haelt);
        Assert.False(i.Weiter(9));
        // Gleich danach gilt jeder Eingriff wieder sofort
        Assert.Equal(Innehalten.Ruf.Anhalten, i.Taste(false, 5.3));
        // Escape beendet, auch mitten in der Pause und in der Schonzeit
        Assert.Equal(Innehalten.Ruf.Ende, i.Taste(true, 5.4));
        Assert.Equal(Innehalten.Ruf.Ende, new Innehalten(0).Taste(true, .1));
        Assert.False(i.ZuLang(100));
        Assert.True(i.ZuLang(126));
    }

    [Fact] public void WannDasFensterSteht()
    {
        byte[] a = new byte[64], b = [.. Enumerable.Repeat((byte)90, 64)], marke = new byte[64];
        marke[7] = marke[8] = 200;
        var m = new Ruhemesser(a);
        // Es tut sich nichts, nur die Schreibmarke blinkt
        Assert.False(m.Steht(a, 60));
        Assert.False(m.Steht(marke, 200));
        Assert.True(m.Steht(a, 330));
        // Es bewegt sich: erst zwei gleiche Bilder danach
        m = new(a);
        Assert.False(m.Steht(a, 60));
        Assert.False(m.Steht(b, 100));
        Assert.False(m.Steht(b, 150));
        Assert.True(m.Steht(b, 200));
        // Ein Film kommt nie zur Ruhe
        m = new(a);
        for (var t = 50; t < 1200; t += 50) Assert.False(m.Steht(t % 100 == 0 ? a : b, t));
        Assert.True(m.Steht(b, 1200));
    }

    [Fact] public void ArbeitsformObenInDerMitte()
    {
        var f = new Feld(-1920, 30, 1920, 1000);
        var m = Arbeitsform.Lage(Arbeitsform.Gemerkt(null), f);
        Assert.Equal((-960, 40), (m.MitteX, m.Y));
        Assert.Equal(-1910, Arbeitsform.Lage("links", f).X);
        Assert.Equal(-10, Arbeitsform.Lage("rechts", f).Rechts);
        Assert.Equal("links", Arbeitsform.Naechste(m with { X = -1700, Y = 400 }, f));
        Assert.Equal("rechts", Arbeitsform.Naechste(m with { X = -600 }, f));
        Assert.Equal("mitte", Arbeitsform.Naechste(m with { X = m.X + 90 }, f));
        Assert.Equal("mitte", Arbeitsform.Gemerkt("unten"));
        Assert.True(Arbeitsform.Lage("mitte", new(0, 0, 300, 400)).B <= 280);
    }
}
