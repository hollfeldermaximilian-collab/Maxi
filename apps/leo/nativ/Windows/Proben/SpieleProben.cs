using Xunit;

namespace Leo.Proben;

/// <summary>Spiele finden und den Rechner aufräumen, mit erfundenen Bibliotheken in einem Testordner.</summary>
public sealed class SpieleProben : IDisposable
{
    private readonly string o = Directory.CreateTempSubdirectory("leo-spiele").FullName;
    public void Dispose() => Directory.Delete(o, true);
    private string Lege(string pfad, string text = "x")
    {
        var p = Path.Combine(o, pfad.Replace('/', Path.DirectorySeparatorChar));
        Directory.CreateDirectory(Path.GetDirectoryName(p)!);
        File.WriteAllText(p, text);
        return p;
    }
    private static string Steamtext(string t) => t.Replace("\\", "\\\\");
    private void Manifest(string bibliothek, string id, string name, string mehr = "\"StateFlags\" \"4\"") =>
        Lege($"{bibliothek}/steamapps/appmanifest_{id}.acf", $"\"AppState\"\n{{\n\t\"appid\"\t\t\"{id}\"\n\t\"name\"\t\t\"{name}\"\n\t\"installdir\"\t\t\"{name}\"\n\t{mehr}\n}}\n");

    [Fact]
    public void Vdf_liest_Namen_Werte_und_Klammern()
    {
        var w = Vdf.Lies("// Notiz\n\"App\" { \"Name\" \"Zwei \\\"Worte\\\"\" \"Pfad\" \"D:\\\\Spiele\" innen { a 1 \"}\" \"{\" } }");
        Assert.Equal("Zwei \"Worte\"", w["app"]["name"].Text);
        Assert.Equal(@"D:\Spiele", w["app"]["pfad"].Text);
        Assert.Equal("1", w["app"]["innen"]["a"].Text);
        Assert.Equal("{", w["app"]["innen"]["}"].Text);
    }
    [Theory]
    [InlineData("")]
    [InlineData("\"App\"")]
    [InlineData("\"App\" {")]
    [InlineData("{ { {")]
    [InlineData("\"App\" { \"offen")]
    [InlineData("}}}")]
    public void Vdf_haelt_Kaputtes_aus(string t) => Assert.True(Vdf.Lies(t).IstObjekt);

    [Fact]
    public void Steam_findet_Spiele_in_allen_Bibliotheken()
    {
        var zwei = Path.Combine(o, "Platte D", "Steam");
        Lege("Steam/steamapps/libraryfolders.vdf", $"\"libraryfolders\"\n{{\n\"0\" {{ \"path\" \"{Steamtext(Path.Combine(o, "Steam"))}\" }}\n\"1\" {{ \"path\" \"{Steamtext(zwei)}\" \"apps\" {{ \"20\" \"5\" }} }}\n\"2\" {{ \"path\" \"Z:\\\\gibtsnicht\" }} }}");
        Manifest("Steam", "10", "Sternenfahrt", "\"StateFlags\" \"4\" \"LastPlayed\" \"1766000000\" \"SizeOnDisk\" \"5000000000\"");
        Manifest("Platte D/Steam", "20", "Bergdorf");
        Manifest("Steam", "30", "Lädt noch", "\"StateFlags\" \"1026\"");
        Manifest("Steam", "228980", "Steamworks Common Redistributables");
        Lege("Steam/steamapps/appmanifest_40.acf", "kaputt");
        var bild = Lege("Steam/appcache/librarycache/10/abc/library_600x900.jpg");
        var alt = Lege("Steam/appcache/librarycache/20_header.jpg");
        var l = Spielfund.Steam(Path.Combine(o, "Steam"));
        Assert.Equal(["Bergdorf", "Sternenfahrt"], l.Select(s => s.Name).Order());
        var s = l.Single(s => s.Id == "steam:10");
        Assert.Equal(new Startweg.Adresse("steam://rungameid/10"), s.Start);
        Assert.Equal(5_000_000_000, s.Groesse);
        Assert.Equal(2025, s.Zuletzt!.Value.Year);
        Assert.Equal(bild, s.Bild);
        Assert.Equal(alt, l.Single(s => s.Id == "steam:20").Bild);
        Assert.Equal(Path.Combine(zwei, "steamapps", "common", "Bergdorf"), l.Single(s => s.Id == "steam:20").Ordner);
    }
    [Fact]
    public void Steam_kennt_auch_die_alte_Schreibweise_und_fehlt_ohne_Klage()
    {
        var zwei = Path.Combine(o, "Alt");
        Lege("Steam/steamapps/libraryfolders.vdf", $"\"LibraryFolders\" {{ \"TimeNextStatsReport\" \"17\" \"1\" \"{Steamtext(zwei)}\" }}");
        Manifest("Alt", "7", "Altes Spiel");
        Assert.Equal("Altes Spiel", Assert.Single(Spielfund.Steam(Path.Combine(o, "Steam"))).Name);
        Assert.Empty(Spielfund.Steam(Path.Combine(o, "nichts")));
    }

