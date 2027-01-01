namespace Leo.Proben;

public class EckeProben
{
    private static readonly Feld schirm = new(0, 0, 1536, 816), zweiter = new(-1920, 200, 1920, 1040);
    private static bool Enthaelt(Feld f, Feld r) => r.X >= f.X - 1 && r.Y >= f.Y - 1 && r.Rechts <= f.Rechts + 1 && r.Unten <= f.Unten + 1;

    [Fact] public void PlatzGehtAufJedenBildschirm()
    {
        foreach (var e in Platz.Ecken) foreach (var f in new[] { schirm, zweiter }) { var r = new Platz(e).Rahmen(132, 132, f); Assert.True(Enthaelt(f, r), e); Assert.Equal(new Platz(e), Platz.Von(r, f)); }
        Assert.Equal(new Feld(1536 - 18 - 132, 816 - 18 - 132, 132, 132), new Platz().Rahmen(132, 132, schirm));
        // Hingelegt auf dem einen, gleicher Abstand auf dem anderen.
        var p = Platz.Von(new(1200, 400, 132, 132), schirm);
        Assert.Equal(Platz.UntenRechts, p.Ecke);
        Assert.Equal(new Feld(-1536 + 1200, 200 + 1040 - 284 - 132, 132, 132), p.Rahmen(132, 132, zweiter));
        Assert.Equal(p, Platz.Gemerkt(p.Merken)); Assert.Null(Platz.Gemerkt("1200.0|88.0")); Assert.Null(Platz.Gemerkt(null));
        Assert.True(Enthaelt(schirm, new Platz(Platz.ObenLinks, 5000, -900).Rahmen(132, 132, schirm)));
    }
    [Theory]
    [InlineData("unten rechts", Platz.UntenRechts)][InlineData("rechts oben", Platz.ObenRechts)][InlineData("nach oben links", Platz.ObenLinks)][InlineData("links", Platz.UntenLinks)][InlineData("oben", Platz.ObenRechts)]
    [InlineData("", null)][InlineData("irgendwo", null)][InlineData("links rechts", null)][InlineData("oben unten", null)]
    public void EckeGesagt(string t, string? e) => Assert.Equal(e, Platz.Gesagt(t));

    [Fact] public void KernBleibtStehen()
    {
        foreach (var f in new[] { schirm, zweiter }) foreach (var e in Platz.Ecken)
        {
            foreach (var k in new[] { Kleinform.Besuch(new(e), f), new Platz(e).Rahmen(132, 132, f) })
            {
                Kleinform a = new(k, false, f), b = new(k, true, f);
                Assert.Equal(k, a.Fenster); Assert.True(Enthaelt(f, b.Fenster), e);
                Assert.Equal(k.X, b.Fenster.X + b.KernX); Assert.Equal(k.Y, b.Fenster.Y + b.KernY); Assert.Equal(e.EndsWith("rechts"), b.Rechts);
            }
            Assert.True(new Kleinform(Kleinform.Besuch(new(e), f), true, f).Drunter);        // Auf Zuruf steht die Sprechblase immer darunter.
        }
        Assert.False(new Kleinform(new Platz().Rahmen(132, 132, schirm), true, schirm).Drunter);
    }
    [Fact] public void GehtErstNachDemGespraech()
    {
        var t = DateTime.UnixEpoch; DateTime s(double x) => t.AddSeconds(x);
        var a = new Auftritt(t);
        Assert.False(a.SollGehen(s(30)));
        a.Lage("denkt", true, false, s(5)); a.Lage("spricht", false, false, s(8)); Assert.False(a.SollGehen(s(20)));
        a.Lage("ruhe", false, false, s(21)); Assert.False(a.SollGehen(s(24)));
        a.Lage("ruhe", false, false, s(25)); Assert.True(a.SollGehen(s(26))); Assert.False(a.SollGehen(s(26), true));
        a.Nah = true; Assert.False(a.SollGehen(s(60))); a.Nah = false;
        a.Lage("ruhe", false, true, s(27)); Assert.False(a.SollGehen(s(40))); Assert.True(a.SollGehen(s(47)));
        a.Ruf(s(50)); Assert.False(a.SollGehen(s(58)));
        a.Lage("ruhe", true, false, s(59)); Assert.False(a.SollGehen(s(90))); Assert.True(a.SollGehen(s(250)));
        var b = new Auftritt(t); b.Lage("ruhe", false, false, s(-9)); Assert.False(b.SollGehen(s(2)));
    }
    [Fact] public void Fensterplaetze()
    {
        Assert.Equal(new Feld(0, 0, 768, 816), Fensterplatz.Rahmen("links", schirm)); Assert.Equal(1536, Fensterplatz.Rahmen("rechts", schirm).Rechts); Assert.Equal(zweiter, Fensterplatz.Rahmen("gross", zweiter));
        foreach (var p in new[] { "links", "rechts", "oben", "unten", "gross", "mitte", "oben links", "oben rechts", "unten links", "unten rechts" }) foreach (var f in new[] { schirm, zweiter }) Assert.True(Enthaelt(f, Fensterplatz.Rahmen(p, f)), p);
        foreach (var (t, p) in new[] { ("nach links", "links"), ("rechte Hälfte", "rechts"), ("ganz groß", "gross"), ("oben rechts", "oben rechts"), ("in die Mitte", "mitte"), ("unten", "unten"), ("maximieren", "gross"), ("irgendwohin", null) }) Assert.Equal(p, Fensterplatz.Gesagt(t));
    }
}

