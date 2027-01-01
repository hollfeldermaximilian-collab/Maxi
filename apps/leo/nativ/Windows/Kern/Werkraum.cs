using System.Text;

namespace Leo;

/// <summary>
/// Führt Buch über alles, was ein Arbeitsvorgang an Dateien ändert, und nimmt es auf Wunsch zurück. Wie <c>Werkraum.swift</c>.
/// Gelöscht wird nur in den Papierkorb. Was der Nutzer seitdem selbst angefasst hat, bleibt beim Zurücknehmen, wie es ist.
/// </summary>
/// <param name="ablage">eigener Ordner für Sicherungen, außerhalb des Arbeitsbereichs</param>
/// <param name="papierkorb">legt etwas in den Papierkorb und sagt, wo es dort liegt</param>
/// <param name="hole">holt es von dort an den alten Platz</param>
public sealed class Werkraum(string ablage, string heim, Func<string, string?> papierkorb, Func<string, string, bool> hole)
{
    /// <param name="Art">neu, geaendert, verschoben, kopiert, papierkorb, ordner</param>
    /// <param name="Ort">verschoben: woher · papierkorb: wo es dort liegt</param>
    /// <param name="Sicher">geaendert: Sicherung der Fassung davor</param>
    /// <param name="Danach">Woran sich erkennen lässt, ob seitdem jemand daran war.</param>
    public sealed record Schritt(string Art, string Pfad, string? Ort, string? Sicher, string Danach)
    {
        internal Wert Wert => Wert.O(("art", Art), ("pfad", Pfad), ("ort", (Wert)Ort), ("sicher", (Wert)Sicher), ("danach", Danach));
        internal static Schritt Lies(Wert w) => new(w["art"].Text ?? "", w["pfad"].Text ?? "", w["ort"].Text, w["sicher"].Text, w["danach"].Text ?? "");
    }
    private sealed class Buch(string id, string auftrag, long zeit, List<Schritt> schritte) { public readonly string Id = id, Auftrag = auftrag; public readonly long Zeit = zeit; public readonly List<Schritt> Schritte = schritte; }
    private readonly Lock schloss = new();
    private readonly Dictionary<string, (bool War, string? Sicher)> vor = new(StringComparer.Ordinal);
    private Buch? buch;
    private readonly string liste = Path.Combine(ablage, "buch.json");
    /// <summary>Größeres wird nicht vorher gesichert und deshalb nicht geändert.</summary>
    public const long Sicherbar = 60_000_000;
    private static readonly HashSet<string> grosse = new(StringComparer.OrdinalIgnoreCase) { "Desktop", "Documents", "Downloads", "Pictures", "Movies", "Music", "Public", "Videos", "OneDrive", "Contacts", "Favorites", "Applications", "Saved Games" };

    private static bool Da(string p) => File.Exists(p) || Directory.Exists(p);
    private static string Name(string p) => Path.GetFileName(p);
    private Buch? Lade()
    {
        try { return Wert.Versuche(File.ReadAllBytes(liste)) is { } w ? new(w["id"].Text ?? "", w["auftrag"].Text ?? "", (long)(w["zeit"].Zahl ?? 0), [.. w["schritte"].Elemente.Select(Schritt.Lies)]) : null; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }
    private void Trage(Schritt s)
    {
        buch ??= new(Guid.NewGuid().ToString(), "", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), []);
        buch.Schritte.Add(s);
        Sichere();
    }
    private void Sichere()
    {
        if (buch is not { } b) return;
        Directory.CreateDirectory(ablage);
        File.WriteAllBytes(liste + ".neu", Wert.O(("id", b.Id), ("auftrag", b.Auftrag), ("zeit", b.Zeit), ("schritte", Wert.Liste(b.Schritte.Select(s => s.Wert)))).Daten());
        File.Move(liste + ".neu", liste, true);
    }

