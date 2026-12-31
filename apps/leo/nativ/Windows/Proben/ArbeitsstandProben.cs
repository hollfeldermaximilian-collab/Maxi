namespace Leo.Proben;

/// <summary>Was „Wo war ich?“ merken darf. Dieselben Fälle wie <c>ArbeitsstandTests.swift</c>; alles erfunden.</summary>
public sealed class ArbeitsstandProben
{
    [Theory]
    [InlineData("winword", "Microsoft Word", "Angebot.docx - Word", "Angebot.docx - Word")]
    [InlineData("code", "Visual Studio Code", "seite.js - waldfest - Visual Studio Code", "seite.js - waldfest - Visual Studio Code")]
    [InlineData("excel", "Microsoft Excel", "Datenbank Pflanzen.xlsx - Excel", "Datenbank Pflanzen.xlsx - Excel")]
    public void MerktGewoehnliches(string kennung, string name, string titel, string soll) => Assert.Equal(soll, Arbeitsstand.Aus(kennung, name, titel)?.Titel);

    [Theory]
    [InlineData("keepass", "KeePass", "Datenbank.kdbx - KeePass")]
    [InlineData("starmoney", "StarMoney", "Umsätze")]
    [InlineData("winword", "Microsoft Word", "Meine Passwörter.docx - Word")]
    [InlineData("acrobat", "Adobe Acrobat", "Kontoauszug März.pdf - Adobe Acrobat")]
    [InlineData("notepad", "Editor", "PIN und TAN.txt - Editor")]
    [InlineData("xy", "Lesezeichen", "Online-Banking - Waldbank")]
    [InlineData("tor", "Tor Browser", "Irgendwas")]
    [InlineData("", "", "Ohne Namen")]
    public void MerktHeiklesNie(string kennung, string name, string titel) => Assert.Null(Arbeitsstand.Aus(kennung, name, titel));

    [Theory]
    [InlineData("whatsapp", "WhatsApp", "Lena")]
    [InlineData("outlook", "Outlook", "AW: Treffen - Nachricht")]
    [InlineData("chrome", "Google Chrome", "Pilze bestimmen - Google Chrome")]
    [InlineData("firefox", "Firefox", "Privates Fenster - Mozilla Firefox")]
    public void NenntHierNurDasProgramm(string kennung, string name, string titel) => Assert.Equal(new(name, "", "", ""), Arbeitsstand.Aus(kennung, name, titel));

    [Fact] public void Tabs()
    {
        static string? U(string u, string t = "Seite", bool offen = true) => Arbeitsstand.Aus("chrome", "Chrome", t, "", u, offen)?.Adresse;
        Assert.Equal("https://beispiel.test/pilze?art=2", U("https://beispiel.test/pilze?art=2#oben"));
        Assert.Equal("", U("https://beispiel.test/", offen: false));
        foreach (var u in new[] { "https://www.waldbank.de/konto", "https://meine.dkb.de/", "https://beispiel.test/kasse", "https://beispiel.test/a?token=abc", "https://beispiel.test/passwort/neu", "https://ich:du@beispiel.test/", "file:///C:/x.txt", "javascript:alert(1)", "http://localhost:3000/", "https://vault.bitwarden.com/" }) Assert.Null(U(u));
        Assert.Null(U("https://beispiel.test/", "Neuer Inkognito-Tab"));
    }

    [Fact] public void FindetDieDateiZumTitel()
    {
        string[] l = ["Angebot.docx", "Angebot.xlsx", "Notiz.txt", "Bilder", "Plan.pdf"];
        Assert.Equal("Angebot.docx", Arbeitsstand.DateiZum("Angebot.docx - Word", l));
        Assert.Equal("Notiz.txt", Arbeitsstand.DateiZum("*Notiz.txt – Editor", l));
        Assert.Equal("Plan.pdf", Arbeitsstand.DateiZum("Plan - Betrachter", l));
        // zwei kämen in Frage: dann keine
        Assert.Null(Arbeitsstand.DateiZum("Angebot - Word", l));
        Assert.Null(Arbeitsstand.DateiZum("Planung 2 - Word", l));
        Assert.Null(Arbeitsstand.DateiZum("Bilder", l));
        Assert.Equal("", Arbeitsstand.Aus("winword", "Word", "Angebot.docx - Word", @"\\fremd\x\Angebot.docx")!.Datei);
    }
}