public class AdressProben
{
    [Fact]
    public void NurEinKlickOeffnetRufnummern()
    {
        Assert.Equal("tel:112", Adressen.AusKlick("tel:112").AbsoluteUri);
        Assert.Equal("tel", Adressen.AusKlick("tel:+4915100000000").Scheme);
        Assert.Throws<LeoFehler>(() => Adressen.Oeffenbar("tel:112"));
        foreach (var u in new[] { "tel:112;x=1", "tel:", "sms:112", "file:///C:/x", "javascript:1" }) Assert.Throws<LeoFehler>(() => Adressen.AusKlick(u));
    }
    [Fact]
    public void LangeMailsGehenUeberDieZwischenablage()
    {
        var lang = string.Concat(Enumerable.Repeat("Grüße & mehr. ", 200));
        Assert.Null(Adressen.Zulang("mailto:a@beispiel.de?subject=Hallo&body=" + Adressen.Kodiert("Kurz.")));
        Assert.Null(Adressen.Zulang("https://beispiel.de/?body=" + Adressen.Kodiert(lang)));
        Assert.Equal(("mailto:a@beispiel.de?subject=Hallo%20Welt", lang), Adressen.Zulang("mailto:a@beispiel.de?subject=Hallo%20Welt&body=" + Adressen.Kodiert(lang)));
        Assert.Equal(("mailto:?subject=x", lang), Adressen.Zulang("mailto:?body=" + Adressen.Kodiert(lang) + "&subject=x"));
        Assert.Equal(("mailto:a@beispiel.de", lang), Adressen.Zulang("mailto:a@beispiel.de?body=" + Adressen.Kodiert(lang)));
    }
}
public class SucheProben
{
    [Fact] public void Programme()
    {
        string[][] l = [["Rechner", "Calculator"], ["Kalender", "Calendar"], ["Google Chrome"], ["Microsoft Word"], ["WhatsApp"], ["Einstellungen", "Settings"], ["Musik", "Music"], ["Notizen", "Notes"], ["App Store"], ["Xcode"], ["TextEdit"], ["Übersetzer", "Translate"]];
        foreach (var (f, s) in new[] { ("rechner", 0), ("Calculator", 0), ("Chrome", 2), ("Word", 3), ("Microsoft Word", 3), ("whats app", 4), ("Whatsapp", 4), ("Einstellung", 5), ("die Musik", 6), ("App Store", 8), ("den App Store", 8), ("notiz", 7), ("übersetzer", 11), ("Ubersetzer", 11), ("Kalendar", 1), ("xx", -1), ("", -1), ("Photoshop", -1) }) Assert.Equal((f, s), (f, Namenssuche.Beste(f, l)));
        Assert.Equal(1, Namenssuche.Abstand("kalender", "kalendar"));
    }
    [Fact] public void Dateisuche()
    {
        Assert.Equal(["referat", "klima"], Dateifrage.Teile("die Datei Referat Klima")); Assert.Empty(Dateifrage.Teile(" \" "));
        Assert.True(Dateifrage.Passt("Mein Referat – Klima (2).docx", ["referat", "klima"])); Assert.False(Dateifrage.Passt("Referat.docx", ["referat", "klima"]));
        Assert.True(Dateifrage.Passt("Rechnung März.pdf", ["rechnung", "pdf"])); Assert.False(Dateifrage.Passt("Rechnung.docx", ["rechnung", "pdf"])); Assert.True(Dateifrage.Passt("Müll-Plan.xlsx", ["mull-plan"]));
        foreach (var n in new[] { "los.BAT", "Setup.exe", "x.lnk", "a.pdf.scr", "bild.exe. ", "Makro.docm", "seite.url", "notiz.txt:bild.exe" }) Assert.True(Dateifrage.FuehrtAus(n), n);
        foreach (var n in new[] { "Referat.pdf", "Tabelle.xlsx", "Notiz", "Foto.jpg" }) Assert.False(Dateifrage.FuehrtAus(n), n);
    }
}

