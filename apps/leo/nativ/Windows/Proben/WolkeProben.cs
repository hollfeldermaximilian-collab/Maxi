using System.Text;

namespace Leo.Proben;

/// <summary>Das gemeinsame Gedächtnis mit zwei Geräten und einem echten Ordner. Dieselben Fälle wie in <c>WolkeTests.swift</c>.</summary>
public sealed class WolkeProben : IDisposable
{
    private const string wort = "k7mn-p2qr-s9tu-v4wx";
    private readonly string ordner = Path.Combine(Directory.CreateTempSubdirectory("leo-wolke-").FullName, Wolke.Ordnername);
    private double t = 1_798_000_000_000;
    public WolkeProben() => Directory.CreateDirectory(ordner);
    public void Dispose() => Directory.Delete(Path.GetDirectoryName(ordner)!, true);
    private (Ablage A, Wolke W) Geraet(string name, string kennung, string kennwort = wort, Wolke.Merkzettel? zettel = null) { var a = new Ablage(null, () => t); return (a, new(ordner, kennung, name, a, new(kennwort), zettel, () => t)); }
    private void Spaeter(string datei) => File.SetLastWriteTimeUtc(Path.Combine(ordner, datei), DateTime.UnixEpoch.AddMilliseconds(t));

    [Fact] public void ZweiGeraeteWissenDasselbe()
    {
        var (mac, m) = Geraet("MacBook", "aaaaaa"); var (pc, p) = Geraet("PC", "bbbbbb");
        mac.Setze("gedaechtnis", "1", Wert.O(("text", "trinkt morgens Tee")));
        Assert.True(m.Gleiche().Geschrieben); Assert.False(m.Gleiche().Geschrieben);
        t += 5000; pc.Setze("gedaechtnis", "2", Wert.O(("text", "fährt im Mai nach Rom")));
        var l = p.Gleiche();
        Assert.Equal((1, 0, 0, true), (l.Neu, l.Doppelt, l.Fremd, l.Geschrieben)); Assert.Equal([new Wolke.Andere("MacBook", t - 5000)], l.Geraete);
        Assert.Equal(1, m.Gleiche().Neu); Assert.Equal(mac.Lies("gedaechtnis"), pc.Lies("gedaechtnis"));
        // Beide haben jetzt alles. Danach wird es still: keiner schreibt mehr, obwohl beide weiter nachsehen.
        p.Gleiche(); m.Gleiche();
        Assert.False(p.Gleiche().Geschrieben); Assert.False(m.Gleiche().Geschrieben);
        t += 5000; mac.Loesche("gedaechtnis", "2"); m.Gleiche(); Spaeter(m.Eigene); p.Gleiche();
        Assert.Equal(["1"], pc.Lies("gedaechtnis").Select(w => w["id"].Text!));
    }
    [Fact] public void ImOrdnerStehtNichtsLesbares()
    {
        var (a, w) = Geraet("PC", "aaaaaa");
        a.Setze("gedaechtnis", "1", Wert.O(("text", "Geheimnisvolles")));
        w.Gleiche();
        var alles = string.Concat(Directory.GetFiles(ordner).Select(File.ReadAllText));
        Assert.DoesNotContain("Geheim", alles); Assert.DoesNotContain("gedaechtnis\"", alles); Assert.DoesNotContain("PC", alles); Assert.Single(Directory.GetFiles(ordner));
    }
    [Fact] public void FalschesKennwortUndVeraenderteDatei()
    {
        var (a, m) = Geraet("MacBook", "aaaaaa"); var (b, p) = Geraet("PC", "bbbbbb", "aaaa-bbbb-cccc-dddd");
        a.Setze("gedaechtnis", "1", Wert.O(("text", "x"))); m.Gleiche();
        var l = p.Gleiche();
        Assert.Equal((0, 1), (l.Neu, l.Fremd)); Assert.Empty(l.Geraete); Assert.Empty(b.Lies("gedaechtnis"));
        var (c, q) = Geraet("PC", "cccccc");
        var d = File.ReadAllText(Path.Combine(ordner, m.Eigene));
        // Unter fremdem Namen geht die Datei nicht auf.
        File.WriteAllText(Path.Combine(ordner, "gedaechtnis-dddddd.leo"), d);
        File.WriteAllText(Path.Combine(ordner, "gedaechtnis-eeeeee.leo"), "kein JSON");
        Assert.Equal((1, 3), (q.Gleiche() is var r ? r.Neu : 0, r.Fremd)); Assert.Single(c.Lies("gedaechtnis"));
    }
    [Fact] public void OhneOrdnerEinSatzUndNichtsAngelegt()
    {
        var w = new Wolke(Path.Combine(ordner, "weg"), "aaaaaa", "PC", new Ablage(null), new(wort));
        Assert.Equal("nicht_da", Assert.Throws<LeoFehler>(() => w.Gleiche()).Code); Assert.False(Directory.Exists(w.Ordner));
    }
    [Fact] public void NachDemNeustartWirdNichtsUmsonstGeschrieben()
    {
        var (a, w) = Geraet("PC", "aaaaaa");
        a.Setze("aufgaben", "1", Wert.O(("text", "Milch"))); w.Gleiche();
        var n = new Wolke(ordner, "aaaaaa", "PC", a, new(wort), w.Zettel, () => t);
        Assert.False(n.Gleiche().Geschrieben);
        File.Delete(Path.Combine(ordner, n.Eigene)); Assert.True(n.Gleiche().Geschrieben);
    }
    /// <summary>Derselbe Fall steht im Selbsttest der Mac-App: Was dort geschlossen wurde, geht hier auf, und umgekehrt.</summary>
    [Fact] public void SchlossWieAufDemMac()
    {
        var s = new Wolkenschloss(" K7MN p2qr-S9TU-v4wx ");
        var d = s.Zu(Encoding.UTF8.GetBytes("Grüße"), "gedaechtnis-aaaaaa.leo", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
        Assert.Equal(Fest, Encoding.UTF8.GetString(d));
        Assert.Equal("Grüße", Encoding.UTF8.GetString(s.Auf(Encoding.UTF8.GetBytes(Fest), "gedaechtnis-aaaaaa.leo")!));
        Assert.Null(s.Auf(d, "gedaechtnis-bbbbbb.leo")); Assert.Throws<LeoFehler>(() => new Wolkenschloss("kurz"));
    }
    private const string Fest = """{"c":"73gAji8RFHO7OIQgIGwQwKuRbcZsgP4=","n":"AQIDBAUGBwgJCgsM","v":1}""";
    [Theory, InlineData("gedaechtnis-abc123.leo", true), InlineData("gedaechtnis-abc123 (2).leo", false), InlineData("../gedaechtnis-abc123.leo", false), InlineData("gedaechtnis-ABC123.leo", false), InlineData("gedaechtnis-abc123.leo.icloud", false)]
    public void Namen(string name, bool gut) => Assert.Equal(gut, Wolke.IstDatei(name));
    [Fact] public void KennwortUndPlatz()
    {
        Assert.Matches("^[2-9a-hjkmnp-z]{4}(?:-[2-9a-hjkmnp-z]{4}){3}$", Wolke.Kennwort()); Assert.NotEqual(Wolke.Kennwort(), Wolke.Kennwort());
        var p = Wolke.Platz(Path.Combine("a", "iCloudDrive")); Assert.EndsWith(Wolke.Ordnername, p); Assert.Equal(p, Wolke.Platz(p));
    }
}
