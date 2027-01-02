using System.Buffers.Binary;

namespace Leo.Proben;

/// <summary>Dieselben Prüfungen wie in <c>GrundTests.swift</c>: Rufwort, Sprechpause, Satzteilung, Fluss, Stimmwahl, Klang.</summary>
public class HoerProben
{
    [Fact]
    public void RufwortAmAnfang()
    {
        Assert.Equal("wie wird das Wetter?", Rufwort.Rest("Hey Leo, wie wird das Wetter?"));
        Assert.Equal("", Rufwort.Rest("hey lio"));
        Assert.Equal("ruf Papa an", Rufwort.Rest("Helio ruf Papa an"));
        foreach (var t in new[] { "Leonie ist geladen", "Hey Leon, komm mal", "Hey Leonie", "Ich sagte hey Leo", "Leo ist ein Sternzeichen", "Hey Leute", "" }) Assert.Null(Rufwort.Rest(t));
        Assert.True(Rufwort.Enthalten("und dann hey Leo wie spät"));
        Assert.False(Rufwort.Enthalten("Die Aktion läuft, hey Leute"));
        Assert.False(Rufwort.Enthalten("Hey Leonie"));
        // Verhört zählt nur, wenn der Baustein den Ruf schon gehört hat.
        Assert.True(Rufwort.Enthalten("Hey Lia, wie spät ist es"));
        Assert.Null(Rufwort.ImText("Hey Lia, wie spät ist es"));
        Assert.Equal("wie spät ist es", Rufwort.Ohne("Hey Lia, wie spät ist es"));
    }
    [Fact]
    public void RufwortImText()
    {
        Assert.Equal("wie spät ist es?", Rufwort.ImText("Moment. Hey Leo, wie spät ist es?"));
        Assert.Equal("", Rufwort.ImText("Ja! Hey, Lio"));
        foreach (var t in new[] { "Dann sage ich hey Leo und er antwortet.", "Das ist gut. Er heißt Leo.", "" }) Assert.Null(Rufwort.ImText(t));
        foreach (var (t, r) in new[] { ("Hey Leo, wie ist das Wetter?", "wie ist das Wetter?"), ("und so weiter hey Leo stell einen Timer", "stell einen Timer"), ("Heile, ruf Papa an", "ruf Papa an"), ("Hey, leg, was steht heute an?", "was steht heute an?"), ("Hey", ""), ("Wie spät ist es?", "Wie spät ist es?"), ("Ihr Termin um neun", "Ihr Termin um neun") }) Assert.Equal(r, Rufwort.Ohne(t));
        foreach (var t in new[] { "und dann sind wir gestern noch", "Die Regierung hat heute beschlossen dass", "das haben wir hier hin gestellt" }) Assert.True(Rufwort.Mitten(t), t);
        foreach (var t in new[] { "", "Hey", "Hey Leo", "wie bitte", "und so weiter hey Leo", "ich komme gleich hey", "ja gut bis dann hei lio" }) Assert.False(Rufwort.Mitten(t), t);
    }
    [Fact]
    public void Sprechpausen()
    {
        var s = new Sprechpause(0.06, 0.5);
        List<bool> lauf(double db, double sek) => [.. Enumerable.Range(0, (int)Math.Round(sek / 0.02)).Select(_ => s.Nimm(db, 0.02)).Where(m => m is not null).Select(m => m!.Value)];
        Assert.Empty(lauf(-60, 1));
        Assert.Equal([true], lauf(-30, 0.6));
        Assert.Empty(lauf(-60, 0.3));
        Assert.Empty(lauf(-30, 0.3));
        Assert.Equal([false], lauf(-60, 0.7));
        Assert.Empty(lauf(-30, 0.02));
        lauf(-60, 0.6);
        Assert.True(lauf(-40, 30)[0]);

        var l = new Sprechpause();
        for (var i = 0; i < 2000; i++) l.Nimm(-45, 0.02);
        Assert.InRange(l.Grund, -57, -33);

        var p = new Sprechpause(ende: 0.5);
        for (var i = 0; i < 400; i++) p.Nimm(-44, 0.02);
        Assert.False(p.Spricht);
        Assert.InRange(p.Grund, -45, -43);
        Assert.Null(p.Nimm(-20, 0.02)); Assert.Null(p.Nimm(-20, 0.02)); Assert.True(p.Nimm(-20, 0.02));
        p.VonVorn(0.5);
        for (var i = 0; i < 50; i++) Assert.Null(p.Nimm(-44, 0.02));

        var g = new Sprechpause(ende: 0.5);
        for (var i = 0; i < 30; i++) g.Nimm(-60, 0.02);
        for (var i = 0; i < 30; i++) g.Nimm(-20, 0.02);
        Assert.True(g.Spricht);
        g.Ende = 1.5;
        for (var i = 0; i < 50; i++) Assert.Null(g.Nimm(-60, 0.02));
        g.Ende = 0.5;
        Assert.False(g.Nimm(-60, 0.02));
    }
    [Fact]
    public void RingBehaeltDasEnde()
    {
        var r = new Ringpuffer(5);
        r.Nimm([1, 2, 3, 4, 5, 6, 7]); Assert.Equal([3, 4, 5, 6, 7], r.Inhalt);
        r.Behalte(2); Assert.Equal([6, 7], r.Inhalt);
        r.Nimm([8]); Assert.Equal([6, 7, 8], r.Inhalt);
        r.Behalte(9); Assert.Equal([6, 7, 8], r.Inhalt);
        r.Leere(); Assert.Empty(r.Inhalt);
    }
    [Fact]
    public void GeduldUndEcho()
    {
        foreach (var t in new[] { "Stopp", "Hey Leo, mach das Licht an", "Wie wird das Wetter morgen?", "Stell einen Timer auf zehn Minuten", "Ja." }) Assert.True(Geduld.Sekunden(t) < 0.6, t);
        foreach (var t in new[] { "Erinnere mich daran, dass", "Ruf mal bitte die", "Schreib Mama, ich komme später und", "Hey Leo, stell" }) Assert.True(Geduld.Sekunden(t) > 1.2, t);
        Assert.Equal(0.7, Geduld.Sekunden("Hey Leo"));
        Assert.Equal(0.7, Geduld.Sekunden("Was hältst du von der Idee"));
        const string gesagt = "Morgen wird es in München sonnig, bei höchstens zweiundzwanzig Grad. Abends ziehen Wolken auf.";
        foreach (var t in new[] { "wird es in München sonnig bei höchstens", "Es in München sonnig bei höchsten zweiundzwanzig gerade" }) Assert.True(Echo.IstEigenes(t, gesagt), t);
        foreach (var t in new[] { "Stopp", "Nein, ich meinte Hamburg", "Und in Berlin?", "Wie wird es denn morgen in Hamburg", "" }) Assert.False(Echo.IstEigenes(t, gesagt), t);
        Assert.False(Echo.IstEigenes("Hallo", ""));
    }