public sealed class OrdnenProben : IDisposable
{
    private readonly string ort = Directory.CreateTempSubdirectory("ion-ordnen-").FullName;
    private string Downloads => Path.Combine(ort, "Downloads");
    private readonly Ordnungswerk werk;
    public OrdnenProben()
    {
        Directory.CreateDirectory(Downloads); Directory.CreateDirectory(Path.Combine(ort, "Papierkorb"));
        werk = new(Path.Combine(ort, "daten", "ordnen.json"), p => { var z = Path.Combine(ort, "Papierkorb", Path.GetFileName(p)); File.Move(p, z); return z; }, (wo, hin) => { if (!File.Exists(wo)) return false; File.Move(wo, hin); return true; });
    }
    public void Dispose() => Directory.Delete(ort, true);
    private void Lege(string n, string inhalt = "x", bool neu = false)
    {
        var p = Path.Combine(Downloads, n); Directory.CreateDirectory(Path.GetDirectoryName(p)!); File.WriteAllText(p, inhalt); if (!neu) File.SetLastWriteTimeUtc(p, DateTime.UtcNow.AddDays(-1));
    }
    private string Alle() => string.Join('|', Directory.EnumerateFiles(Downloads, "*", SearchOption.AllDirectories).Select(f => Path.GetRelativePath(Downloads, f).Replace('\\', '/') + "=" + File.ReadAllText(f)).Order(StringComparer.Ordinal));