    [Fact]
    public void Epic_nimmt_nur_ganze_Spiele_und_baut_die_Adresse_selbst()
    {
        string item(string app, string name, string mehr = "") => $"{{\"AppName\":\"{app}\",\"DisplayName\":\"{name}\",\"CatalogNamespace\":\"ns1\",\"CatalogItemId\":\"it1\",\"InstallLocation\":\"D:\\\\Epic\\\\{app}\",\"InstallSize\":1000,\"AppCategories\":[\"public\",\"games\"]{mehr}}}";
        Lege("m/a.item", item("Insel", "Insel der Winde", ",\"MainGameAppName\":\"Insel\""));
        Lege("m/b.item", item("InselDlc", "Erweiterung", ",\"MainGameAppName\":\"Insel\""));
        Lege("m/c.item", item("Halb", "Halb geladen", ",\"bIsIncompleteInstall\":true"));
        Lege("m/d.item", item("Boese\\\" & start", "Falsche Kennung"));
        Lege("m/e.item", "{");
        var s = Assert.Single(Spielfund.Epic(Path.Combine(o, "m")));
        Assert.Equal(new Startweg.Adresse("com.epicgames.launcher://apps/ns1%3Ait1%3AInsel?action=launch&silent=true"), s.Start);
        Assert.Equal(@"D:\Epic\Insel", s.Ordner);
    }

    [Fact]
    public void Gog_startet_nur_was_im_Ordner_des_Spiels_liegt()
    {
        Lege("g/Wald/wald.exe");
        Lege("g/Wald/goggame-5.info", "{\"gameId\":\"5\",\"rootGameId\":\"5\",\"name\":\"Waldgeist\",\"playTasks\":[{\"isPrimary\":true,\"path\":\"wald.exe\",\"arguments\":\"-dx11\",\"type\":\"FileTask\"}]}");
        Lege("g/Wald/goggame-6.info", "{\"gameId\":\"6\",\"rootGameId\":\"5\",\"name\":\"Zusatz\"}");
        Lege("g/anderes.exe");
        Lege("g/Fluss/goggame-8.info", "{\"gameId\":\"8\",\"name\":\"Ausbruch\",\"playTasks\":[{\"isPrimary\":true,\"path\":\"..\\\\anderes.exe\"}]}");
        var s = Assert.Single(Spielfund.Gog([Path.Combine(o, "g", "Wald"), Path.Combine(o, "g", "Fluss")]));
        Assert.Equal(new Startweg.Datei(Path.Combine(o, "g", "Wald", "wald.exe"), Path.Combine(o, "g", "Wald"), "-dx11"), s.Start);
    }

    [Fact]
    public void Xbox_braucht_den_Eintrag_im_Startmenue()
    {
        Lege("XboxGames/Tiefsee/Content/MicrosoftGame.config", "<?xml version=\"1.0\"?><Game configVersion=\"1\"><Identity Name=\"Probe.Tiefsee\" Publisher=\"CN=1\"/><ShellVisuals Square480x480Logo=\"bild.png\"/></Game>");
        var bild = Lege("XboxGames/Tiefsee/Content/bild.png");
        Lege("XboxGames/Ohne/Content/MicrosoftGame.config", "<Game><Identity Name=\"Probe.Ohne\"/></Game>");
        Lege("XboxGames/Kaputt/Content/MicrosoftGame.config", "<!DOCTYPE x [<!ENTITY a \"b\">]><Game/>");
        var s = Assert.Single(Spielfund.Xbox([Path.Combine(o, "XboxGames")], [new("Tiefsee", "Probe.Tiefsee_abc123!Game"), new("Rechner", "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App")]));
        Assert.Equal(new Startweg.App("Probe.Tiefsee_abc123!Game"), s.Start);
        Assert.Equal(bild, s.Bild);
    }