    private static IEnumerable<string> Texte(IEnumerable<Saetze.Stueck> s) => s.Select(x => x.Text);
    [Fact]
    public void Teilen()
    {
        const string t = "Guten Abend. Morgen, am 3. Mai, steht z. B. Dr. Berger an! Um 9. Dann nichts?\nZweiter Absatz";
        var s = Saetze.Teile(t);
        Assert.Equal(["Guten Abend.", "Morgen, am 3. Mai, steht z. B. Dr. Berger an!", "Um 9.", "Dann nichts?", "Zweiter Absatz"], Texte(s));
        Assert.All(s, x => Assert.Equal(x.Text, t[x.Von..x.Bis]));
        var lang = string.Concat(Enumerable.Repeat("Das ist ein sehr langer Satz, der kein Ende nimmt, ", 20));
        s = Saetze.Teile(lang);
        Assert.True(s.Count > 3 && s.All(x => x.Text.Length <= 221));
        Assert.Equal(lang.Trim(), string.Join(' ', Texte(s)));
        Assert.Equal(1000, Texte(Saetze.Teile(new('x', 1000))).Sum(x => x.Length));
        Assert.Empty(Saetze.Teile("."));
        Assert.Empty(Saetze.Teile(""));
        Assert.Equal(["你好。", "请给我一杯水！", "谢谢"], Texte(Saetze.Teile("你好。请给我一杯水！谢谢")));
        const string birnen = "Äpfel 😀 und Birnen.";
        var b = Saetze.Teile(birnen)[0];
        Assert.Equal(0, Saetze.Stelle(b, 0));
        Assert.Equal(b.Bis, Saetze.Stelle(b, 1));
        for (var i = 0; i <= 20; i++) { var n = Saetze.Stelle(b, i / 20.0); Assert.True(n == 0 || n == b.Bis || birnen[n - 1] == ' '); }
    }
    [Fact]
    public void PausenPassenZumSatzzeichen()
    {
        Assert.Equal([0.407, 0.453, 0.377, 0.64, 0.2], Saetze.Teile("Guten Abend. Wie geht es? „Gut!“ Ein Absatz\nund Schluss").Select(x => Math.Round(x.Pause, 3)));
        var lang = Saetze.Teile("Wir fahren am Morgen los, damit wir den Zug noch erreichen, der um halb neun am Gleis vier abfährt.", 60);
        Assert.Equal(["Wir fahren am Morgen los, damit wir den Zug noch erreichen,", "der um halb neun am Gleis vier abfährt."], Texte(lang));
        Assert.Equal(0.18, lang[0].Pause);
        Assert.False(Fluss.Satz(Fluss.Pause(0.18, 0.6)));
        Assert.True(Fluss.Satz(Fluss.Pause(0.3, 1.4)));
        // Die stillen Ränder der Stücke zählen mit.
        Assert.Equal(0.4, Fluss.Pause(0.5, 1.12), 1e-9);
        // Die Anrede steht nie allein.
        Assert.Equal("Das Wetter ist heute wirklich schön, Sörr,", Saetze.Teile("Das Wetter ist heute wirklich schön, Sörr, aber am Abend ziehen Wolken auf und es regnet.", 45)[0].Text);
        // Ohne Komma trennt ein Bindewort, und die Ränder greifen ineinander.
        var ohne = Saetze.Teile("Der Techniker prüft heute die Heizung im Keller und danach schaut er sich noch die Lüftung an.", 70);
        Assert.Equal(["Der Techniker prüft heute die Heizung im Keller", "und danach schaut er sich noch die Lüftung an."], Texte(ohne));
        Assert.True(ohne[0].Pause < 0);
        const string satz = "Der Zug fährt um acht Uhr zehn am Gleis vier ab, er hält unterwegs in drei Städten, und er kommt gegen elf Uhr in Berlin an, wo Sie bequem umsteigen können.";
        var s = Saetze.Teile(satz + " " + satz, zuerst: 110);
        Assert.Equal(3, s.Count);
        Assert.True(s[0].Text.Length <= 111);
        Assert.Equal(satz, s[2].Text);
    }
    [Fact]
    public void SatzzeichenSindZuHoeren()
    {
        double[] pausen(string t) => [.. Satzzeichen.Lies(t).Luft.Select(x => Math.Round(x.Pause, 2))];
        Assert.Equal([0.37, 0.45, 0.3, 0.18], pausen("Ja. Geht das? Gut: Morgen kommt er, und dann reden wir."));
        // Vor der Anrede fast keine, in der Aufzählung eine kurze, nach einem langen Satz eine längere.
        Assert.Equal([0.04], pausen("Guten Tag, Sürr."));
        Assert.Equal("Guten Tag, Sürr.", Satzzeichen.Lies("Guten Tag, Sürr.").Text);
        Assert.Equal([0.12, 0.12], pausen("Auf der Liste stehen Brot, Milch, Eier und Käse."));
        Assert.True(Satzzeichen.Ruhe('.', 80) > Satzzeichen.Ruhe('.', 12) + 0.08);
        Assert.Equal("Kurz gesagt:. Es lohnt sich.", Satzzeichen.Lies("Kurz gesagt: Es lohnt sich.").Text);
        Assert.Equal("Morgen kommt er;, und dann reden wir.", Satzzeichen.Lies("Morgen kommt er, und dann reden wir.").Text);
        Assert.Equal("Auf der Liste stehen Brot, Milch, Eier und Käse.", Satzzeichen.Lies("Auf der Liste stehen Brot, Milch, Eier und Käse.").Text.Replace(";,", ","));
        Assert.All(["Das sind 3,5 Prozent.", "Nur ein Satz.", "Das ist z. B. heute so.", "Guten Tag Dr. Berger."], t => Assert.Empty(pausen(t)));
        // Auch schnell gesprochen bleiben die Pausen hörbar.
        Assert.True(Satzzeichen.Lies("Morgen kommt er, und dann reden wir. Gut.", 1.6).Luft[0].Pause > 0.14);
        // Die Pause gehört zum Zeichen und nicht zum Knacken eines Mitlauts.
        Assert.Equal(new Dictionary<int, int> { [1] = 0 }, Satzzeichen.Zuordnen([(0.5, 0.57), (1.5, 1.9), (2.6, 2.67)], [new(15, 0.33)], 3.4, 32));
        // Eine Sekunde Ton, 0,15 Sekunden Stille, eine Sekunde Ton: Die Stille kommt auf ihr Maß, der Ton bleibt.
        const int rate = 44_100;
        float[] laut = [.. Enumerable.Repeat(0.5f, rate)], ton = [.. laut, .. new float[rate * 15 / 100], .. laut];
        double atme(float[] x, double? pause) => Satzzeichen.Atme(x, rate, pause is { } p ? [new(10, p)] : [], 20).Length / (double)rate;
        Assert.Equal(2.515, atme(ton, 0.6), 0.006);
        Assert.Equal(2.12, atme(ton, 0.1), 0.006);
        Assert.Equal(2.075, atme(ton, null), 0.006);
        Assert.Equal(2 * rate, Satzzeichen.Atme(ton, rate, [new(10, 0.6)], 20).Count(x => x == 0.5f));
        // Ein Satzende ganz ohne Stille bekommt seine Pause an der leisesten Stelle, ein Komma nicht, und mitten im lauten Ton geschieht nichts.
        float[] fast = [.. laut, .. Enumerable.Repeat(0.01f, 1323), .. laut];
        Assert.Equal(2.525, atme(fast, 0.5), 0.006);
        Assert.Equal(2.03, atme(fast, 0.18), 0.001);
        Assert.Equal(2, atme([.. laut, .. laut], 0.5));
    }
    [Fact]
    public void NahtUndTempo()
    {
        var t = Enumerable.Repeat(0.5f, 44_100).ToArray();
        var p = Klang.Naht(t, 0.26, 44_100);
        Assert.Equal((44_100 + 11_466, 11_466, 0f), (p.Ton.Length, p.Pause, p.Ton[^1]));
        var k = Klang.Naht(t, -0.055, 44_100);
        Assert.Equal((44_100 - 2426, 0), (k.Ton.Length, k.Pause));
        Assert.InRange(k.Ton[^1], -0.001f, 0.001f);
        Assert.Empty(Klang.Naht([], -0.055, 44_100).Ton);
        const string satz = "Morgen um halb zehn ist noch nichts eingetragen.";
        Assert.Equal(1, Fluss.Takt(satz, 3.41), 0.01);
        Assert.Equal(0.937, Fluss.Takt(satz, 3.8), 0.01);
        Assert.True(Fluss.Takt(satz, 3) > 1.05);
        Assert.Equal((1.15, 0.88, 1.0), (Fluss.Takt(satz, 1), Fluss.Takt(satz, 30), Fluss.Takt(satz, 0)));
        Assert.Equal((0.3, 0.0), (Fluss.Raum(1.8), Fluss.Raum(3.4)));
    }
    /// <summary>Spielt eine Rede nach: ein Rechner, der <paramref name="je"/> Sekunden je Sekunde Ton braucht, und ein Band.</summary>
    private static (double Beginn, List<double> Still) Spiele(double[] dauern, double je, double pause = 0.44)
    {
        double uhr = 0, bandEnde = -1, beginn = -1;
        List<double> da = [], still = [];
        var naechstes = 0;
        foreach (var d in dauern) da.Add(uhr += je * (d + Fluss.Rand));
        for (var t = 0d; naechstes < dauern.Length && t < 200; t += 0.02)
            while (naechstes < dauern.Length && da[naechstes] <= t)
            {
                var steht = bandEnde < t + 0.03;
                var offen = da.FindIndex(x => x > t);
                var seit = offen < 0 ? t : offen == 0 ? 0 : da[offen - 1];
                var p = Fluss.Plan([.. Enumerable.Range(naechstes, dauern.Length - naechstes).Select(i => new Fluss.Stueck(dauern[i], pause, da[i] <= t))], je, t - seit, steht ? 0 : bandEnde - t, !steht && beginn >= 0);
                if (steht && p.Warte > 0.04) break;
                var von = steht ? t : bandEnde + p.Atem;
                if (beginn < 0) beginn = von; else still.Add(von - bandEnde + pause);
                bandEnde = von + dauern[naechstes++] + pause;
            }
        return (beginn, still);
    }
    [Fact]
    public void KeinHaken()
    {
        double[] rede = [1.8, 3.2, 2.4, 4.1, 2.9, 3.6];
        foreach (var je in new[] { 0.1, 0.2, 0.4 })
        {
            var r = Spiele(rede, je);
            Assert.True(r.Beginn < je * (rede[0] + Fluss.Rand) + 0.05);
            Assert.Equal(5, r.Still.Count);
            Assert.True(r.Still.Max() < 0.45);
        }
        var vorher = 0d;
        foreach (var je in new[] { 0.8, 0.9, 1, 1.15, 1.3 })
        {
            var r = Spiele(rede, je);
            Assert.Equal(5, r.Still.Count);
            Assert.True(r.Still.Max() < 0.44 + Fluss.Atem + 0.061, $"keine Lücke bei Faktor {je}");
            Assert.True(r.Beginn >= vorher && r.Beginn < je * rede.Sum(d => d + Fluss.Rand));
            vorher = r.Beginn;
        }
        Assert.Equal((0, 0), Fluss.Plan([new(2, 0.44, true)], 2));
        Assert.Equal(0, Fluss.Plan([], 1).Warte);
    }

