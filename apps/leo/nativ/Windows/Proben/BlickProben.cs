namespace Leo.Proben;

/// <summary>Die Sperren gelten im ganzen Programm. Deshalb läuft daneben nichts anderes.</summary>
[CollectionDefinition("Blickschutz", DisableParallelization = true)]
public sealed class Blickfeld;

[Collection("Blickschutz")]
public sealed class BlickProben : IDisposable
{
    public void Dispose() { Blickschutz.Setze([]); Blickschutz.PrivatErlaubt = false; }

    [Fact]
    public void Private_Fenster_bleiben_ungesehen()
    {
        foreach (var t in new[] { "Neuer Tab – Google Chrome (Inkognito)", "Start – [InPrivate] – Microsoft Edge", "Mozilla Firefox Privater Modus", "New Tab - Google Chrome (Incognito)" }) Assert.Equal(Blickschutz.PrivatSatz, Blickschutz.Grund("chrome", "Google Chrome", t));
        // Der zweite Titel zählt genauso: Manchmal nennt nur er es.
        Assert.Equal(Blickschutz.PrivatSatz, Blickschutz.Grund("chrome", "Google Chrome", "Neuer Tab – Google Chrome", "Neuer Tab – Google Chrome (Inkognito)"));
        Assert.Equal(Blickschutz.PrivatSatz, Blickschutz.Grund("firefox", "Tor Browser", "Tor Browser"));
        Assert.Null(Blickschutz.Grund("chrome", "Google Chrome", "Private Krankenversicherung im Vergleich", ""));
        Assert.Null(Blickschutz.Grund("winword", "Microsoft Word", "Inkognito.docx – Word"));
        Blickschutz.PrivatErlaubt = true;
        Assert.Null(Blickschutz.Grund("chrome", "Google Chrome", "Neuer Tab – Google Chrome (Inkognito)"));
        Assert.NotNull(Blickschutz.Grund("chrome", "Google Chrome", "Online-Banking – Musterbank"));
    }

    [Fact]
    public void Eigene_Sperren_gelten_ueberall()
    {
        Assert.True(Blickschutz.Merke("whats app", true));
        Assert.False(Blickschutz.Merke("WhatsApp", true));
        Assert.True(Blickschutz.Merke("Word", true));
        Assert.False(Blickschutz.Merke("Leo", true));
        Assert.Equal(["whats app", "Word"], Blickschutz.Eigene);
        Assert.Equal("„WhatsApp“ haben Sie für mich gesperrt.", Steuern.Gesperrt("whatsapp.root", "WhatsApp"));
        Assert.True(Steuern.Unsichtbar("winword", "Microsoft Word"));
        Assert.NotNull(Blickschutz.Grund("winword", "Microsoft Word", "Brief.docx"));
        Assert.Null(Steuern.Gesperrt("wordpad", "WordPad"));
        Assert.Null(Arbeitsstand.Aus("winword", "Microsoft Word", "Brief.docx"));
        Assert.True(Blickschutz.Merke("Microsoft Word", false));
        Assert.Null(Steuern.Gesperrt("winword", "Microsoft Word"));
        // Leos feste Sperren kann niemand auf diesem Weg aufheben.
        Assert.False(Blickschutz.Merke("Bitwarden", false));
        Assert.NotNull(Blickschutz.Grund("bitwarden", "Bitwarden", ""));
        Blickschutz.Setze(["", "  ", "leo", new string('x', 90), "Spotify  Musik"]);
        Assert.Equal(["Spotify Musik"], Blickschutz.Eigene);
    }

    [Fact]
    public void Der_gemeinte_Bildschirm()
    {
        (double, double)[] zwei = [(2880, 540), (960, 540)], drei = [(960, 540), (4800, 540), (2880, 540)], hoch = [(960, 540), (980, -540)];
        Assert.Equal(1, Schirmwahl.Finde("links", zwei, 0, 0));
        Assert.Equal(0, Schirmwahl.Finde("rechts", zwei, 0, 0));
        Assert.Equal(1, Schirmwahl.Finde("anderer", zwei, 0, 0));
        Assert.Equal(0, Schirmwahl.Finde("2", zwei, 0, 0));
        Assert.Equal(0, Schirmwahl.Finde("haupt", zwei, 0, 1));
        Assert.Null(Schirmwahl.Finde("mitte", zwei, 0, 0));
        Assert.Null(Schirmwahl.Finde("oben", zwei, 0, 0));
        Assert.Equal(2, Schirmwahl.Finde("mitte", drei, 0, 0));
        Assert.Null(Schirmwahl.Finde("anderer", drei, 0, 0));
        Assert.Null(Schirmwahl.Finde("4", drei, 0, 0));
        Assert.Equal(1, Schirmwahl.Finde("oben", hoch, 0, 0));
        Assert.Null(Schirmwahl.Finde("links", hoch, 0, 0));
        Assert.Null(Schirmwahl.Finde("rechts", [(960, 540)], 0, 0));
        Assert.Equal(0, Schirmwahl.Finde("haupt", [(960, 540)], 0, 0));
        Assert.StartsWith("Es ist nur ein", Schirmwahl.Fehlt(1));
    }
}