    [Fact]
    public void Startmenue_erkennt_Spiele_am_Namen_an_Windows_oder_am_Nutzer()
    {
        List<Menueeintrag> m =
        [
            new("VALORANT", "Riot.V", @"C:\Riot Games\Riot Client\RiotClientServices.exe"), new("Minecraft Launcher", "Mc!App"), new("Minecraft Skin Editor", "Skin"), new("Pixelritter", "Pr", @"D:\Pixelritter\start.exe"),
            new("Editor", "Np", @"C:\Windows\System32\notepad.exe"), new("Zeichenprogramm", "Zp", @"C:\Program Files\zp.exe"), new("Malbuch", "Mb")
        ];
        var l = Spielfund.Startmenue(m, [@"D:\Pixelritter\bin\spiel.exe", @"C:\Program Files\Anderes\a.exe", @"C:\Windows\System32\mspaint.exe"], ["Mb"]);
        Assert.Equal(["Malbuch", "Minecraft Launcher", "Pixelritter", "VALORANT"], l.Select(s => s.Name).Order());
        Assert.Equal("Von Ihnen", l.Single(s => s.Name == "Malbuch").Quelle);
        Assert.Equal(@"D:\Pixelritter", l.Single(s => s.Name == "Pixelritter").Ordner);
    }

    [Fact]
    public void Ordne_zaehlt_doppelte_einmal_und_stellt_zuletzt_Gespieltes_nach_vorn()
    {
        var t = DateTimeOffset.FromUnixTimeSeconds(1_766_000_000);
        Spiel s(string id, string name, string ort = "") => new(id, name, "Q", new Startweg.App(id)) { Ordner = ort };
        var l = Spielfund.Ordne([s("steam:1", "Rocket Ball", @"D:\S\Ball"), s("epic:2", "Alpha"), s("app:3", "Rocket-Ball"), s("app:4", "Ball Einstellungen", @"D:\S\Ball\tool"), s("app:5", "Zebra")], x => x.Id == "app:5" ? t : null);
        Assert.Equal(["app:5", "epic:2", "steam:1"], l.Select(x => x.Id));
        Assert.Equal(t, l[0].Zuletzt);
    }

