using System.Diagnostics;
using System.Security.Principal;
using Microsoft.Win32;

namespace Leo;

/// <summary>Dateien suchen und öffnen, Ordner aufräumen, Zwischenablage. Aufgeräumt wird nur nach einer Vorschau, die der Nutzer gehört und bejaht hat; gelöscht wird nie endgültig.</summary>
internal sealed class Dateidienst
{
    private static readonly string[] eigene = ["Desktop", "Documents", "Downloads", "Pictures", "Music", "Videos"];
    /// <summary>Vorschauen, die auf ein Ja warten. Jede gilt einmal und nur zehn Minuten.</summary>
    private readonly Dictionary<string, (Plan Plan, DateTime Zeit)> plaene = [];
    /// <summary>Der zuletzt ausgeführte Plan, damit sich auch nach dem Zurücknehmen nachsehen lässt, was wo liegt.</summary>
    private Plan? letzter;
    private string? angelegt;
    private readonly Ordnungswerk werk = new(Path.Combine(Orte.Eigene, "ordnen.json"), InDenPapierkorb, Papierkorb.Hole);

    public Dateidienst(Huelle h)
    {
        h.Biete("datei.suchen", async a =>
        {
            var z = Zeitspanne.Aus(a);
            var frage = z is null ? a.Pflicht("frage", "wonach ich suchen soll") : a["frage"].Wort ?? "";
            return Wert.Liste((await Suche(frage, z)).Select(d => Wert.O(("name", d.Name), ("pfad", d.FullName), ("geaendert", Zeit.Text(d.LastWriteTime)))));
        });
        h.Biete("datei.oeffnen", a =>
        {
            var p = a.Pflicht("pfad", "welche Datei");
            if (p.StartsWith("~/", StringComparison.Ordinal) || p.StartsWith("~\\", StringComparison.Ordinal)) p = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), p[2..]);
            // Netzpfade verrieten beim Öffnen die Anmeldung an fremde Rechner.
            if (!Path.IsPathFullyQualified(p) || p.StartsWith(@"\\", StringComparison.Ordinal) || p.StartsWith("//", StringComparison.Ordinal)) throw LeoFehler.NichtErlaubt("Solche Pfade öffne ich nicht.");
            p = Path.GetFullPath(p);
            if (!Ordnungswerk.Da(p)) throw LeoFehler.NichtDa("Diese Datei gibt es nicht mehr.");
            var name = Path.GetFileName(p);
            // Was beim Öffnen etwas ausführt, zeigt Leo nur. Öffnen muss es der Nutzer selbst.
            if (File.Exists(p) && (Dateifrage.FuehrtAus(name) || !Path.HasExtension(p))) { Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{p}\"") { UseShellExecute = false })?.Dispose(); return Wert.O(("name", name), ("gezeigt", true)); }
            try { Process.Start(new ProcessStartInfo(p) { UseShellExecute = true })?.Dispose(); }
            catch (System.ComponentModel.Win32Exception) { throw LeoFehler.NichtDa("Dafür ist kein passendes Programm da."); }
            return Wert.O(("name", name));
        });
        h.Biete("adresse.oeffnen", async a =>
        {
            var u = Adressen.Oeffenbar(a.Pflicht("url", "die Adresse"));
            // „Öffne Chrome und geh auf …“: in genau diesem Browser, nicht im eingestellten.
            if (a["programm"].Wort is { } n && u.Scheme is "http" or "https" && !Fremdes.Browser(n))
            {
                var l = await Programmdienst.Lies(true);
                var i = Namenssuche.Beste(n, [.. l.Select(e => e.Namen)]);
                if (i < 0) throw LeoFehler.NichtDa($"„{n}“ finde ich auf diesem PC nicht.");
                if (l[i].Ziel is { } z && File.Exists(z) && Arbeitsstand.Browser(Path.GetFileNameWithoutExtension(z)))
                {
                    Programmdienst.Starte(z, u.AbsoluteUri);
                    return Wert.O(("url", u.AbsoluteUri), ("name", l[i].Namen[0]));
                }
            }
            await Kontaktwege.Oeffne(u.AbsoluteUri, "Dafür ist kein passendes Programm da.");
            return Wert.O(("url", u.AbsoluteUri));
        });
        h.Biete("ordnen.vorschau", Vorschau);
        h.Biete("ordnen.tu", async a =>
        {
            if (!plaene.Remove(a.Pflicht("plan", "die Vorschau"), out var p) || (DateTime.UtcNow - p.Zeit).TotalMinutes > 10) throw LeoFehler.NichtDa("Diese Vorschau gilt nicht mehr. Bitte noch einmal ansehen.");
            letzter = p.Plan;
            var ((getan, geblieben), dort) = await Nebenbei.Tu(() => { var e = werk.FuehreAus(p.Plan); return (e, Ordnungswerk.LiegtDort(p.Plan)); });
            return Wert.O(("getan", getan), ("geblieben", geblieben), ("zurueck", getan > 0), ("dort", Wert.Liste(dort.Select(d => (Wert)d))));
        });
        h.Biete("ordnen.zurueck", async _ =>
        {
            var plan = letzter;
            var ((getan, geblieben), dort) = await Nebenbei.Tu(() => { var e = werk.NimmZurueck(); return (e, plan is null ? [] : Ordnungswerk.LiegtDort(plan)); });
            return Wert.O(("getan", getan), ("geblieben", geblieben), ("dort", Wert.Liste(dort.Select(d => (Wert)d))));
        });
        h.Biete("ordner.anlegen", async a =>
        {
            string name = a.Pflicht("name", "wie der Ordner heißen soll");
            var wo = Eigene();
            var ort = await Ort(a["ordner"].Wort ?? "Schreibtisch", wo);
            angelegt = await Nebenbei.Tu(() => Ordnerwahl.Anlegen(name, ort, Orte.Zuhause, wo));
            return Wert.O(("name", Path.GetFileName(angelegt)), ("wo", Path.GetFileName(Path.GetDirectoryName(angelegt)!)));
        });
        // Zurück geht nur der zuletzt selbst angelegte, und nur leer.
        h.Biete("ordner.weg", async _ =>
        {
            var p = angelegt ?? throw LeoFehler.NichtDa("Es gibt keinen Ordner, den ich gerade angelegt hätte.");
            await Nebenbei.Tu(() => { Ordnerwahl.NimmLeerenWeg(p); return true; });
            angelegt = null;
            return Wert.O();
        });
        h.Biete("zwischenablage.lesen", _ => LiesAblage());
        h.Biete("zwischenablage.schreiben", a =>
        {
            var t = a.Pflicht("text", "der Text");
            // Ein anderes Programm hält sie manchmal einen Augenblick fest.
            try { Clipboard.SetDataObject(t, true, 8, 60); } catch (System.Runtime.InteropServices.ExternalException) { throw LeoFehler.Fehler("Die Zwischenablage nahm den Text nicht an."); }
            return Wert.O(("zeichen", t.Length));
        });
    }

    // ---- Suchen

    /// <param name="zeit">nur, was in dieser Zeit geändert wurde; dann geht es auch ohne Wörter</param>
    private static async Task<IEnumerable<FileSystemInfo>> Suche(string frage, Zeitspanne? zeit)
    {
        var teile = Dateifrage.Teile(frage);
        if (teile.Length == 0 && zeit is null) return [];
        var l = await Nebenbei.Tu(() => Verzeichnis(teile, false, zeit));
        // Ohne Suchverzeichnis von Windows sieht er selbst in den eigenen Ordnern nach.
        if (l.Count == 0) l = await Task.Run(() => Durchsuche(teile, zeit));
        if (l.Count == 0 && teile.Length > 0) l = await Nebenbei.Tu(() => Verzeichnis(teile, true, zeit));
        // Das Verzeichnis hinkt manchmal nach. Es gilt, was auf der Platte steht.
        if (zeit is { } z) l = [.. l.Where(d => z.Trifft(d.LastWriteTime) && (teile.Length > 0 || d is FileInfo && Dateifrage.IstDokument(d.Name)))];
        return l.DistinctBy(d => d.FullName, StringComparer.OrdinalIgnoreCase).OrderByDescending(d => d.LastWriteTimeUtc).Take(20);
    }
    /// <summary>Fragt das Suchverzeichnis von Windows. In den Wörtern stehen nur Buchstaben, Ziffern und Striche.</summary>
    private static List<FileSystemInfo> Verzeichnis(string[] teile, bool inhalt, Zeitspanne? zeit)
    {
        List<FileSystemInfo> l = [];
        try
        {
            dynamic v = Activator.CreateInstance(Type.GetTypeFromProgID("ADODB.Connection")!)!;
            v.Open("Provider=Search.CollatorDSO;Extended Properties='Application=Windows';");
            try
            {
                var wo = inhalt ? $"CONTAINS(System.Search.Contents, '{string.Join(" AND ", teile.Select(t => $"\"{t}\""))}')" : string.Join(" AND ", teile.Select(t => $"System.FileName LIKE '%{t.Replace("_", "[_]")}%'"));
                if (zeit is { } z) wo = wo.Length > 0 ? $"{wo} AND {z.Sql}" : z.Sql;
                dynamic r = v.Execute($"SELECT TOP 200 System.ItemPathDisplay FROM SystemIndex WHERE SCOPE='file:{Orte.Zuhause.Replace('\\', '/').Replace("'", "''")}' AND {wo} ORDER BY System.DateModified DESC");
                for (; !(bool)r.EOF; r.MoveNext()) if (r.Fields[0].Value is string p && Zeigbar(p)) l.Add(Directory.Exists(p) ? new DirectoryInfo(p) : new FileInfo(p));
            }
            finally { v.Close(); }
        }
        catch (Exception e) { Protokoll.Fehler("Suchverzeichnis", e); }
        return l;
    }
    private static bool Zeigbar(string p) => Ordnungswerk.Da(p) && !p.Contains(@"\AppData\", StringComparison.OrdinalIgnoreCase) && !p.Contains(@"\node_modules\", StringComparison.OrdinalIgnoreCase) && !p.Contains(@"\.", StringComparison.Ordinal);
    private static List<FileSystemInfo> Durchsuche(string[] teile, Zeitspanne? zeit)
    {
        List<FileSystemInfo> l = [];
        var bis = DateTime.UtcNow.AddSeconds(5);
        var wie = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReparsePoint, MaxRecursionDepth = 8 };
        foreach (var o in eigene.Select(Orte.Bekannt).Append(Environment.GetEnvironmentVariable("OneDrive")).OfType<string>().Distinct(StringComparer.OrdinalIgnoreCase).Where(Directory.Exists))
            foreach (var d in new DirectoryInfo(o).EnumerateFileSystemInfos("*", wie))
            {
                if ((teile.Length == 0 || Dateifrage.Passt(d.Name, teile)) && (zeit is not { } z || z.Trifft(d.LastWriteTime) && (teile.Length > 0 || d is FileInfo && Dateifrage.IstDokument(d.Name))) && Zeigbar(d.FullName)) l.Add(d);
                if (l.Count > 300 || DateTime.UtcNow > bis) return l;
            }
        return l;
    }

    // ---- Aufräumen

    /// <summary>Der gemeinte Ordner: einer der drei großen, ein genauer Pfad oder ein eigener beim Namen.</summary>
    internal static async Task<string> Ort(string gesagt, string[] wo)
    {
        var ort = Ordnerwahl.Name(gesagt) is { } n ? Orte.Bekannt(n) : Path.IsPathFullyQualified(gesagt) ? Path.GetFullPath(gesagt) : null;
        if (ort is null && !gesagt.AsSpan().ContainsAny('\\', '/'))
        {
            var gefunden = await Nebenbei.Tu(() => Ordnerwahl.Finde(gesagt, Orte.Zuhause, wo));
            if (gefunden.Count > 1) throw LeoFehler.NichtDa($"„{gesagt}“ gibt es mehrmals, in {string.Join(" und in ", gefunden.Take(4).Select(o => $"„{Path.GetFileName(Path.GetDirectoryName(o))}“"))}. Sagen Sie mir bitte den genauen Ort.");
            ort = gefunden.FirstOrDefault();
        }
        if (ort is null || !Directory.Exists(ort)) throw LeoFehler.NichtDa($"Den Ordner „{gesagt}“ finde ich nicht.");
        return ort;
    }

    /// <summary>Ein Ordner, in den er etwas legen darf.</summary>
    internal static async Task<string> Ziel(string gesagt, string[] wo)
    {
        var o = await Ort(gesagt, wo);
        return Ordnerwahl.Erlaubt(o, Orte.Zuhause, wo) ? o : throw LeoFehler.NichtErlaubt("Dorthin lege ich nichts, nur in Ihre eigenen Ordner.");
    }
    internal static string[] Eigene() => [.. eigene.Select(Orte.Bekannt).OfType<string>()];

    private async Task<Wert> Vorschau(Wert a)
    {
        var wo = Eigene();
        Plan p;
        if (a["papierkorb"].Elemente is { Count: > 0 } l)
        {
            // In den Papierkorb nur einzelne, genannte Dateien, nie Ordner oder Programme.
            List<string> pfade = [.. l.Take(50).Select(w => w.Text).OfType<string>().Where(Path.IsPathFullyQualified).Select(Path.GetFullPath)];
            if (pfade.Count == 0) throw LeoFehler.Fehler("Es fehlt: welche Datei.");
            foreach (var q in pfade)
            {
                if (!Ordnungswerk.Da(q)) throw LeoFehler.NichtDa("Diese Datei gibt es nicht mehr.");
                if (!File.Exists(q) || !Ordnerwahl.Erlaubt(q, Orte.Zuhause, wo)) throw LeoFehler.NichtErlaubt("In den Papierkorb lege ich nur einzelne Dateien aus Ihren eigenen Ordnern.");
                if (Korb(q) is null) throw LeoFehler.NichtErlaubt("Für dieses Laufwerk ist der Papierkorb abgeschaltet. Dann wäre die Datei endgültig weg, und das mache ich nicht.");
            }
            p = new(Path.GetDirectoryName(pfade[0])!, [.. pfade.Select(q => new Ordnen.Zug(q, ""))], new Dictionary<string, int>(), true);
        }
        else if (a["dateien"].Elemente is { Count: > 0 } viele)
        {
            // Mehrere genannte Dateien, etwa die Auswahl im Explorer: zusammen verschieben oder durchnummerieren.
            if (viele.Count > 200) throw LeoFehler.NichtErlaubt("Das sind über 200 Dateien. So viele auf einmal nehme ich nicht.");
            string[] pfade = [.. viele.Select(w => w.Text).OfType<string>().Where(Path.IsPathFullyQualified).Select(Path.GetFullPath)];
            if (pfade.Length == 0) throw LeoFehler.Fehler("Es fehlt: welche Datei.");
            foreach (var q in pfade)
            {
                if (!Ordnungswerk.Da(q)) throw LeoFehler.NichtDa($"„{Path.GetFileName(q)}“ gibt es nicht mehr.");
                if (!File.Exists(q) || !Ordnerwahl.Erlaubt(q, Orte.Zuhause, wo)) throw LeoFehler.NichtErlaubt("Das mache ich nur mit einzelnen Dateien aus Ihren eigenen Ordnern.");
            }
            if (a["stamm"].Wort is { } stamm) p = await Nebenbei.Tu(() => Ordnungswerk.Nummeriere(pfade, stamm));
            else p = Ordnen.Verschiebe(pfade, Path.TrimEndingDirectorySeparator(await Ziel(a.Pflicht("ordner", "der neue Name oder ein Ordner"), wo)), Ordnungswerk.Da);
        }
        else if (a["datei"].Wort is { } roh)
        {
            // Eine genannte Datei: neuer Name oder anderer Ordner.
            var q = Path.IsPathFullyQualified(roh) ? Path.GetFullPath(roh) : throw LeoFehler.Fehler("Es fehlt: welche Datei.");
            if (!Ordnungswerk.Da(q)) throw LeoFehler.NichtDa("Diese Datei gibt es nicht mehr.");
            if (!File.Exists(q) || !Ordnerwahl.Erlaubt(q, Orte.Zuhause, wo)) throw LeoFehler.NichtErlaubt("Das mache ich nur mit einzelnen Dateien aus Ihren eigenen Ordnern.");
            if (a["name"].Wort is { } neu) p = Ordnen.Umbenenne(q, neu, Ordnungswerk.Da);
            else
            {
                var wohin = a.Pflicht("ordner", "der neue Name oder ein Ordner");
                if (Ordnerwahl.Name(wohin) is not { } on || Orte.Bekannt(on) is not { } ziel || !Directory.Exists(ziel)) throw LeoFehler.NichtDa($"Den Ordner „{wohin}“ kenne ich nicht. Verschieben kann ich nach Downloads, Schreibtisch und Dokumente.");
                p = Ordnen.Verschiebe(q, Path.TrimEndingDirectorySeparator(ziel), Ordnungswerk.Da);
            }
        }
        else
        {
            var gesagt = a.Pflicht("ordner", "welcher Ordner");
            var ort = await Ort(gesagt, wo);
            if (!Ordnerwahl.Erlaubt(ort, Orte.Zuhause, wo)) throw LeoFehler.NichtErlaubt("Dort räume ich nicht auf, nur in Ihren eigenen Ordnern.");
            p = await Nebenbei.Tu(() => a["stamm"].Wort is { } name ? Ordnungswerk.Nummeriere(ort, name, Ordnen.Art(a["art"].Wort)) : Ordnungswerk.Plane(ort, a["nach"].Wort == "monat"));
        }
        foreach (var alt in plaene.Where(e => (DateTime.UtcNow - e.Value.Zeit).TotalMinutes > 10).Select(e => e.Key).ToList()) plaene.Remove(alt);
        var k = Guid.NewGuid().ToString();
        if (p.Zuege.Count > 0) plaene[k] = (p, DateTime.UtcNow);
        return Wert.O(("plan", p.Zuege.Count > 0 ? k : Wert.Nichts), ("satz", p.Satz), ("zahl", p.Zuege.Count), ("papierkorb", p.Papierkorb),
            ("aenderungen", Wert.Liste(p.Worte is null ? [] : p.Zuege.Take(200).Select(z => Wert.O(("von", Path.GetFileName(z.Von)), ("nach", Path.GetFileName(z.Nach)))))),
            ("gruppen", Wert.Liste(p.Papierkorb || p.Worte is not null ? [] : p.Gruppen.Select(g => Wert.O(("name", g.Name), ("zahl", g.Zahl), ("beispiele", Wert.Liste(g.Beispiele.Select(b => (Wert)b))))))),
            ("bleiben", p.Bleiben.ToDictionary(e => e.Key, e => (Wert)e.Value)), ("ordner", Path.GetFileName(p.Ordner)), ("kennung", p.Kennung),
            ("zuege", Wert.Liste(p.Zeigbar().Select(z => Wert.O(("name", z.Name), ("quelle", z.Quelle), ("ziel", z.Ziel))))));
    }

    /// <summary>Der Papierkorb des Laufwerks. Null, wo Gelöschtes gleich ganz weg wäre.</summary>
    private static string? Korb(string pfad)
    {
        var wurzel = Path.GetPathRoot(pfad)!;
        if (new DriveInfo(wurzel).DriveType != DriveType.Fixed) return null;
        const string b = @"Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket";
        using (var k = Registry.CurrentUser.OpenSubKey(b + @"\Volume"))
            foreach (var n in k?.GetSubKeyNames() ?? []) { using var v = k!.OpenSubKey(n); if (v?.GetValue("NukeOnDelete") is 1) return null; }
        using (var r = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer")) if (r?.GetValue("NoRecycleFiles") is 1) return null;
        using var ich = WindowsIdentity.GetCurrent();
        return Path.Combine(wurzel, "$Recycle.Bin", ich.User!.Value);
    }
    internal static string InDenPapierkorb(string pfad)
    {
        var korb = Korb(pfad) ?? throw LeoFehler.NichtErlaubt("Der Papierkorb ist abgeschaltet.");
        if (!Win32.InDenKorb(pfad) || Ordnungswerk.Da(pfad)) throw LeoFehler.Fehler("Der Papierkorb nahm die Datei nicht an.");
        return Papierkorb.Finde(korb, pfad) ?? throw LeoFehler.Fehler("Der Papierkorb nannte keinen Ort.");
    }

    // ---- Zwischenablage

    private static Wert LiesAblage()
    {
        IDataObject? d = null;
        for (var i = 0; d is null && i < 8; i++) try { d = Clipboard.GetDataObject(); if (d is null) break; } catch (System.Runtime.InteropServices.ExternalException) { Thread.Sleep(40); }
        if (d is null) return Wert.O(("art", "leer"));
        // So kennzeichnen Kennwortverwaltungen, was niemand mitlesen soll.
        static bool nein(IDataObject d, string art) => d.GetDataPresent(art) && d.GetData(art) is MemoryStream s && s.ToArray() is var b && b.All(x => x == 0);
        if (d.GetDataPresent("ExcludeClipboardContentFromMonitorProcessing") || d.GetDataPresent("Clipboard Viewer Ignore") || nein(d, "CanIncludeInClipboardHistory"))
            throw LeoFehler.NichtErlaubt("In der Zwischenablage liegt etwas Vertrauliches, wohl ein Kennwort. Das lese ich nicht.");
        if (Clipboard.ContainsText() && Clipboard.GetText() is { Length: > 0 } t) return Wert.O(("art", "text"), ("text", t.Length > 20_000 ? t[..20_000] : t), ("zeichen", t.Length));
        if (Clipboard.ContainsFileDropList()) return Wert.O(("art", "dateien"), ("namen", Wert.Liste(Clipboard.GetFileDropList().Cast<string>().Take(20).Select(p => (Wert)Path.GetFileName(p)))));
        return Wert.O(("art", Clipboard.ContainsImage() ? "bild" : "leer"));
    }
}
