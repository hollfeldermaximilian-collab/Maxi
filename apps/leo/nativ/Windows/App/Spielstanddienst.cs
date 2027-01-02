using System.Diagnostics;

namespace Leo;

/// <summary>
/// Sichert Spielstände und holt sie zurück: <c>spielstand.finde</c>, <c>.sichern</c>, <c>.liste</c>, <c>.zurueck</c>, <c>.zeigen</c>. Die Seite nennt nur ein Spiel aus der Liste und eine Sicherung, nie einen Ort.
/// Kopien liegen in den Dokumenten. Vor dem Zurückholen wird der jetzige Stand immer selbst gesichert.
/// </summary>
internal static class Spielstanddienst
{
    private static string Ziel => Path.Combine(Orte.Bekannt("Documents") ?? Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), Spielstand.Haus);
    private static readonly SemaphoreSlim einer = new(1);

    public static void Biete(Huelle h, Spieldienst spiele)
    {
        h.Biete("spielstand.finde", a => Mit(spiele, a, s =>
        {
            var o = Suche(s);
            var u = Spielstand.Miss(o);
            return Wert.O(("name", s.Name), ("orte", Wert.Liste(o.Select(x => (Wert)x.Wo).Distinct())), ("zahl", u.Zahl), ("groesse", u.Groesse), ("zuletzt", u.Zuletzt is { } z ? Ms(z) : default(Wert)), ("wolke", Wolke(o)));
        }));
        h.Biete("spielstand.sichern", a => Mit(spiele, a, s =>
        {
            var (o, selbst) = (Suche(s), a["selbst"].Ja == true);
            if (selbst && Spielstand.Liste(Ziel, s.Name).FirstOrDefault() is { } alt && Spielstand.Gleich(alt, Spielstand.Miss(o))) return Wert.O(("name", s.Name), ("gleich", true), ("stand", alt.Kennung));
            var k = Spielstand.Sichere(Ziel, s.Name, o, DateTime.Now, selbst ? "selbst" : "nutzer");
            if (selbst) Spielstand.Raeume(Ziel, s.Name);
            return Als(k);
        }));
        h.Biete("spielstand.liste", a => Mit(spiele, a, s => Wert.O(("name", s.Name), ("staende", Wert.Liste(Spielstand.Liste(Ziel, s.Name).Select(Als))))));
        h.Biete("spielstand.zurueck", a => Mit(spiele, a, s =>
        {
            var k = Spielstand.Liste(Ziel, s.Name).Find(k => k.Kennung == a["stand"].Wort) ?? throw LeoFehler.NichtDa("Diese Sicherung gibt es nicht mehr.");
            if (spiele.LaeuftGerade(s)) throw LeoFehler.Fehler($"{s.Name} läuft noch. Beende es erst, sonst überschreibt es den Stand gleich wieder.");
            var o = Suche(s);
            // Der jetzige Stand kann der bessere sein. Erst wenn er gesichert ist, wird getauscht.
            var vorher = Spielstand.Miss(o).Zahl > 0 ? Spielstand.Sichere(Ziel, s.Name, o, DateTime.Now, "vorher") : null;
            var n = Spielstand.HolZurueck(k, p => o.Any(x => x.Pfad.Equals(p, StringComparison.OrdinalIgnoreCase)) || Bekannt(p, s));
            return Wert.O(("name", s.Name), ("zahl", n), ("stand", k.Kennung), ("vorher", vorher?.Kennung), ("wolke", Wolke(k.Orte)));
        }));
        h.Biete("spielstand.zeigen", _ =>
        {
            if (!Directory.Exists(Ziel)) throw LeoFehler.NichtDa("Gesichert ist noch nichts.");
            Process.Start(new ProcessStartInfo("explorer.exe", $"\"{Ziel}\"") { UseShellExecute = false })?.Dispose();
            return Wert.Leer;
        });
    }
    private static async Task<Wert> Mit(Spieldienst spiele, Wert a, Func<Spiel, Wert> f)
    {
        var s = await spiele.Genannt(a);
        await einer.WaitAsync();
        try { return await Task.Run(() => f(s)); } finally { einer.Release(); }
    }
    private static double Ms(DateTime z) => new DateTimeOffset(z.ToUniversalTime()).ToUnixTimeMilliseconds();
    private static Wert Als(Spielstand.Kopie k) => Wert.O(("name", k.Spiel), ("stand", k.Kennung), ("zeit", Ms(k.Zeit)), ("zahl", k.Zahl), ("groesse", k.Groesse), ("von", k.Von));
    private static bool Wolke(IEnumerable<Spielstand.Ort> o) => o.Any(x => x.Wo == "Steam");

    private static List<Spielstand.Ort> Wurzeln()
    {
        string dokumente = Orte.Bekannt("Documents") ?? "", lokal = Orte.Lokal;
        return
        [
            new(Orte.Bekannt("SavedGames") ?? Path.Combine(Orte.Zuhause, "Saved Games"), "Gespeicherte Spiele"),
            .. dokumente.Length > 0 ? [new(Path.Combine(dokumente, "My Games"), "Dokumente"), new(dokumente, "Dokumente", false)] : (Spielstand.Ort[])[],
            new(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Programmdaten", false), new(lokal, "Programmdaten", false), new(lokal + "Low", "Programmdaten", false)
        ];
    }
    private static List<Spielstand.Ort> Suche(Spiel s) => Spielstand.Suche(s.Name, s.Id.StartsWith("steam:", StringComparison.Ordinal) ? s.Id[6..] : null, Wurzeln(), Spieldienst.Steamordner(), s.Ordner);
    /// <summary>Ist der Stand gelöscht, findet ihn die Suche nicht mehr. Dann genügt, dass der Ort in einem Ordner für Spielstände und unter dem Namen dieses Spiels lag.</summary>
    private static bool Bekannt(string pfad, Spiel s)
    {
        var namen = Spielstand.Namen(s.Name);
        bool drin(string w) => w.Length > 3 && Spielfund.Drin(w, Path.GetFullPath(pfad));
        return s.Ordner.Length > 3 && drin(s.Ordner) || Wurzeln().Any(w => drin(w.Pfad) && Path.GetRelativePath(w.Pfad, pfad).Split('\\').Any(t => namen.Contains(string.Concat(Namenssuche.Woerter(t)))))
            || s.Id.StartsWith("steam:", StringComparison.Ordinal) && Spieldienst.Steamordner() is { } st && drin(Path.Combine(st, "userdata")) && pfad.EndsWith($"\\{s.Id[6..]}\\remote", StringComparison.OrdinalIgnoreCase);
    }
}