    [Fact] public void PlanAendertNichts()
    {
        foreach (var n in new[] { "Urlaub.JPG", "Rechnung.pdf", "Musik.mp3", "Projekt/tief.txt", ".versteckt", "desktop.ini", "Film.mp4.crdownload" }) Lege(n);
        Lege("gerade.docx", neu: true);
        var vorher = Alle(); var p = Ordnungswerk.Plane(Downloads, false);
        Assert.Equal(vorher, Alle()); Assert.False(Directory.Exists(Path.Combine(Downloads, "Bilder"))); Assert.Equal(3, p.Zuege.Count);
        Assert.Equal((1, 1, 1), (p.Bleiben["ordner"], p.Bleiben["laedt"], p.Bleiben["frisch"]));
        Assert.Equal("In „Downloads“ würde ich 3 Dateien einräumen: 1 nach Bilder, 1 nach Dokumente und 1 nach Musik. Gelöscht wird nichts.", p.Satz);
    }
    /// <summary>Das Ja gilt nur für den gezeigten Plan, und das Ergebnis kommt von der Platte.</summary>
    [Fact] public void KennungUndNachsehen()
    {
        foreach (var n in new[] { "a.jpg", "b.pdf", "c.zip" }) Lege(n);
        var p = Ordnungswerk.Plane(Downloads, false);
        Assert.Equal(p.Kennung, Ordnungswerk.Plane(Downloads, false).Kennung);
        Assert.Equal(["a.jpg>Bilder", "b.pdf>Dokumente", "c.zip>Archive"], p.Zeigbar().Select(z => z.Name + ">" + z.Ziel)); Assert.Equal(2, p.Zeigbar(2).Count);
        Lege("d.mp3"); Assert.NotEqual(p.Kennung, Ordnungswerk.Plane(Downloads, false).Kennung);
        Assert.Equal([false, false, false], Ordnungswerk.LiegtDort(p));
        File.Delete(Path.Combine(Downloads, "b.pdf"));
        Assert.Equal((2, 1), werk.FuehreAus(p)); Assert.Equal([true, false, true], Ordnungswerk.LiegtDort(p));
        werk.NimmZurueck(); Assert.Equal([false, false, false], Ordnungswerk.LiegtDort(p));
    }
    [Fact] public void OrdnerAnlegen()
    {
        Directory.CreateDirectory(Downloads);
        var p = Ordnerwahl.Anlegen("Neue Reise", Downloads, ort); Assert.True(Directory.Exists(p));
        Assert.Throws<LeoFehler>(() => Ordnerwahl.Anlegen("Neue Reise", Downloads, ort)); Assert.Throws<LeoFehler>(() => Ordnerwahl.Anlegen("x", Path.Combine(ort, "AppData"), ort));
        File.WriteAllText(Path.Combine(p, "a.txt"), "x"); Assert.Throws<LeoFehler>(() => Ordnerwahl.NimmLeerenWeg(p));
        File.Delete(Path.Combine(p, "a.txt")); Ordnerwahl.NimmLeerenWeg(p); Assert.False(Directory.Exists(p));
    }
    [Fact] public void OrdnerBeimNamen()
    {
        Lege("Urlaub/x.jpg"); Lege("Schule 2025/y.pdf"); Lege(".geheim/z");
        Assert.Equal([Path.Combine(Downloads, "Urlaub")], Ordnerwahl.Finde("den Ordner Urlaub", ort)); Assert.Single(Ordnerwahl.Finde("schule 2025", ort));
        foreach (var n in new[] { "Garage", "der Ordner", ".geheim" }) Assert.Empty(Ordnerwahl.Finde(n, ort));
        Assert.Single(Ordnerwahl.Finde("Urlaub", ort, [Path.Combine(Downloads, "Urlaub")]));
        Lege("Foto Ordner/a.jpg"); Lege("Mein Ordner/b.txt"); Lege("Urlaub Ordner/c.txt");
        foreach (var (gesagt, name) in new[] { ("Foto Ordner", "Foto Ordner"), ("den Foto-Ordner", "Foto Ordner"), ("foto", "Foto Ordner"), ("mein Ordner", "Mein Ordner"), ("Urlaub", "Urlaub"), ("den Ordner Urlaub", "Urlaub"), ("Urlaub Ordner", "Urlaub Ordner") })
            Assert.Equal([Path.Combine(Downloads, name)], Ordnerwahl.Finde(gesagt, ort));
        Lege("../Papierkorb/Urlaub/y"); Assert.Equal(2, Ordnerwahl.Finde("Urlaub", ort).Count);
    }
    [Fact] public void HinUndZurueck()
    {
        foreach (var (n, i) in new[] { ("a.jpg", "1"), ("b.pdf", "2"), ("c", "3"), ("Bilder/a.jpg", "schon da") }) Lege(n, i);
        var vorher = Alle();
        Assert.Equal((3, 0), werk.FuehreAus(Ordnungswerk.Plane(Downloads, false)));
        Assert.Equal("Bilder/a 2.jpg=1|Bilder/a.jpg=schon da|Dokumente/b.pdf=2|Sonstiges/c=3", Alle());
        Assert.Equal((3, 0), werk.NimmZurueck());
        Assert.Equal(vorher, Alle()); Assert.True(Directory.Exists(Path.Combine(Downloads, "Bilder"))); Assert.False(Directory.Exists(Path.Combine(Downloads, "Dokumente")));
        Assert.Throws<LeoFehler>(() => werk.NimmZurueck());
    }
    [Fact] public void InzwischenVeraendert()
    {
        foreach (var n in new[] { "a.jpg", "b.jpg", "c.jpg" }) Lege(n, n);
        var p = Ordnungswerk.Plane(Downloads, false);
        File.Delete(Path.Combine(Downloads, "a.jpg")); Lege("Bilder/b.jpg", "neu");
        Assert.Equal((1, 2), werk.FuehreAus(p)); Assert.Equal("Bilder/b.jpg=neu|Bilder/c.jpg=c.jpg|b.jpg=b.jpg", Alle());
        Lege("c.jpg", "anders");                                                          // Am alten Platz liegt jetzt etwas anderes: nicht überschreiben.
        Assert.Equal((0, 1), werk.NimmZurueck()); Assert.Equal("Bilder/b.jpg=neu|Bilder/c.jpg=c.jpg|b.jpg=b.jpg|c.jpg=anders", Alle());
    }
    [Fact] public void PapierkorbUndZurueck()
    {
        Lege("weg.txt", "Text");
        var p = new Plan(Downloads, [new(Path.Combine(Downloads, "weg.txt"), "")], new Dictionary<string, int>(), true);
        Assert.Equal("„weg.txt“ käme in den Papierkorb.", p.Satz); Assert.Equal((1, 0), werk.FuehreAus(p)); Assert.Equal("", Alle());
        Assert.Equal((1, 0), werk.NimmZurueck()); Assert.Equal("weg.txt=Text", Alle());
    }
    [Fact] public void UmbenennenUndZurueck()
    {
        Lege("IMG_1.JPG", "1"); Lege("Da.pdf", "2");
        var von = Path.Combine(Downloads, "IMG_1.JPG");
        var p = Ordnen.Umbenenne(von, "Am: Strand.jpg", Ordnungswerk.Da);
        Assert.Equal("„IMG_1.JPG“ hieße dann „Am Strand.JPG“.", p.Satz);
        Assert.Equal((1, 0), werk.FuehreAus(p)); Assert.Equal("Am Strand.JPG=1|Da.pdf=2", Alle());
        Assert.Equal((1, 0), werk.NimmZurueck()); Assert.Equal("Da.pdf=2|IMG_1.JPG=1", Alle());
        foreach (var n in new[] { " ./. ", "IMG_1", "con" }) Assert.Throws<LeoFehler>(() => Ordnen.Umbenenne(von, n, Ordnungswerk.Da));
        Assert.Throws<LeoFehler>(() => Ordnen.Umbenenne(von, "neu", x => x.EndsWith("neu.JPG", StringComparison.Ordinal)));
    }
    [Fact] public void Durchnummerieren()
    {
        foreach (var (n, t) in new[] { ("c.jpg", 1), ("a.png", 2), ("b.JPG", 3) }) { Lege(n, n); File.SetLastWriteTimeUtc(Path.Combine(Downloads, n), DateTime.UtcNow.AddDays(-9).AddHours(t)); }
        Lege("Brief.pdf"); Lege("Urlaub 2.png", "schon da", neu: true); Lege(".versteckt.jpg");
        var vorher = Alle(); var p = Ordnungswerk.Nummeriere(Downloads, "Urlaub", "Bilder");
        Assert.Equal("In „Downloads“ bekämen 3 Dateien neue Namen, von „Urlaub 1.jpg“ bis „Urlaub 4.JPG“, die älteste zuerst.", p.Satz);
        Assert.Equal(1, p.Bleiben["frisch"]); Assert.Equal(vorher, Alle());
        Assert.Equal((3, 0), werk.FuehreAus(p)); Assert.Contains("Urlaub 3.png=a.png", Alle()); Assert.Contains("Brief.pdf=x", Alle());
        Assert.Equal((3, 0), werk.NimmZurueck()); Assert.Equal(vorher, Alle());
    }
    [Fact] public void EineDateiVerschieben()
    {
        Lege("Plan.pdf", "neu"); Lege("Ablage/Plan.pdf", "alt");
        var ziel = Path.Combine(Downloads, "Ablage"); var p = Ordnen.Verschiebe(Path.Combine(Downloads, "Plan.pdf"), ziel, Ordnungswerk.Da);
        Assert.Equal("„Plan.pdf“ käme nach „Ablage“, dort als „Plan 2.pdf“.", p.Satz);
        Assert.Equal((1, 0), werk.FuehreAus(p)); Assert.Equal("Ablage/Plan 2.pdf=neu|Ablage/Plan.pdf=alt", Alle());
        Assert.Throws<LeoFehler>(() => Ordnen.Verschiebe(Path.Combine(ziel, "Plan.pdf"), ziel, Ordnungswerk.Da));
    }
    [Fact] public void MonatNamenUndErlaubnis()
    {
        var d = new DateTime(2025, 3, 9, 12, 0, 0, DateTimeKind.Utc);
        var p = Ordnen.Plane([new("a.pdf", d), new("A.pdf", d)], "x", true, DateTime.UtcNow, _ => false);
        Assert.Equal(["x/2025-03/a 2.pdf", "x/2025-03/a.pdf"], p.Zuege.Select(z => z.Nach.Replace('\\', '/').ToLowerInvariant()).Order(StringComparer.Ordinal));
        foreach (var (n, g) in new[] { ("x.HEIC", "Bilder"), ("x.tar.gz", "Archive"), ("x", "Sonstiges"), (".zshrc", "Sonstiges"), ("Setup.msi", "Installer"), ("a.key", "Präsentationen") }) Assert.Equal(g, Ordnen.Gruppe(n));
        Assert.Equal("a 3.tar", Ordnen.Frei("a.tar", x => x is "a.tar" or "a 2.tar"));
        string z = OperatingSystem.IsWindows() ? @"C:\Users\x" : "/Users/x", s = Path.DirectorySeparatorChar.ToString(), d2 = OperatingSystem.IsWindows() ? @"D:\Laden" : "/platte/Laden";
        foreach (var (n, gut) in new[] { ("/Downloads", true), ("/OneDrive/Documents/Schule", true), ("", false), ("/", false), ("/AppData/Roaming", false), ("/.ssh", false), ("y/Downloads", false), ("/Downloads/../../y", false) }) Assert.Equal((n, gut), (n, Ordnerwahl.Erlaubt(z + n.Replace("/", s), z)));
        Assert.True(Ordnerwahl.Erlaubt(d2 + s + "neu", z, [d2])); Assert.False(Ordnerwahl.Erlaubt(d2 + "x", z, [d2])); Assert.False(Ordnerwahl.Erlaubt(Path.GetPathRoot(d2)!, z, [Path.GetPathRoot(d2)!]));
        foreach (var (t, n) in new[] { ("Räum meinen Schreibtisch auf", "Desktop"), ("den Download-Ordner", "Downloads"), ("Dokumente", "Documents"), ("Garage", null) }) Assert.Equal(n, Ordnerwahl.Name(t));
    }
}

