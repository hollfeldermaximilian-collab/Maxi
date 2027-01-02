using System.Runtime.CompilerServices;

namespace Leo.Proben;

/// <summary>Was beim Hinsehen wegbleibt und worauf er achtet. Die Fälle stehen in <c>sichtregel.json</c>, dieselben gelten für den Mac.</summary>
[Collection("Blickschutz")]
public sealed class SichtProben
{
    private static readonly Wert tafel = Wert.Lies(File.ReadAllText(Ort()));
    private static string Ort([CallerFilePath] string hier = "") => Path.GetFullPath(Path.Combine(Path.GetDirectoryName(hier)!, "..", "..", "Kern", "Tests", "sichtregel.json"));
    private static IReadOnlyList<Wert> Faelle(string n) { var l = tafel[n].Elemente; Assert.NotEmpty(l); return l; }
    private static Feld F(Wert w) => new(w[0].Zahl!.Value, w[1].Zahl!.Value, w[2].Zahl!.Value, w[3].Zahl!.Value);

    [Fact]
    public void Geheimes_im_Text()
    {
        foreach (var f in Faelle("geheim")) Assert.True(Geheimtext.Drin(f[0].Text ?? "") == f[1].Ja, f[0].Text);
        const string t = "Bitte auf DE89 3704 0044 0532 0130 00 bis Freitag, sonst mit 4111 1111 1111 1111.";
        Assert.Equal(["DE89 3704 0044 0532 0130 00", "4111 1111 1111 1111"], Geheimtext.Stellen(t).Select(s => t.Substring(s.Ab, s.Lang)));
    }

    [Fact]
    public void Elemente_verraten_nichts()
    {
        var bild = new Schirmbild(new(100, 100, 400, 200), 800, 400);
        // Der Schlüssel steht erst hinter der Kürzung. Geprüft wird vorher.
        var lang = new Steuern.Teil(Steuern.Rolle.Text, string.Concat(Enumerable.Repeat("wort ", 20)) + "sk-test-AAAAAAAAAAAAAAAAAAAA", rahmen: new(110, 110, 100, 20));
        Assert.Equal((true, Geheimtext.Ersatz, true), (lang.Verdeckt, lang.Name, lang.AlsWert(bild)["verdeckt"].Ja));
        var feld = new Steuern.Teil(Steuern.Rolle.Textfeld, "Notiz", "Meine Karte: 4111 1111 1111 1111");
        Assert.Equal((true, "Notiz", "", false), (feld.Verdeckt, feld.Name, feld.Wert, feld.Geheim));
        var pass = new Steuern.Teil(Steuern.Rolle.Kennwort, "Passwort", "falsch123");
        Assert.Equal((true, false, ""), (pass.Geheim, pass.Verdeckt, pass.Wert));
        var gut = new Steuern.Teil(Steuern.Rolle.Knopf, "Weiter", rahmen: new(110, 20, 40, 20)).AlsWert(bild);
        Assert.True(gut["verdeckt"].IstNichts && gut["draussen"].Ja == true);
        // Auf dem Ausschnitt stimmt die Stelle hin und zurück.
        var b = bild.ImBild(new(150, 140, 60, 30));
        Assert.Equal((180.0, 155.0), bild.Punkt(b.MitteX, b.MitteY));
    }

    [Fact]
    public void Dialoge()
    {
        foreach (var f in Faelle("dialog")) Assert.Equal(f[4].Text, Dialog.Aus(f[0].Text ?? "", f[1].Elemente.Select(t => t.Text ?? ""), [.. f[2].Elemente.Select(t => t.Text ?? "")], f[3].Ja == true)?.Art);
        Assert.Equal("Kaputt.", Dialog.Aus("Fehler", ["Kaputt.", "Kaputt.", "Fehler"], ["OK"], true)?.Text);
        Assert.True(Steuern.Systemfrage("consent", "Benutzerkontensteuerung")); Assert.True(Steuern.Systemfrage("credentialuibroker", "")); Assert.False(Steuern.Systemfrage("chrome", "Google Chrome"));
    }

    [Fact]
    public void Das_gemeinte_Fenster()
    {
        foreach (var f in Faelle("fenster")) Assert.Equal(f[2].Elemente.Select(z => z.Ganz!.Value), Fensterwahl.Finde(f[0].Text ?? "", [.. f[1].Elemente.Select(t => t.Text ?? "")]));
    }

    [Fact]
    public void Der_noetige_Ausschnitt()
    {
        foreach (var f in Faelle("ausschnitt")) Assert.Equal(f[3].IstNichts ? null : F(f[3]), Ausschnitt.Waehle(F(f[0]), F(f[1]), [.. f[2].Elemente.Select(F)]));
    }

    [Fact]
    public void Dateien_nach_Zeit()
    {
        var z = Zeitspanne.Aus(Wert.O(("von", "2026-12-31T00:00:00+01:00"), ("bis", "2027-01-01T00:00:00+01:00")))!;
        Assert.Equal("System.DateModified >= '2026-12-30 23:00:00' AND System.DateModified < '2026-12-31 23:00:00'", z.Sql);
        Assert.True(z.Trifft(z.Von)); Assert.False(z.Trifft(z.Bis));
        Assert.Null(Zeitspanne.Aus(Wert.O(("frage", "x"))));
        foreach (var w in new[] { Wert.O(("von", "2027-01-02"), ("bis", "2027-01-01")), Wert.O(("bis", "2027-01-01")), Wert.O(("von", "irgendwann")) }) Assert.Throws<LeoFehler>(() => Zeitspanne.Aus(w));
        foreach (var n in new[] { "Brief.docx", "Foto.HEIC", "plan.xlsx" }) Assert.True(Dateifrage.IstDokument(n), n);
        foreach (var n in new[] { ".DS_Store", "~$Brief.docx", "x.log", "los.cmd", "ohne", "a.sqlite" }) Assert.False(Dateifrage.IstDokument(n), n);
    }
}
