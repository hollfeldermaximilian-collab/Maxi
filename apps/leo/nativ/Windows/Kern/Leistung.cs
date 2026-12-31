using System.Buffers.Binary;
using System.Text.RegularExpressions;

namespace Leo;

/// <summary>Autostart, wie ihn auch der Task-Manager schaltet: Der Eintrag bleibt stehen, daneben merkt sich Windows an oder aus. So lässt sich alles zurücknehmen.</summary>
public static partial class Autostart
{
    /// <summary>Ohne Vermerk ist ein Eintrag an.</summary>
    public static bool An(byte[]? vermerk) => vermerk is not { Length: > 0 } b || (b[0] & 1) == 0;
    public static byte[] Vermerk(bool an, DateTime zeit)
    {
        var b = new byte[12];
        b[0] = (byte)(an ? 2 : 3);
        if (!an) BinaryPrimitives.WriteInt64LittleEndian(b.AsSpan(4), zeit.ToFileTimeUtc());
        return b;
    }
    [GeneratedRegex("^\\s*(?:\"([^\"]+)\"|(.+?\\.(?:exe|cmd|bat|com|lnk))(?=\\s|$)|(\\S+))", RegexOptions.IgnoreCase)] private static partial Regex Vorn();
    /// <summary>Die Programmdatei in einem Startbefehl. Ohne Anführungszeichen endet sie an der Endung, denn Ordner haben Leerzeichen.</summary>
    public static string Datei(string befehl) => Vorn().Match(befehl) is { Success: true } m ? m.Groups.Cast<Group>().Skip(1).First(g => g.Success).Value : "";
}

/// <summary>Was beim Schließen nie vorgeschlagen wird und was dabei zu bedenken ist. Erkannt wird am Namen der Programmdatei ohne Endung.</summary>
public static partial class Schutz
{
    [GeneratedRegex(@"^(?:leo|explorer|dwm|winlogon|wininit|csrss|smss|lsass|services|svchost|sihost|ctfmon|fontdrvhost|taskhostw?|runtimebroker|conhost|logonui|lockapp|audiodg|spoolsv|dllhost|search(?:host|app|ui)|startmenuexperiencehost|shell(?:experience)?host|textinputhost|applicationframehost|useroobebroker|consent|system|registry|idle)$", RegexOptions.IgnoreCase)] private static partial Regex Windows();
    [GeneratedRegex(@"^(?:msmpeng|nissrv|mssense|securityhealth.*|avast.*|avg.*|avp.*|bdagent|bdservicehost|mcafee.*|mcshield|mcuicnt|norton.*|nllt?oolssvc|ekrn|egui|gdscan|avira.*|sophos.*|mbam.*|malwarebytes.*|f-?secure.*)$", RegexOptions.IgnoreCase)] private static partial Regex Virenschutz();
    [GeneratedRegex(@"^(?:steam|steamwebhelper|epicgameslauncher|epicwebhelper|galaxyclient.*|riotclient.*|leagueclient.*|vgtray|battle\.net|agent|eadesktop|ealauncher|origin|upc|ubisoftconnect|uplay.*|rockstar.*launcher|launcher|socialclubhelper|xboxapp|xboxpcapp|gamingservices.*|gamebar.*|minecraftlauncher)$", RegexOptions.IgnoreCase)] private static partial Regex Starter();
    [GeneratedRegex(@"^(?:discord.*|ts3client.*|teamspeak.*|mumble|skype.*|(?:ms-)?teams.*|zoom|whatsapp.*|signal|telegram)$", RegexOptions.IgnoreCase)] private static partial Regex Sprache();
    [GeneratedRegex(@"^(?:obs(?:32|64)?|streamlabs.*|medal.*|shadowplay|xsplit.*|bandicam|action)$", RegexOptions.IgnoreCase)] private static partial Regex Aufnahme();

    /// <summary>Warum dieses Programm offen bleibt, <c>null</c>, wenn es sich schließen lässt.</summary>
    public static string? Nie(string kennung) => Windows().IsMatch(kennung) ? "gehört zu Windows" : Virenschutz().IsMatch(kennung) ? "Virenschutz" : null;
    /// <summary>Was beim Spielen vermutlich gebraucht wird. Das wird gezeigt, aber nicht vorgeschlagen.</summary>
    public static string? Rolle(string kennung) => Starter().IsMatch(kennung) ? "start" : Sprache().IsMatch(kennung) ? "sprache" : Aufnahme().IsMatch(kennung) ? "aufnahme" : null;
}

/// <summary>Ein Zwischenspeicher, der sich leeren lässt.</summary>
/// <param name="Ordner">Es zählt, was darin liegt; der Ordner selbst bleibt.</param>
/// <param name="Tage">Nur was so lange niemand angefasst hat.</param>
/// <param name="Belegt">Solange dieses Programm läuft, bleibt alles liegen.</param>
public sealed record Restplatz(string Id, string Name, string Text, IReadOnlyList<string> Ordner, int Tage = 0, string? Belegt = null, string? Muster = null)
{
    /// <summary>Unterordner, die nie angefasst werden.</summary>
    public IReadOnlyList<string> Ausser { get; init; } = [];
    /// <summary>Kommt in den Papierkorb und lässt sich zurückholen, statt gelöscht zu werden.</summary>
    public bool Korb { get; init; }
}