    /// <summary>Drei Sprecher, Tabellen 2×2 und 1×2, Werte zum Nachrechnen.</summary>
    private static byte[] Stile()
    {
        var d = new byte[48 + 18 * 4];
        long[] kopf = [3, 2, 2, 3, 1, 2];
        float[] z = [1, 2, 3, 4, 10, 20, 30, 40, 100, 200, 300, 400, 5, 6, 50, 60, 500, 600];
        for (var i = 0; i < 6; i++) BinaryPrimitives.WriteInt64LittleEndian(d.AsSpan(i * 8), kopf[i]);
        for (var i = 0; i < z.Length; i++) BinaryPrimitives.WriteSingleLittleEndian(d.AsSpan(48 + i * 4), z[i]);
        return d;
    }
    [Fact]
    public void Mischen()
    {
        var w = new Stimmwahl(Wert.Lies("""{"stimmen":[{"name":"Leo","klang":{"0":0.5,"2":0.5}},{"name":"Tiefer","klang":{"1":1}}],"rechnen":{"app":{"schritte":6}}}"""));
        Assert.Equal((6, 1.0), (w.Schritte, w.Tempo));
        var neu = w.Datei(Stile());
        Assert.Equal([2, 0, 0, 0, 0, 0, 0, 0], neu[..8]);
        Assert.Equal([50.5f, 101, 151.5f, 202, 10, 20, 30, 40, 252.5f, 303, 50, 60], Enumerable.Range(0, (neu.Length - 48) / 4).Select(i => BinaryPrimitives.ReadSingleLittleEndian(neu.AsSpan(48 + i * 4))));
        Assert.Equal((1, 0, 0), (w.Nummer("tiefer"), w.Nummer(7), w.Nummer(default)));
        Assert.Throws<LeoFehler>(() => new Stimmwahl(Wert.Lies("""{"stimmen":[{"name":"Leo","klang":{"9":1}}]}""")).Datei(Stile()));
        var gut = new Stimmwahl(Wert.Lies("""{"stimmen":[{"klang":{"0":1}}]}"""));
        Assert.Throws<LeoFehler>(() => gut.Datei(Stile()[..^1]));
        Assert.Throws<LeoFehler>(() => gut.Datei([.. Enumerable.Repeat((byte)255, 400)]));
        Assert.Throws<LeoFehler>(() => new Stimmwahl(Wert.Lies("""{"stimmen":[]}""")));
    }
    private static float[] Welle(double f, int n = 44_100, double s = 0.2, double rate = 44_100) => [.. Enumerable.Range(0, n).Select(i => (float)(s * Math.Sin(2 * Math.PI * f * i / rate)))];
    private static double Staerke(IEnumerable<float> x) => Math.Sqrt(x.Average(v => (double)v * v));
    [Fact]
    public void KlangStimmt()
    {
        var t = Welle(200, s: 1);
        foreach (var h in new[] { 0.88, 1.16 })
        {
            var k = Klang.Hoeher(t, h);
            Assert.Equal(44_100 / h, k.Length, 2.0);
            Assert.Equal(200 * h, Enumerable.Range(1, k.Length - 1).Count(i => k[i - 1] < 0 && k[i] >= 0) / (k.Length / 44_100.0), 1.5);
        }
        var still = new float[22_050];
        // Leise und laut rücken zusammen, ohne dass Rauschen hochkommt.
        foreach (var (s, soll) in new[] { (0.05, 0.106), (0.2, 0.176), (0.9, 0.382) })
        {
            var k = Klang.Schliff([.. still, .. Welle(200, s: s), .. still], 44_100);
            Assert.Equal(44_100, k.Length, 5000.0);
            Assert.True(k.Max(Math.Abs) < 0.95);
            Assert.Equal(soll, Staerke(k[4000..40_000]), 0.01);
            Assert.Equal((0f, 0f), (k[0], k[^1]));
        }
        Assert.Empty(Klang.Schliff(still, 44_100));
        Assert.Empty(Klang.Schliff([], 44_100));
        Assert.Equal(49_000, Klang.Schliff(Welle(200), 44_100, 0.9, [2.5, -2]).Length, 300.0);
        Assert.Equal([1, 2], Klang.Hoeher([1, 2], 1.1));
    }
    [Fact]
    public void WandlerHaeltTonUndLaenge()
    {
        foreach (var von in new[] { 48_000.0, 44_100, 8_000 })
        {
            var w = new Wandler(von, 16_000);
            List<float> aus = [];
            foreach (var s in Welle(440, (int)von, rate: von).Chunk(441)) aus.AddRange(w.Nimm(s));
            Assert.Equal(16_000, aus.Count, 40.0);
            Assert.Equal(440, Enumerable.Range(1, aus.Count - 1).Count(i => aus[i - 1] < 0 && aus[i] >= 0), 3.0);
            Assert.Equal(0.2 / Math.Sqrt(2), Staerke(aus.Skip(1000)), 0.005);
        }
        // Was über der neuen Grenze liegt, darf nicht als falscher Ton zurückkommen.
        Assert.True(Staerke(new Wandler(48_000, 16_000).Nimm(Welle(12_000, 48_000, rate: 48_000)).Skip(1000)) < 0.002);
    }
    [Fact]
    public void BandSpieltHaeltUndVerwirft()
    {
        var b = new Band();
        var aus = new float[4410];
        Assert.Equal(0, b.Schreibe(Enumerable.Repeat(0.5f, 44_100).ToArray()));
        b.Spiele(aus);
        Assert.Equal((4410, 0.9, 0.5f), (b.Stelle, b.Vorrat, aus[100]));
        b.Halte(true); b.Spiele(aus);
        var steht = b.Stelle;
        Assert.InRange(steht, 4410 + 500, 4410 + 560);
        b.Spiele(aus);
        Assert.Equal((steht, 0f), (b.Stelle, aus.Max()));
        b.Halte(false); b.Spiele(aus);
        Assert.True(b.Stelle > steht && aus[^1] > 0.49f);
        b.Verwirf();
        Assert.Equal(0, b.Vorrat);
        b.Spiele(aus);
        Assert.Equal(0, aus[^1]);
        b.Schreibe([0.25f, 0.25f]); b.Spiele(aus);
        Assert.Equal((0.25f, 0f), (aus[0], aus[2]));
        // Nie so viel, dass Ungespieltes überschrieben würde.
        var n = 0; while (b.Schreibe(new float[44_100]) is not null) n++;
        Assert.InRange(n, 85, 95);
    }
}