    /// <summary>Ein neuer Auftrag. Zurücknehmen gilt immer dem letzten, der etwas geändert hat.</summary>
    public void Beginne(string id, string auftrag) { lock (schloss) { buch = new(id, auftrag.Length > 300 ? auftrag[..300] : auftrag, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), []); vor.Clear(); } }
    /// <summary>Was dieser Auftrag geändert hat, in der Reihenfolge, jede Datei einmal.</summary>
    public List<Schritt> Geaendert { get { lock (schloss) return [.. (buch?.Schritte ?? []).DistinctBy(s => (s.Pfad, s.Art))]; } }

    // ---- Schreiben eines Werkzeugs

    /// <summary>Vor dem Schreiben: Die jetzige Fassung wird gesichert.</summary>
    public void Vorher(string pfad)
    {
        lock (schloss)
        {
            if (vor.ContainsKey(pfad)) return;
            if (Directory.Exists(pfad)) throw LeoFehler.Fehler("Das ist ein Ordner.");
            if (!File.Exists(pfad)) { vor[pfad] = (false, null); return; }
            if (new FileInfo(pfad).Length > Sicherbar) throw LeoFehler.NichtErlaubt("Die Datei ist zu groß, um sie vorher zu sichern. Die ändere ich nicht.");
            var s = Path.Combine(ablage, "fassungen", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(Path.GetDirectoryName(s)!);
            File.Copy(pfad, s);
            // Die Kopie trägt sonst das Alter und die Sperre der Datei.
            File.SetAttributes(s, FileAttributes.Normal);
            File.SetLastWriteTimeUtc(s, DateTime.UtcNow);
            vor[pfad] = (true, s);
        }
    }
    /// <summary>Danach: Hat es sich wirklich geändert? Gibt zurück, was geschehen ist, oder null.</summary>
    public Schritt? Nachher(string pfad)
    {
        lock (schloss)
        {
            if (!vor.Remove(pfad, out var v) || !File.Exists(pfad)) return null;
            if (v.Sicher is { } s && new FileInfo(s).Length == new FileInfo(pfad).Length && File.ReadAllBytes(s).AsSpan().SequenceEqual(File.ReadAllBytes(pfad))) { File.Delete(s); return null; }
            // Mehrere Änderungen an derselben Datei: Zurück geht es auf den Stand vor der ersten.
            if (buch?.Schritte.FindLastIndex(x => x.Pfad == pfad && x.Art is "neu" or "geaendert") is >= 0 and var i)
            {
                buch.Schritte[i] = buch.Schritte[i] with { Danach = Dateiwerk.Abdruck(pfad) };
                if (v.Sicher is { } a) File.Delete(a);
                Sichere();
                return buch.Schritte[i];
            }
            var neu = new Schritt(v.War ? "geaendert" : "neu", pfad, null, v.Sicher, Dateiwerk.Abdruck(pfad));
            Trage(neu);
            return neu;
        }
    }

    // ---- Eigene Werkzeuge

    /// <summary>Ein Handgriff mit eigener Prüfung und eigenem Weg zurück.</summary>
    /// <returns>was das Modell erfährt, und was geschehen ist, in Worten für den Nutzer</returns>
    public (string Antwort, string Satz) Tu(string name, Wert e, Werkregel.Lage l)
    {
        string weg(string f, bool schreiben = true)
        {
            var p = e[f].Wort ?? throw LeoFehler.Fehler($"Es fehlt: {f}.");
            return Werkregel.Verboten(p, l, schreiben) is { } n ? throw LeoFehler.NichtErlaubt(n) : Werkregel.Echt(p, l);
        }
        switch (name)
        {
            case "verschiebe" or "kopiere":
            {
                var kopie = name == "kopiere";
                string von = weg("von", !kopie), nach = weg("nach");
                if (!Da(von)) throw LeoFehler.NichtDa($"„{Name(von)}“ gibt es dort nicht.");
                if (Directory.Exists(nach)) nach = Path.Combine(nach, Name(von));
                if (Da(nach)) throw LeoFehler.Fehler($"„{Name(nach)}“ gibt es dort schon. Überschrieben wird nichts, nimm einen anderen Namen.");
                if ((nach + Path.DirectorySeparatorChar).StartsWith(von + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw LeoFehler.Fehler("Ein Ordner passt nicht in sich selbst.");
                if (Werkregel.Verboten(nach, l, true) is { } n) throw LeoFehler.NichtErlaubt(n);
                OrdnerFuer(nach);
                lock (schloss)
                {
                    if (kopie) Kopiere(von, nach); else Bewege(von, nach);
                    Trage(new(kopie ? "kopiert" : "verschoben", nach, von, null, Dateiwerk.Abdruck(nach)));
                }
                return ($"Erledigt: {nach}", $"„{Name(von)}“ {(kopie ? "kopiert" : Name(von) == Name(nach) ? "verschoben" : $"in „{Name(nach)}“ umbenannt")}");
            }
            case "papierkorb":
            {
                List<string> l2 = [.. e["pfade"].Elemente.Select(p => p.Wort).OfType<string>()];
                if (e["pfad"].Wort is { } einer) l2.Add(einer);
                if (l2.Count is 0 or > 200) throw LeoFehler.Fehler("Nenne 1 bis 200 Pfade.");
                List<string> ziele = [.. l2.Select(p =>
                {
                    if (Werkregel.Verboten(p, l, true) is { } n) throw LeoFehler.NichtErlaubt(n);
                    var u = Werkregel.Echt(p, l);
                    if (!Da(u)) throw LeoFehler.NichtDa($"„{Name(u)}“ gibt es dort nicht.");
                    // Die großen Ordner selbst bleiben immer.
                    if (string.Equals(Path.GetDirectoryName(u), Werkregel.Echt("~", l), StringComparison.OrdinalIgnoreCase) && grosse.Contains(Name(u))) throw LeoFehler.NichtErlaubt($"Den Ordner „{Name(u)}“ selbst lösche ich nicht.");
                    return u;
                })];
                lock (schloss) foreach (var u in ziele) { var ab = Dateiwerk.Abdruck(u); var ort = papierkorb(u); Trage(new("papierkorb", u, ort, null, ab)); }
                return ($"Im Papierkorb: {string.Join(", ", ziele.Select(Name))}", ziele.Count == 1 ? $"„{Name(ziele[0])}“ in den Papierkorb gelegt" : $"{ziele.Count} Dinge in den Papierkorb gelegt");
            }
            case "ordner_anlegen":
            {
                var p = weg("pfad");
                if (Da(p)) return ($"Den Ordner gibt es schon: {p}", "");
                OrdnerFuer(Path.Combine(p, "x"));
                return ($"Erledigt: {p}", $"Ordner „{Name(p)}“ angelegt");
            }
            case "liste":
            {
                var p = e["pfad"].Wort is null ? heim : weg("pfad", false);
                var alle = new DirectoryInfo(p).EnumerateFileSystemInfos().Where(f => !f.Name.StartsWith('.') && (f.Attributes & FileAttributes.Hidden) == 0).OrderBy(f => f.Name, StringComparer.OrdinalIgnoreCase).ToList();
                return (alle.Count == 0 ? "Der Ordner ist leer." : string.Join('\n', alle.Take(300).Select(f => f is FileInfo d ? $"{d.Name} ({d.Length} Bytes)" : f.Name + "/")) + (alle.Count > 300 ? $"\n… und {alle.Count - 300} weitere" : ""), "");
            }
            case "lies":
            {
                var p = weg("pfad", false);
                if (!File.Exists(p)) throw LeoFehler.NichtDa($"„{Name(p)}“ gibt es dort nicht.");
                var d = new FileInfo(p).Length <= 2_000_000 ? File.ReadAllBytes(p) : null;
                if (d is null || d.AsSpan(0, Math.Min(d.Length, 4000)).Contains((byte)0)) throw LeoFehler.Fehler("Das ist kein Text, den ich so lesen kann.");
                string t;
                try { t = new UTF8Encoding(false, true).GetString(d); } catch (DecoderFallbackException) { t = Encoding.Latin1.GetString(d); }
                return (t.Length > 60_000 ? t[..60_000] + "\n… (gekürzt)" : t, "");
            }
            case "schreibe":
            {
                string p = weg("pfad"), inhalt = e["inhalt"].Text ?? "";
                if (inhalt.Length > 4_000_000) throw LeoFehler.Fehler("Das ist zu lang.");
                OrdnerFuer(p);
                Vorher(p);
                File.WriteAllText(p, inhalt, new UTF8Encoding(false));
                return ($"Geschrieben: {p}", Nachher(p) is { } s ? $"„{Name(p)}“ {(s.Art == "neu" ? "angelegt" : "geändert")}" : "");
            }
            default: throw LeoFehler.NichtDa("Dieses Werkzeug gibt es hier nicht.");
        }
    }
    private static void Bewege(string von, string nach) { if (Directory.Exists(von)) Directory.Move(von, nach); else File.Move(von, nach, false); }
    private static void Kopiere(string von, string nach)
    {
        if (File.Exists(von)) { File.Copy(von, nach, false); return; }
        Directory.CreateDirectory(nach);
        foreach (var f in new DirectoryInfo(von).EnumerateFileSystemInfos()) if (f.LinkTarget is null) Kopiere(f.FullName, Path.Combine(nach, f.Name));
    }
    /// <summary>Legt fehlende Ordner über einem Pfad an und merkt sie sich.</summary>
    private void OrdnerFuer(string p)
    {
        List<string> neu = [];
        for (var o = Path.GetDirectoryName(p); !string.IsNullOrEmpty(o) && !Directory.Exists(o); o = Path.GetDirectoryName(o)) neu.Insert(0, o);
        lock (schloss) foreach (var n in neu) { Directory.CreateDirectory(n); Trage(new("ordner", n, null, null, "")); }
    }

    // ---- Zurück

    /// <summary>Nimmt den letzten Auftrag zurück, rückwärts, Schritt für Schritt.</summary>
    /// <returns>Namen dessen, was wieder ist wie vorher, und dessen, was bleiben musste</returns>
    public (List<string> Getan, List<string> Geblieben) NimmZurueck()
    {
        lock (schloss)
        {
            var b = buch?.Schritte.Count > 0 ? buch : Lade();
            if (b is not { Schritte.Count: > 0 }) throw LeoFehler.NichtDa("Es gibt nichts, was ich zurücknehmen könnte.");
            List<string> getan = [], geblieben = [];
            foreach (var s in b.Schritte.AsEnumerable().Reverse())
                try { if (Zurueck(s) is { } gut) (gut ? getan : geblieben).Add(Name(s.Pfad)); }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException or LeoFehler) { geblieben.Add(Name(s.Pfad)); }
            try { File.Delete(liste); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            buch = null;
            return (getan, geblieben);
        }
    }
    private bool? Zurueck(Schritt s)
    {
        var gleich = Da(s.Pfad) && Dateiwerk.Abdruck(s.Pfad) == s.Danach;
        switch (s.Art)
        {
            case "neu" or "kopiert": if (gleich) papierkorb(s.Pfad); return gleich;
            case "geaendert":
                if (!gleich || s.Sicher is not { } a || !File.Exists(a)) return false;
                File.Copy(a, s.Pfad, true);
                File.Delete(a);
                return true;
            case "verschoben":
                if (s.Ort is not { } alt || !Da(s.Pfad) || Da(alt)) return false;
                Directory.CreateDirectory(Path.GetDirectoryName(alt)!);
                Bewege(s.Pfad, alt);
                return true;
            case "papierkorb":
                if (s.Ort is not { } ort || Da(s.Pfad)) return false;
                Directory.CreateDirectory(Path.GetDirectoryName(s.Pfad)!);
                return hole(ort, s.Pfad);
            // Nur leer. Was der Nutzer hineingelegt hat, hält ihn fest.
            case "ordner": if (Directory.Exists(s.Pfad) && !Directory.EnumerateFileSystemEntries(s.Pfad).Any()) Directory.Delete(s.Pfad); return null;
            default: return null;
        }
    }
    /// <summary>Gibt es etwas zum Zurücknehmen, und wie alt ist es?</summary>
    public (string Auftrag, int Zahl, long Zeit)? Zurueckbar { get { lock (schloss) return (buch?.Schritte.Count > 0 ? buch : Lade()) is { Schritte.Count: > 0 } b ? (b.Auftrag, b.Schritte.Count, b.Zeit) : null; } }
    /// <summary>Alte Sicherungen gehen nach einer Woche.</summary>
    public void RaeumeAuf()
    {
        try { foreach (var f in new DirectoryInfo(Path.Combine(ablage, "fassungen")).EnumerateFiles()) if ((DateTime.UtcNow - f.LastWriteTimeUtc).TotalDays > 7) f.Delete(); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }
}
