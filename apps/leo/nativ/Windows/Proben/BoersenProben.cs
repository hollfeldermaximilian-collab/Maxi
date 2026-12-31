using System.Net;

namespace Leo.Proben;

/// <summary>Hinaus geht nur, was auf der Liste steht; Pausen der Quelle kommen als Zahl zurück.</summary>
public sealed class BoersenProben
{
    private sealed class Quelle(Func<HttpResponseMessage> f) : HttpMessageHandler
    {
        public readonly List<HttpRequestMessage> Rufe = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage a, CancellationToken c) { Rufe.Add(a); return Task.FromResult(f()); }
    }

    [Theory]
    [InlineData("/v7/finance/spark?symbols=%5EGDAXI,SAP.DE&range=1d&interval=15m")]
    [InlineData("/v8/finance/chart/%5EGDAXI?range=1y&interval=1d")]
    [InlineData("/v8/finance/chart/GC%3DF?range=5d&interval=1d")]
    [InlineData("/v1/finance/search?q=M%C3%BCnchener%20R%C3%BCck&quotesCount=6")]
    [InlineData("/ws/fundamentals-timeseries/v1/finance/timeseries/AAPL?symbol=AAPL&type=annualTotalRevenue&period1=1&period2=2")]
    public void Vorgesehenes(string pfad)
    {
        var u = Boerse.Adresse(pfad);
        Assert.NotNull(u);
        Assert.Equal("query1.finance.yahoo.com", u.Host);
        Assert.Equal("https", u.Scheme);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("/v1/test/getcrumb")]
    [InlineData("/v7/finance/quote?symbols=AAPL")]
    [InlineData("/v8/finance/chart/../../v1/test/getcrumb")]
    [InlineData("/v8/finance/chart/%2e%2E/x")]
    [InlineData("https://example.com/v8/finance/chart/AAPL")]
    [InlineData("@example.com/v8/finance/chart/AAPL")]
    [InlineData(".example.com/v8/finance/chart/AAPL")]
    [InlineData(":8080/v8/finance/chart/AAPL")]
    [InlineData("//example.com/v8/finance/chart/AAPL")]
    [InlineData("/v8/finance/chart/AAPL\r\nX: y")]
    [InlineData("/v8/finance/chart/AAPL\n")]
    [InlineData("/v8/finance/chart/AA PL")]
    [InlineData("/v8/finance/chart/a@b")]
    [InlineData("/v8/finance/chart/a#b")]
    [InlineData("/v8/finance/chart/a\\b")]
    public async Task AllesAndereBleibtHier(string? pfad)
    {
        Assert.Null(Boerse.Adresse(pfad));
        var q = new Quelle(() => new(HttpStatusCode.OK));
        Assert.Equal("nicht_erlaubt", (await Assert.ThrowsAsync<LeoFehler>(() => new Boerse(q).Lies(pfad))).Code);
        Assert.Empty(q.Rufe);
    }

    [Fact] public void ZuLangGehtNichtHinaus() => Assert.Null(Boerse.Adresse("/v8/finance/chart/" + new string('A', 4000)));

    [Fact] public async Task GibtDieAntwortWeiter()
    {
        var q = new Quelle(() => new(HttpStatusCode.OK) { Content = new StringContent("{\"a\":1}") });
        var w = await new Boerse(q).Lies("/v8/finance/chart/%5EGDAXI?range=1y&interval=1d");
        Assert.Equal(200, w["status"].Ganz);
        Assert.Equal("{\"a\":1}", w["text"].Text);
        Assert.Null(w["warte"].Zahl);
        var r = Assert.Single(q.Rufe);
        Assert.Equal(HttpMethod.Get, r.Method);
        Assert.Equal("https://query1.finance.yahoo.com/v8/finance/chart/%5EGDAXI?range=1y&interval=1d", r.RequestUri!.AbsoluteUri);
        Assert.False(r.Headers.Contains("Cookie"));
        Assert.Equal("Mozilla/5.0 (compatible; LEO/1.0)", string.Join(' ', r.Headers.GetValues("User-Agent")));
    }

    [Fact] public async Task ReichtPausenDurch()
    {
        var q = new Quelle(() => { var a = new HttpResponseMessage(HttpStatusCode.TooManyRequests) { Content = new StringContent("Too Many Requests") }; a.Headers.TryAddWithoutValidation("Retry-After", "90"); return a; });
        var w = await new Boerse(q).Lies("/v7/finance/spark?symbols=SAP.DE");
        Assert.Equal(429, w["status"].Ganz);
        Assert.Equal(90, w["warte"].Ganz);
        Assert.Equal("", w["text"].Text);
    }

    [Fact] public async Task OhneNetzStehtDerGrundDa()
    {
        var q = new Quelle(() => throw new HttpRequestException("weg"));
        Assert.Equal("Yahoo Finance antwortet gerade nicht.", (await Assert.ThrowsAsync<LeoFehler>(() => new Boerse(q).Lies("/v7/finance/spark?symbols=SAP.DE"))).Message);
    }
}