/// <summary>Zählt und leert Zwischenspeicher. Verknüpfungen und umgeleitete Ordner werden nie verfolgt, Gesperrtes bleibt liegen.</summary>
public static class Reste
{
    private static readonly EnumerationOptions alle = new() { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint | FileAttributes.System, ReturnSpecialDirectories = false };
    private static readonly EnumerationOptions flach = new() { IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint | FileAttributes.System };

    /// <param name="stand">Der Zeitpunkt der Anzeige. Gelöscht wird später genau das, was damals alt genug war, nichts Neues.</param>
    public static IEnumerable<FileInfo> Dateien(Restplatz r, DateTime stand)
    {
        foreach (var o in r.Ordner)
        {
            var d = new DirectoryInfo(o);
            if (!d.Exists || (d.Attributes & FileAttributes.ReparsePoint) != 0) continue;
            // In Downloads zählt nur, was obenauf liegt.
            foreach (var f in d.EnumerateFiles(r.Muster ?? "*", r.Korb ? flach : alle))
            {
                if (r.Ausser.Any(a => Spielfund.Drin(Path.Combine(o, a), f.FullName))) continue;
                DateTime jung;
                try { jung = f.LastWriteTimeUtc > f.CreationTimeUtc ? f.LastWriteTimeUtc : f.CreationTimeUtc; } catch (IOException) { continue; }
                if (jung <= stand.AddDays(-r.Tage)) yield return f;
            }
        }
    }
    public static (long Groesse, int Zahl) Zaehle(Restplatz r, DateTime stand)
    {
        long g = 0; var n = 0;
        foreach (var f in Dateien(r, stand)) try { g += f.Length; n++; } catch (IOException) { }
        return (g, n);
    }
    /// <summary>Löscht endgültig. Gibt zurück, wie viel wirklich frei wurde und wie viele Dateien liegen blieben.</summary>
    public static (long Frei, int Weg, int Geblieben) Leere(Restplatz r, DateTime stand)
    {
        long frei = 0; int weg = 0, da = 0;
        var ordner = new HashSet<string>();
        foreach (var f in Dateien(r, stand).ToList())
            try
            {
                var g = f.Length;
                f.Delete();
                frei += g; weg++;
                if (f.DirectoryName is { } o) ordner.Add(o);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { da++; }
        // Leer gewordene Ordner gehen mit, die obersten bleiben.
        foreach (var o in ordner.OrderByDescending(o => o.Length))
            for (var d = o; d is not null && !r.Ordner.Contains(d) && r.Ordner.Any(x => Spielfund.Drin(x, d)); d = Path.GetDirectoryName(d))
                try { Directory.Delete(d, false); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { break; }
        return (frei, weg, da);
    }
}

/// <summary>Was der Spielmodus am Energieplan braucht.</summary>
public interface IEnergie
{
    Guid? Aktiv { get; }
    IReadOnlyList<(Guid Id, string Name)> Alle { get; }
    bool Setze(Guid plan);
}

/// <summary>
/// Schaltet den Energieplan „Höchstleistung“ ein und danach wieder den, der vorher galt. Der vorige steht in den Einstellungen der App: Auch nach einem Absturz kommt er zurück.
/// </summary>
public sealed class Energiewechsel(IEnergie e, Merker m)
{
    /// <summary>Diese Kennung hat „Höchstleistung“ auf jedem Windows. Manche Laptops führen den Plan nicht.</summary>
    public static readonly Guid Hoechst = new("8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c");
    private const string merker = "spielmodus.plan";
    public string? Name(Guid? g) => e.Alle.Where(p => p.Id == g).Select(p => p.Name).FirstOrDefault();
    public bool Gibt => e.Alle.Any(p => p.Id == Hoechst);
    public bool Laeuft => m.Text(merker) is not null;

    /// <summary><c>null</c>, wenn es geklappt hat oder schon so war, sonst der Grund.</summary>
    public string? Beginne()
    {
        if (e.Aktiv is not { } jetzt) return "Den Energieplan gibt Windows hier nicht heraus.";
        if (jetzt == Hoechst) return null;
        if (!Gibt) return "Den Energieplan „Höchstleistung“ hat dieser PC nicht.";
        m.Setze(merker, jetzt.ToString());
        if (e.Setze(Hoechst) && e.Aktiv == Hoechst) return null;
        m.Setze(merker, Wert.Nichts);
        return "Windows ließ den Energieplan nicht umstellen.";
    }
    /// <summary>Zurück zum vorigen Plan. Hat inzwischen jemand einen anderen gewählt, gilt der.</summary>
    public string? Ende()
    {
        if (!Guid.TryParse(m.Text(merker), out var alt)) return null;
        if (e.Aktiv == Hoechst && !e.Setze(alt)) return "Der Energieplan ließ sich nicht zurückstellen.";
        m.Setze(merker, Wert.Nichts);
        return null;
    }
}
