namespace Leo;

/// <summary>Sagt der Seite Bescheid, wenn in einem genannten Ordner eine fertige Datei dazukommt. Sieht nur Namen und Größe, nur in den Ordnern, um die der Nutzer gebeten hat, nie in deren Unterordnern.</summary>
internal sealed class Ordnerdienst : IDisposable
{
    private sealed record Wache(string Ort, string Pfad, Ordnerblick Blick);
    private readonly System.Threading.Timer takt;
    private readonly Lock sperre = new();
    private List<Wache> wachen = [];
    private bool dran;

    public Ordnerdienst(Huelle h)
    {
        takt = new(_ => Sieh(h), null, Timeout.Infinite, Timeout.Infinite);
        // Die ganze Liste auf einmal: Was nicht mehr darin steht, wird nicht mehr angesehen.
        h.Biete("ordner.wache", async a =>
        {
            var (wo, neu, l) = (Dateidienst.Eigene(), new List<Wache>(), new List<Wert>());
            foreach (var ort in a["orte"].Elemente.Select(w => w.Text).OfType<string>().Take(6))
            {
                var pfad = await Dateidienst.Ziel(ort, wo);
                Wache? alt;
                lock (sperre) alt = wachen.Find(w => w.Ort == ort && w.Pfad == pfad);
                if (alt is null) { alt = new(ort, pfad, new()); alt.Blick.Sieh(Inhalt(pfad)); }
                neu.Add(alt);
                l.Add(Wert.O(("ort", ort), ("name", Path.GetFileName(pfad)), ("laufend", Directory.EnumerateFiles(pfad).Count(p => Ordnerblick.Unfertig(p)))));
            }
            lock (sperre) wachen = neu;
            var ms = neu.Count > 0 ? 3000 : Timeout.Infinite;
            takt.Change(ms, ms);
            return Wert.O(("orte", l));
        });
    }
    private static IEnumerable<(string, long)> Inhalt(string pfad) => new DirectoryInfo(pfad).EnumerateFiles().Where(f => (f.Attributes & (FileAttributes.Hidden | FileAttributes.System)) == 0).Select(f => (f.Name, f.Length));

    private void Sieh(Huelle h)
    {
        List<Wache> l;
        lock (sperre) { if (dran) return; dran = true; l = wachen; }
        try
        {
            foreach (var w in l)
                try
                {
                    var neu = w.Blick.Sieh(Inhalt(w.Pfad));
                    if (neu.Count > 0) h.MeldeSpaeter("ordner.neu", Wert.O(("ort", w.Ort), ("name", Path.GetFileName(w.Pfad)), ("zahl", neu.Count), ("dateien", Wert.Liste(neu.Take(20).Select(d => Wert.O(("name", d.Name), ("groesse", d.Groesse)))))));
                }
                // Stick abgezogen, Ordner umbenannt: Beim nächsten Mal wieder.
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        finally { lock (sperre) dran = false; }
    }
    public void Dispose() => takt.Dispose();
}