    [Theory]
    [InlineData(@"D:\Spiele\Ball", @"d:\spiele\ball\bin\x.exe", true)]
    [InlineData(@"D:\Spiele\Ball", @"D:\Spiele\Ballon\x.exe", false)]
    [InlineData(@"D:\Spiele\Ball\", @"D:/Spiele/Ball", true)]
    [InlineData(@"D:\", @"D:\x.exe", false)]
    [InlineData("", @"D:\x.exe", false)]
    public void Drin_vergleicht_ganze_Ordner(string ordner, string pfad, bool drin) => Assert.Equal(drin, Spielfund.Drin(ordner, pfad));

    // ---- Autostart

    [Fact]
    public void Autostart_schreibt_wie_der_Task_Manager()
    {
        Assert.True(Autostart.An(null));
        Assert.True(Autostart.An([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
        Assert.True(Autostart.An([6, 0, 0, 0]));
        var aus = Autostart.Vermerk(false, new DateTime(2026, 12, 31, 12, 0, 0, DateTimeKind.Utc));
        Assert.Equal((12, (byte)3, false), (aus.Length, aus[0], Autostart.An(aus)));
        Assert.Contains(aus[4..], b => b != 0);
        Assert.True(Autostart.An(Autostart.Vermerk(true, DateTime.UtcNow)));
    }
    [Theory]
    [InlineData("\"C:\\Program Files\\Musik\\musik.exe\" --leise", @"C:\Program Files\Musik\musik.exe")]
    [InlineData(@"C:\Program Files\Musik App\musik.exe /auto", @"C:\Program Files\Musik App\musik.exe")]
    [InlineData("rundll32 abc,def", "rundll32")]
    [InlineData("", "")]
    public void Autostart_findet_die_Programmdatei(string befehl, string datei) => Assert.Equal(datei, Autostart.Datei(befehl));

    // ---- Schließen

    [Theory]
    [InlineData("explorer", true)]
    [InlineData("MsMpEng", true)]
    [InlineData("Leo", true)]
    [InlineData("SearchHost", true)]
    [InlineData("chrome", false)]
    [InlineData("systemprogramm", false)]
    public void Schutz_laesst_Windows_und_Virenschutz_in_Ruhe(string kennung, bool nie) => Assert.Equal(nie, Schutz.Nie(kennung) is not null);
    [Theory]
    [InlineData("steam", "start")]
    [InlineData("Discord", "sprache")]
    [InlineData("obs64", "aufnahme")]
    [InlineData("chrome", null)]
    public void Schutz_weiss_was_beim_Spielen_gebraucht_wird(string kennung, string? rolle) => Assert.Equal(rolle, Schutz.Rolle(kennung));

    // ---- Aufräumen

    [Fact]
    public void Reste_loescht_nur_Altes_und_folgt_keiner_Verknuepfung()
    {
        var draussen = Lege("wichtig/brief.txt", "bleibt");
        var alt = Lege("temp/a/b/alt.tmp", new('x', 1000));
        var neu = Lege("temp/neu.tmp");
        var eigen = Lege("temp/.net/Leo/lib.dll");
        // Verweise anlegen darf unter Windows nicht jeder.
        try { Directory.CreateSymbolicLink(Path.Combine(o, "temp", "link"), Path.Combine(o, "wichtig")); } catch (IOException) { }
        var stand = DateTime.UtcNow.AddDays(30);
        File.SetLastWriteTimeUtc(neu, stand.AddDays(-1));
        var r = new Restplatz("temp", "Temp", "", [Path.Combine(o, "temp"), Path.Combine(o, "gibtsnicht")], 7) { Ausser = [".net"] };
        Assert.Equal((1000L, 1), Reste.Zaehle(r, stand));
        Assert.Equal((1000L, 1, 0), Reste.Leere(r, stand));
        Assert.False(Directory.Exists(Path.Combine(o, "temp", "a")));
        Assert.True(File.Exists(neu) && File.Exists(eigen) && File.Exists(draussen) && Directory.Exists(Path.Combine(o, "temp")));
        Assert.Equal((0L, 0), Reste.Zaehle(r, stand));
    }
    [Fact]
    public void Reste_nimmt_keinen_umgeleiteten_Ordner()
    {
        Lege("echt/a.tmp");
        try { Directory.CreateSymbolicLink(Path.Combine(o, "umgeleitet"), Path.Combine(o, "echt")); } catch (IOException) { return; }
        Assert.Equal((0L, 0), Reste.Zaehle(new("t", "T", "", [Path.Combine(o, "umgeleitet")]), DateTime.UtcNow.AddDays(1)));
    }
    [Fact]
    public void Reste_in_Downloads_zaehlt_nur_oben_und_nur_das_Muster()
    {
        Lege("dl/setup.exe", "12345");
        Lege("dl/brief.pdf");
        Lege("dl/ordner/tief.exe");
        Assert.Equal((5L, 1), Reste.Zaehle(new("setup", "S", "", [Path.Combine(o, "dl")], 30, Muster: "*.exe") { Korb = true }, DateTime.UtcNow.AddDays(31)));
    }

    // ---- Energieplan

    private sealed class Strom(params (Guid, string)[] plaene) : IEnergie
    {
        public Guid? Aktiv { get; set; } = plaene.Length > 0 ? plaene[0].Item1 : null;
        public IReadOnlyList<(Guid Id, string Name)> Alle => plaene;
        public bool Darf { get; set; } = true;
        public bool Setze(Guid p) { if (Darf) Aktiv = p; return Darf; }
    }
    private static readonly Guid normal = Guid.NewGuid(), sparen = Guid.NewGuid();

    [Fact]
    public void Energieplan_kommt_zurueck_auch_nach_einem_Absturz()
    {
        var datei = Path.Combine(o, "merker.json");
        var s = new Strom((normal, "Ausbalanciert"), (Energiewechsel.Hoechst, "Höchstleistung"));
        Assert.Null(new Energiewechsel(s, new(datei)).Beginne());
        Assert.Equal(Energiewechsel.Hoechst, s.Aktiv);
        // Neu gestartet: Der Merker kommt von der Platte.
        var e = new Energiewechsel(s, new(datei));
        Assert.True(e.Laeuft);
        Assert.Null(e.Ende());
        Assert.Equal(normal, s.Aktiv);
        Assert.False(e.Laeuft);
        Assert.Null(e.Ende());
    }
    [Fact]
    public void Energieplan_achtet_was_der_Nutzer_inzwischen_waehlte()
    {
        var s = new Strom((normal, "Ausbalanciert"), (Energiewechsel.Hoechst, "Höchstleistung"), (sparen, "Energiesparen"));
        var e = new Energiewechsel(s, new(null));
        e.Beginne();
        s.Aktiv = sparen;
        Assert.Null(e.Ende());
        Assert.Equal(sparen, s.Aktiv);
    }
    [Fact]
    public void Energieplan_sagt_wenn_es_nicht_geht()
    {
        Assert.Contains("hat dieser PC nicht", new Energiewechsel(new Strom((normal, "Ausbalanciert")), new(null)).Beginne());
        Assert.NotNull(new Energiewechsel(new Strom(), new(null)).Beginne());
        var s = new Strom((normal, "A"), (Energiewechsel.Hoechst, "H")) { Darf = false };
        var e = new Energiewechsel(s, new(null));
        Assert.NotNull(e.Beginne());
        Assert.False(e.Laeuft);
        s.Aktiv = Energiewechsel.Hoechst;
        Assert.Null(e.Beginne());
        Assert.False(e.Laeuft);
    }
}
