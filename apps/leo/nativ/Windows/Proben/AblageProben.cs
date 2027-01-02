namespace Leo.Proben;

/// <summary>Abgleich zweier Geräte. Dieselben Fälle wie in <c>AblageTests.swift</c>.</summary>
public sealed class AblageProben
{
    private double t = 1_798_000_000_000;
    private Ablage Neu(string? ordner = null) => new(ordner, () => t);

    [Fact] public void ZweiGeraeteWerdenGleich()
    {
        using Ablage a = Neu(), b = Neu();
        a.Setze("fakten", "1", Wert.O(("text", "trinkt Tee")));
        t += 1000; b.Setze("fakten", "2", Wert.O(("text", "mag Berge"))); b.Setze("kopplung", "mac", Wert.O(("code", "geheim")));
        Assert.False(b.Gesamt()["kopplung"].IstObjekt);
        Assert.Equal(1, a.Mische(b.Gesamt()).Neu); Assert.Equal(1, b.Mische(a.Gesamt()).Neu);
        Assert.Equal(a.Lies("fakten"), b.Lies("fakten")); Assert.Equal(2, a.Lies("fakten").Count);
        Assert.Equal(0, a.Mische(b.Gesamt()).Neu);
        t += 1000; a.Loesche("fakten", "2");
        Assert.Equal(0, a.Mische(b.Gesamt()).Neu);
        Assert.Equal(1, b.Mische(a.Gesamt()).Neu); Assert.Equal(["1"], b.Lies("fakten").Select(w => w["id"].Text!));
    }
    [Fact] public void BeideGeaendertNichtsGehtVerloren()
    {
        using Ablage a = Neu(), b = Neu();
        a.Setze("notizen", "n", Wert.O(("text", "alt"))); b.Mische(a.Gesamt());
        var seit = t;
        t += 1000; a.Setze("notizen", "n", Wert.O(("text", "vom Mac")));
        t += 1000; b.Setze("notizen", "n", Wert.O(("text", "vom PC")));
        Assert.Equal((1, 1), a.Mische(b.Gesamt(), seit));
        Assert.Equal("vom PC", a.Lies("notizen")[0]["text"].Text); Assert.Equal("vom Mac", a.Lies("ueberholt")[0]["alt"]["text"].Text);
        Assert.Equal(0, b.Mische(a.Gesamt(), seit).Neu);
    }
    [Fact] public void EinFrischesGeraetUeberschreibtKeineEinstellungen()
    {
        using Ablage mac = Neu(), pc = Neu();
        mac.Setze("einst", "haupt", Wert.Lies("""{"name":"Erika","humor":"trocken","interessen":"","freigaben":{"kalender":"immer"}}""").Mit("stand", t));
        t += 9000; pc.Setze("einst", "haupt", Wert.Lies("""{"name":"","humor":"aus","interessen":"Rudern","freigaben":{"mail":"frage"}}""").Mit("stand", t));
        t += 1000; Assert.Equal(1, pc.Mische(mac.Gesamt()).Neu);
        var e = pc.Lies("einst")[0];
        Assert.Equal(("Erika", "trocken", "Rudern", t), (e["name"].Text, e["humor"].Text, e["interessen"].Text, e["stand"].Zahl));
        Assert.Equal(Wert.Lies("""{"mail":"frage"}"""), e["freigaben"]); Assert.Equal("aus", pc.Lies("ueberholt")[0]["alt"]["humor"].Text);
        Assert.Equal(1, mac.Mische(pc.Gesamt(), t - 5000).Neu);
        Assert.Equal("Rudern", mac.Lies("einst")[0]["interessen"].Text); Assert.Equal(Wert.Lies("""{"kalender":"immer"}"""), mac.Lies("einst")[0]["freigaben"]);
        Assert.Equal(0, pc.Mische(mac.Gesamt(), t).Neu);
    }
    [Fact] public void FremdeUhrUndFremderUnsinn()
    {
        using var a = Neu();
        var fremd = Wert.O(("l", Wert.O(("x", Wert.O(("t", 1), ("geaendert", t + 9e9))))), ("../boese", Wert.O(("x", Wert.O(("t", 1))))), ("kopplung", Wert.O(("mac", Wert.O(("code", "fremd"))))), ("m", Wert.O(("y", 5), ("z", Wert.O(("weg", true), ("geaendert", t))))));
        Assert.Equal(1, a.Mische(fremd).Neu);
        Assert.Equal(t, a.Lies("l")[0]["geaendert"].Zahl); Assert.Equal(["l"], a.Namen.Where(n => a.Lies(n).Count > 0));
    }
    [Fact] public void MarkenBleibenUndEineSicherungHoltZurueck()
    {
        var o = Directory.CreateTempSubdirectory("leo-ablage-").FullName;
        try
        {
            using var a = Neu(o);
            a.Setze("l", "x", Wert.O(("t", 1))); a.Loesche("l", "x"); a.Sichere();
            using (var b = Neu(o)) Assert.True(b.Gesamt()["l"]["x"]["weg"].Ja);
            t += Ablage.Haltbar + 2;
            using (var b = Neu(o)) Assert.False(b.Gesamt()["l"]["x"].IstObjekt);
            Assert.Equal(1, a.Uebernimm(Wert.O(("ion", Wert.O(("l", new List<Wert> { Wert.O(("id", "x"), ("t", 1), ("geaendert", 5)) }))))).Eintraege);
            Assert.Equal(t, a.Lies("l")[0]["geaendert"].Zahl);
        }
        finally { Directory.Delete(o, true); }
    }
}