public class TagUndWetterProben
{
    [Fact] public void EinmalAmTagNachVier()
    {
        DateTimeOffset z(int t, int h) => new(new DateTime(2026, 12, t, h, 30, 0), TimeSpan.FromHours(1));
        Assert.Equal("2026-12-29", Tagwaechter.Tag(z(30, 0))); Assert.Equal("2026-12-30", Tagwaechter.Tag(z(30, 4)));
        var w = new Tagwaechter();
        Assert.True(w.Beginnt(z(30, 7), _ => false)); Assert.False(w.Beginnt(z(30, 9), _ => false)); Assert.False(w.Beginnt(z(31, 1), _ => false)); Assert.False(w.Beginnt(z(31, 8), _ => true));
        Assert.Equal("fokus", Tagwaechter.Grund(true, true, true, null)); Assert.Equal("ton", Tagwaechter.Grund(null, true, false, null)); Assert.Null(Tagwaechter.Grund(null, null, null, null));
    }
    [Fact] public void PlanungAusDenListen()
    {
        using var a = new Ablage(null);
        var jetzt = new DateTimeOffset(new DateTime(2026, 12, 30, 12, 0, 0), TimeZoneInfo.Local.GetUtcOffset(new DateTime(2026, 12, 30)));
        a.Setze("erinnerungen", "1", Wert.O(("text", "Nudeln"), ("art", "timer"), ("faellig", Zeit.Text(jetzt.AddMinutes(8)))));
        a.Setze("erinnerungen", "2", Wert.O(("text", "alt"), ("faellig", Zeit.Text(jetzt.AddMinutes(-8)))));
        a.Setze("erinnerungen", "3", Wert.O(("text", "still"), ("pausiert", true), ("faellig", Zeit.Text(jetzt.AddMinutes(8)))));
        a.Setze("fristen", "4", Wert.Lies("""{"name":"Handyvertrag","art":"Vertrag","datum":"2027-02-01"}"""));
        a.Setze("fristen", "5", Wert.Lies("""{"name":"Anna","art":"Geburtstag","datum":"1990-01-02"}"""));
        a.Setze("fristen", "6", Wert.Lies("""{"name":"Zahnarzt","art":"Termin","datum":"2026-12-31T14:30"}"""));
        var l = Planung.Aus(a, jetzt);
        Assert.Equal(["e1", "fristen-6", "fristen-5", "fristen-4"], l.Select(e => e.Id));
        Assert.Equal(("Timer", "Nudeln"), (l[0].Titel, l[0].Text)); Assert.Equal("Zahnarzt um 14:30 Uhr", l[1].Text); Assert.Equal("Handyvertrag, Frist am 1.2.", l[3].Text);
        Assert.Equal(new DateTime(2027, 1, 18, 9, 0, 0), l[3].Zeit.LocalDateTime); Assert.Equal(new DateTime(2027, 1, 2, 9, 0, 0), l[2].Zeit.LocalDateTime);
    }
    private const string kaltenbach = """{"results":[{"name":"Kaltenbach","country_code":"FR","country":"Frankreich","admin1":"Elsass","population":900,"latitude":48.1,"longitude":7.2},{"name":"Kaltenbach","country_code":"AT","country":"Österreich","admin1":"Tirol","population":1200,"latitude":47.28,"longitude":11.87}]}""";
    private const string paris = """{"results":[{"name":"Paris","country_code":"FR","country":"Frankreich","population":2138551,"latitude":48.85,"longitude":2.35},{"name":"Paris","country_code":"US","country":"Vereinigte Staaten","admin1":"Texas","population":24000,"latitude":33.66,"longitude":-95.55}]}""";
    private static Wetter Mit(params string[] z) => new(new FalscherDienst([.. z.Select(x => new FalscherDienst.Antwort(Zeilen: [x]))]));
    [Fact] public async Task Ortswahl()
    {
        Assert.Equal(new("Kaltenbach", 47.28, 11.87, "Tirol"), await Mit(kaltenbach).Suche("Kaltenbach")); Assert.Equal(new("Paris", 48.85, 2.35), await Mit(paris).Suche("Paris"));
        Assert.Equal(33.66, (await Mit("{}", paris).Suche("Paris in Texas")).Breite);
        Assert.Contains("kenne ich nicht", (await Assert.ThrowsAsync<LeoFehler>(() => Mit("{}").Suche("Xyzzy"))).Satz);
        var w = Wetter.Wertung(Wert.Lies("""{"current":{"temperature_2m":3.6,"weather_code":3,"time":"2026-12-30T10:00"},"daily":{"time":["2026-12-30"],"temperature_2m_max":[5.2]},"utc_offset_seconds":3600}"""), new("Kaltenbach", 47.2845, 11.8712, "Tirol"));
        Assert.Equal(("Tirol", 47.28, 4d, "bedeckt", "2026-12-30T10:00:00+01:00"), (w["region"].Text, w["breite"].Zahl, w["jetzt"]["grad"].Zahl, w["jetzt"]["lage"].Text, w["stand"].Text));
    }
}

