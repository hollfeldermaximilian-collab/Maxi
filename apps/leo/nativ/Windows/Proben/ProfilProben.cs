using System.Net;

namespace Leo.Proben;

/// <summary>Das Profil öffnet nur das richtige Kennwort. Prüfsatz und Person sind erfunden; verpackt hat ihn profil/kiste.py.</summary>
public sealed class ProfilProben
{
    private const string Kiste = """{"leo":"profil","v":1,"runden":600000,"salz":"WCoIuIo2ggFHCGYcGrOHWA==","wege":[{"n":"AAAAAAAAAAAAAAAA","c":"krF6ig+z1RCHi5tQvx+r4nOKaAkFVEwrZerWyWthk3qsO8Nzy2Cz0u3nDPXlSW8d"},{"n":"DpvyAavG3SmtCQ1K","c":"krF6ig+z1RCHi5tQvx+r4nOKaAkFVEwrZerWyWthk3qsO8Nzy2Cz0u3nDPXlSW8d"}],"inhalt":{"n":"O2WJPzX4PQtJnz3+","c":"nGLHbsEFoneighOWfFlQ2GlsF6LhY/nIb3NdNIvC+SuzSORELm3dEkzJYhxpUzZTr9eGymTHtXjB5HTRFKgl9qWmGUSvSDZCaw/MbsOIZhk="}}""";
    private sealed class Quelle(HttpStatusCode stand, string text) : HttpMessageHandler
    {
        public readonly List<HttpRequestMessage> Rufe = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage a, CancellationToken c) { Rufe.Add(a); return Task.FromResult(new HttpResponseMessage(stand) { Content = new StringContent(text) }); }
    }

    [Theory]
    [InlineData("abcde-fghjk-mnpqr-stuvw", true)]
    [InlineData(" ABCDE fghjk mnpqrstuvw ", true)]
    [InlineData("abcde-fghjk-mnpqr-stuvx", false)]
    [InlineData("", false)]
    public void Kennwort(string wort, bool gut) => Assert.Equal(gut ? "Erika Beispiel" : null, Profilkiste.Oeffne(Wert.Lies(Kiste), wort)?["felder"]["name"].Text);

    [Fact]
    public void VeraendertesBleibtZu()
    {
        Assert.Null(Profilkiste.Oeffne(Wert.Lies(Kiste.Replace("nGLHbs", "nGLHbt")), "abcde-fghjk-mnpqr-stuvw"));
        Assert.Null(Profilkiste.Oeffne(Wert.Lies("""{"v":1,"runden":600000,"salz":"kein b64","wege":[]}"""), "abcde-fghjk-mnpqr-stuvw"));
        Assert.Null(Profilkiste.Oeffne(Wert.Lies(Kiste.Replace("600000", "1")), "abcde-fghjk-mnpqr-stuvw"));
    }

    [Theory]
    [InlineData("a/b", "main", true)]
    [InlineData("a/b", "claude/x-1", true)]
    [InlineData("a/../b", "main", false)]
    [InlineData("a/b", "../../x/y/main", false)]
    [InlineData("a/b", "main?x=1", false)]
    [InlineData("a", "main", false)]
    [InlineData(null, null, false)]
    public void Adresse(string? ablage, string? zweig, bool gut) => Assert.Equal(gut ? $"https://raw.githubusercontent.com/{ablage}/{zweig}/apps/leo/profil/profil.leo" : null, Profilkiste.Adresse(ablage, zweig)?.ToString());

    [Fact]
    public async Task Ablauf()
    {
        var q = new Quelle(HttpStatusCode.OK, Kiste);
        var a = Wert.O(("wort", "abcde-fghjk-mnpqr-stuvw"), ("ablage", "a/b"), ("zweig", "z"));
        Assert.Equal("34", (await new Profilkiste(q).Lies(a))["profil"]["felder"]["alter"].Text);
        // Das Kennwort verlässt das Gerät nicht.
        Assert.DoesNotContain("abcde", Assert.Single(q.Rufe).ToString());
        Assert.Equal("kennwort", (await Assert.ThrowsAsync<LeoFehler>(() => new Profilkiste(q).Lies(Wert.O(("wort", "falsch-falsch"), ("ablage", "a/b"), ("zweig", "z"))))).Code);
        Assert.Equal("nicht_da", (await Assert.ThrowsAsync<LeoFehler>(() => new Profilkiste(new Quelle(HttpStatusCode.NotFound, "")).Lies(a))).Code);
        Assert.Equal("nicht_da", (await Assert.ThrowsAsync<LeoFehler>(() => new Profilkiste(q).Lies(Wert.O(("wort", "x"))))).Code);
    }
}
