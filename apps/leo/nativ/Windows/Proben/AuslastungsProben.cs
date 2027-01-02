namespace Leo.Proben;

public sealed class AuslastungsProben
{
    [Fact]
    public void KerneAusZweiBlicken()
    {
        Assert.Equal([75.0, 0, 100], Auslastung.Kerne([(0, 0), (50, 100), (10, 10)], [(25, 100), (150, 200), (10, 110)])!);
        Assert.Null(Auslastung.Kerne(null, [(0, 1)]));
        Assert.Null(Auslastung.Kerne([(0, 1)], [(0, 1), (0, 1)]));
        // Steht die Uhr still oder läuft sie zurück, kommt nichts Unmögliches heraus.
        Assert.All(Auslastung.Kerne([(5, 9), (9, 9)], [(5, 9), (3, 20)])!, v => Assert.InRange(v, 0, 100));
    }

    [Fact]
    public void JeSekundeNurWennDerZaehlerVorwaertsLief()
    {
        Assert.Equal(500.0, Auslastung.JeSekunde(1000, 2000, 2));
        Assert.Null(Auslastung.JeSekunde(2000, 1000, 2));
        Assert.Null(Auslastung.JeSekunde(null, 1000, 2));
        Assert.Null(Auslastung.JeSekunde(1, 2, 0));
    }

    [Fact]
    public void HungrigeZaehlenAlsProgrammNichtAlsProzess()
    {
        const long s = 10_000_000;
        List<Vorgang> alt = [new(0, "", 0, 0), new(10, "browser.exe", 5 * s, 100), new(11, "Browser.exe", s, 300), new(20, "spiel.exe", 0, 900), new(30, "alt.exe", 90 * s, 5)];
        List<Vorgang> neu = [new(0, "", 99 * s, 0), new(10, "browser.exe", 6 * s, 100), new(11, "Browser.exe", 2 * s, 300), new(20, "spiel.exe", s, 900), new(30, "neu.exe", 0, 5)];
        var h = Auslastung.Hungrige(alt, neu, 2, 4, 6);
        Assert.Equal(["browser.exe", "spiel.exe", "neu.exe"], h.Select(v => v.Name));
        // Zwei Sekunden auf vier Kernen sind acht Sekunden Rechenzeit; der Browser brauchte davon zwei.
        Assert.Equal([25.0, 12.5, 0], h.Select(v => v.Anteil));
        Assert.Equal((11, 400), (h[0].Pid, h[0].Speicher));
        Assert.Equal(["spiel.exe", "browser.exe"], Auslastung.Grosse(neu, 2).Select(v => v.Name));
        Assert.All(Auslastung.Hungrige(null, neu, 2, 4, 6), v => Assert.Equal(0, v.Anteil));
    }

    [Fact]
    public void GrafikIstDasAmStaerkstenBelasteteWerk()
    {
        var g = Auslastung.Grafik([
            ("pid_100_luid_0x00000000_0x0000C2A1_phys_0_eng_0_engtype_3D", 30), ("pid_200_luid_0x00000000_0x0000C2A1_phys_0_eng_0_engtype_3D", 25),
            ("pid_100_luid_0x00000000_0x0000C2A1_phys_0_eng_5_engtype_VideoDecode", 40), ("pid_100_luid_0x00000001_0x000000FF_phys_0_eng_0_engtype_3D", 180), ("Unsinn", 99), ("pid_1_luid_0x00000000_0x0000C2A1_phys_0_eng_9_engtype_Copy", double.NaN)]);
        Assert.Equal(55, g[0xC2A1]);
        Assert.Equal(100, g[0x1_0000_00FF]);
        Assert.Equal(2, g.Count);
        Assert.Equal(0x1_0000_00FFul, Auslastung.Kennung("luid_0x00000001_0x000000FF_phys_0"));
        Assert.Null(Auslastung.Kennung("_Total"));
    }

    [Theory]
    [InlineData("AMD Ryzen 7 7700X 8-Core Processor             ", "AMD Ryzen 7 7700X")]
    [InlineData("Intel(R) Core(TM) i7-9700K CPU @ 3.60GHz", "Intel Core i7-9700K")]
    [InlineData("NVIDIA GeForce RTX 4070", "NVIDIA GeForce RTX 4070")]
    [InlineData(null, "")]
    public void NamenOhneBeiwerk(string? roh, string soll) => Assert.Equal(soll, Auslastung.Name(roh));

    [Fact]
    public void WetterBringtDieStundenMit()
    {
        var w = Wetter.Wertung(Wert.Lies("""{"current":{"temperature_2m":3.6,"weather_code":3,"time":"2026-12-30T10:00"},"daily":{"time":["2026-12-30"]},"hourly":{"time":["2026-12-30T10:00","2026-12-30T11:00"],"temperature_2m":[3.6,-0.4],"precipitation_probability":[20]}}"""), new("Musterstadt", 50, 10, null));
        Assert.Equal(Wert.Lies("""[{"zeit":"10:00","grad":4,"regen":20},{"zeit":"11:00","grad":0}]"""), w["stunden"]);
        Assert.True(Wetter.Wertung(Wert.Lies("""{"current":{"temperature_2m":1}}"""), new("Musterstadt", 50, 10, null))["stunden"].IstNichts);
    }
}