public sealed class SeitenProben : IDisposable
{
    private readonly string ordner = Directory.CreateTempSubdirectory("ion-seite-").FullName;
    public void Dispose() => Directory.Delete(ordner, true);

    [Fact] public void LaderGibtNurDieSeite()
    {
        File.WriteAllText(Path.Combine(ordner, "index.html"), "<p>Grüße</p><script>1</script><script type=\"module\">2</script><img onerror=x>");
        string? lied = null;
        var l = new Seitenlader(ordner, () => lied);
        var a = l.Liefere(Seitenlader.Start); var t = System.Text.Encoding.UTF8.GetString(a.Inhalt);
        var n = System.Text.RegularExpressions.Regex.Match(a.Kopfzeilen, "'nonce-([0-9a-f]{32})'").Groups[1].Value;
        Assert.Equal(200, a.Status); Assert.Equal(2, t.Split($"nonce=\"{n}\"").Length - 1); Assert.Contains("default-src 'none'", a.Kopfzeilen);
        Assert.DoesNotContain(n, l.Liefere(Seitenlader.Start).Kopfzeilen);                 // jedes Mal eine neue Zahl
        foreach (var u in new[] { "https://ion.localhost/../x", "https://ion.localhost/geheim.txt", "https://ion.localhost.example/index.html", "https://ion.localhost:8080/", "http://ion.localhost/", "file:///etc/passwd", "" }) Assert.Equal((u, 404), (u, l.Liefere(u).Status));
        Assert.Equal(404, l.Liefere("https://ion.localhost/klang/auftakt.mp3").Status);
        // Das Auge: nur vollständig, nur seine Dateien, mit eigenen Regeln
        Assert.False(Seitenlader.Liegt(ordner, "auge")); Directory.CreateDirectory(Path.Combine(ordner, "auge")); foreach (var d in new[] { "arbeiter.js", "ort.js", "inhalt.json", "ort.wasm", "frei.wasm", "tiefe.wasm", "frei-klein.wasm", "tiefe-klein.wasm", "fremd.js" }) File.WriteAllText(Path.Combine(ordner, "auge", d), d);
        Assert.True(Seitenlader.Liegt(ordner, "auge")); var arbeiter = l.Liefere("https://ion.localhost/auge/arbeiter.js"); Assert.Equal("arbeiter.js", System.Text.Encoding.UTF8.GetString(arbeiter.Inhalt)); Assert.Contains("text/javascript", arbeiter.Kopfzeilen); Assert.Contains("connect-src 'self' blob: data:", arbeiter.Kopfzeilen); Assert.Contains("worker-src 'self' blob:", a.Kopfzeilen);
        foreach (var u in new[] { "https://ion.localhost/auge/fremd.js", "https://ion.localhost/auge/", "https://ion.localhost/auge/../index.html.bak", "https://ion.localhost/auge/%2e%2e/geheim.txt", "https://ion.localhost/auge/x/arbeiter.js" }) Assert.Equal((u, 404), (u, l.Liefere(u).Status));
        // Die Hände: ein eigener Ordner, der nichts vom Auge ausliefert
        Assert.False(Seitenlader.Liegt(ordner, "haende")); Directory.CreateDirectory(Path.Combine(ordner, "haende")); foreach (var d in new[] { "arbeiter.js", "inhalt.json", "werk.wasm", "hand.wasm", "kopf.wasm", "koerper.wasm", "ort.js" }) File.WriteAllText(Path.Combine(ordner, "haende", d), "hand " + d);
        Assert.True(Seitenlader.Liegt(ordner, "haende")); Assert.Equal("hand werk.wasm", System.Text.Encoding.UTF8.GetString(l.Liefere("https://ion.localhost/haende/werk.wasm").Inhalt)); Assert.Contains("script-src 'self' 'wasm-unsafe-eval'", l.Liefere("https://ion.localhost/haende/arbeiter.js").Kopfzeilen); Assert.Equal(404, l.Liefere("https://ion.localhost/haende/ort.js").Status);
        lied = Path.Combine(ordner, "lied.wav"); File.WriteAllBytes(lied, [.. Enumerable.Range(0, 100).Select(i => (byte)i)]);
        var k = l.Liefere("https://ion.localhost/klang/auftakt.mp3", "bytes=90-500");
        Assert.Equal(206, k.Status); Assert.Equal(10, k.Inhalt.Length); Assert.Contains("bytes 90-99/100", k.Kopfzeilen); Assert.Contains("audio/wav", k.Kopfzeilen);
        Assert.Equal(416, l.Liefere("https://ion.localhost/klang/auftakt.mp3", "bytes=100-").Status);
    }
    [Fact] public void Auftaktlied()
    {
        static string? B(params string[] p) => Liedwahl.Beste(p);
        Assert.Equal(@"C:\u\Music\06 Back In Black.mp3", B(@"C:\u\Music\06 Back In Black.mp3"));
        Assert.Null(B(@"C:\u\Music\Back in Black\01 Hells Bells.mp3", @"C:\u\Back in Black.jpg", @"C:\u\Paint It Black.mp3"));
        Assert.Equal(@"C:\u\Music\ACDC_-_Back_in_Black.m4a", B(@"C:\u\Back in Black (Live at Donington).mp3", @"C:\u\Back in Black Karaoke.mp3", @"C:\u\Music\ACDC_-_Back_in_Black.m4a"));
        Assert.Equal(@"C:\u\Back in Black (Live).mp3", B(@"C:\u\Back in Black (Live).mp3"));
        Assert.Null(B());
    }
    [Fact] public void Teilstuecke()
    {
        foreach (var (t, von, bis) in new (string?, int?, int)[] { (null, null, 100), ("Quatsch", null, 100), ("bytes=9-3", null, 100), ("bytes=0-", 0, 100), ("bytes=0-1", 0, 2), ("bytes=90-500", 90, 100), ("bytes=-10", 90, 100), ("bytes=-1000", 0, 100) }) Assert.Equal((t, true, von, bis), (t, Seitenlader.Teilstueck(t, 100).Gut, Seitenlader.Teilstueck(t, 100).Von, Seitenlader.Teilstueck(t, 100).Bis));
        Assert.False(Seitenlader.Teilstueck("bytes=100-", 100).Gut); Assert.False(Seitenlader.Teilstueck("bytes=0-", 0).Gut);
    }
    [Fact] public async Task BrueckeWartetUndAntwortet()
    {
        var h = new Huelle("windows"); List<string> aus = []; var lebt = 0;
        h.Biete("probe.gut", a => Wert.O(("x", a["x"]))); h.Biete("probe.schlecht", a => a["x"].IstNichts ? throw LeoFehler.NichtDa("Das | gibt es </script> nicht.") : a);
        var b = new Bruecke(h, s => { lock (aus) aus.Add(s); }) { BeiLeben = () => lebt++ };
        Assert.Contains("art:'windows',kann:[\"probe.gut\",\"probe.schlecht\"]", b.Skript());
        h.Melde("ohr.pegel", Wert.O(("wert", 1))); h.Melde("fenster.form", Wert.O(("form", "klein"))); Assert.Empty(aus);
        b.Nimm("Quatsch"); b.Nimm("[]"); Assert.False(b.Lebt);
        b.Nimm("""[1,"probe.gut",{"x":"ä"}]"""); b.Nimm("""[2,"probe.schlecht",{}]"""); b.Nimm("""[3,"gibt.es.nicht",{}]""");
        // Auf einem überlasteten Rechner kommen die Antworten später.
        for (var i = 0; i < 500; i++) { lock (aus) if (aus.Count >= 4) break; await Task.Delay(20); }
        await Task.Delay(100);
        Assert.Equal(1, lebt); Assert.Equal(4, aus.Count);
        Assert.Equal("""[1,0,{"x":"ä"}]""", aus[0]); Assert.StartsWith("[2,1,\"nicht_da|Das | gibt es ", aus[1]); Assert.DoesNotContain("</script>", aus[1]); Assert.StartsWith("[3,1,\"nicht_da|", aus[2]);
        Assert.Equal("""["fenster.form",{"form":"klein"}]""", aus[3]);
    }
}
