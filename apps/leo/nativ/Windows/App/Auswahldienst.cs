using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.CSharp.RuntimeBinder;

namespace Leo;

/// <summary>„Diese Datei“ ist die Auswahl im Explorer oder auf dem Schreibtisch. Dazu Kopieren, Packen und die Suche nach Doppelten und Großen.
/// Lesen darf die Seite nur, was gerade ausgewählt war: Sie bekommt dafür Marken, keine freie Wahl des Pfads.</summary>
internal sealed class Auswahldienst
{
    private const int HoechstensLesen = 40_000_000;
    private readonly Dictionary<string, string> marken = [];
    private DateTime gewaehlt;
    /// <summary>Was er zuletzt selbst hingelegt hat, mit Abdruck: Nur das nimmt „Rückgängig“ wieder weg, und nur, wenn seitdem niemand daran war.</summary>
    private List<(string Pfad, string Abdruck)> hingelegt = [];

    public Auswahldienst(Huelle h)
    {
        h.Biete("datei.auswahl", async _ =>
        {
            var vorn = Fremdes.Vorn()?.F ?? 0;
            var (ort, pfade, zahl) = await Nebenbei.Tu(() => Auswahl(vorn));
            var wo = Dateidienst.Eigene();
            marken.Clear();
            gewaehlt = DateTime.UtcNow;
            return Wert.O(("programm", "Explorer"), ("ort", Path.GetFileName(ort) is { Length: > 0 } o ? o : ort), ("zahl", zahl), ("dateien", Wert.Liste(pfade.Select((p, i) =>
            {
                var ordner = Directory.Exists(p);
                var id = $"{i + 1}-{Guid.NewGuid():N}";
                marken[id] = p;
                return Wert.O(("id", id), ("name", Path.GetFileName(p)), ("pfad", p), ("ordner", ordner), ("groesse", ordner ? 0 : new FileInfo(p).Length), ("geaendert", Zeit.Text(ordner ? Directory.GetLastWriteTime(p) : File.GetLastWriteTime(p))), ("eigen", Dateiwerk.Erlaubt(p, Orte.Zuhause, wo)));
            }))));
        });
        h.Biete("datei.holen", async a =>
        {
            if (!marken.TryGetValue(a.Pflicht("id", "welche Datei"), out var p) || (DateTime.UtcNow - gewaehlt).TotalMinutes > 10) throw LeoFehler.NichtDa("Diese Auswahl gilt nicht mehr. Bitte wählen Sie die Datei noch einmal aus.");
            if (Directory.Exists(p)) throw LeoFehler.NichtErlaubt("Das ist ein Ordner, keine Datei.");
            if (!Dateiwerk.Erlaubt(p, Orte.Zuhause, Dateidienst.Eigene())) throw LeoFehler.NichtErlaubt("Lesen darf ich nur Dateien aus Ihren eigenen Ordnern.");
            var f = new FileInfo(p);
            if (!f.Exists) throw LeoFehler.NichtDa("Diese Datei gibt es nicht mehr.");
            if (f.Length > HoechstensLesen) throw LeoFehler.NichtErlaubt($"„{f.Name}“ ist größer als 40 MB. So große Dateien lese ich nicht am Stück.");
            var d = await Task.Run(() =>
            {
                using var s = new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                using var m = new MemoryStream();
                s.CopyTo(m);
                return Convert.ToBase64String(m.GetBuffer(), 0, (int)m.Length);
            });
            return Wert.O(("name", f.Name), ("daten", d), ("geaendert", new DateTimeOffset(f.LastWriteTimeUtc).ToUnixTimeMilliseconds()));
        });
        h.Biete("datei.kopieren", async a =>
        {
            var wo = Dateidienst.Eigene();
            var pfade = await Quellen(a, wo);
            var ziel = a["nach"].Wort is { } n ? await Dateidienst.Ziel(n, wo) : Path.GetDirectoryName(pfade[0])!;
            return Hingelegt(await Nebenbei.Tu(() => Dateiwerk.Kopiere(pfade, ziel, Frei)));
        });
        h.Biete("datei.packen", async a =>
        {
            var wo = Dateidienst.Eigene();
            var pfade = await Quellen(a, wo);
            var ziel = a["nach"].Wort is { } n ? await Dateidienst.Ziel(n, wo) : Path.GetDirectoryName(pfade[0])!;
            return Hingelegt(await Nebenbei.Tu(() => Dateiwerk.Packe(pfade, ziel, a["name"].Wort, Frei)));
        });
        h.Biete("datei.zurueck", async _ =>
        {
            if (hingelegt.Count == 0) throw LeoFehler.NichtDa("Da ist nichts, was ich gerade hingelegt hätte.");
            var l = hingelegt;
            hingelegt = [];
            var weg = await Nebenbei.Tu(() => l.Count(x => Dateiwerk.Abdruck(x.Pfad) == x.Abdruck && Win32.InDenKorb(x.Pfad) && !Ordnungswerk.Da(x.Pfad)));
            return Wert.O(("getan", weg), ("geblieben", l.Count - weg));
        });
        h.Biete("datei.zeigen", a =>
        {
            var p = Genau(a.Pflicht("pfad", "welche Datei"));
            Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{p}\"") { UseShellExecute = false })?.Dispose();
            return Wert.O(("name", Path.GetFileName(p)));
        });
        h.Biete("datei.doppelte", async a =>
        {
            // Mit genauen Pfaden: noch einmal vergleichen, bevor etwas davon in den Papierkorb soll.
            string[]? nur = a["pfade"].Elemente is { Count: > 0 } ? await Quellen(a, Dateidienst.Eigene()) : null;
            var orte = nur is null ? await Orte1(a) : [];
            var art = Ordnen.Art(a["art"].Wort);
            return await Task.Run(() =>
            {
                var bis = DateTime.UtcNow.AddSeconds(45);
                var alle = nur is null ? Dateiwerk.Durchsuche(orte, bis, false) : new([.. nur.Where(File.Exists).Select(p => new FileInfo(p)).Select(f => new Dateiwerk.Stueck(f.FullName, f.Length, f.LastWriteTime))], true);
                var r = Dateiwerk.Doppelte(alle.Liste.Where(s => art is null || Ordnen.Gruppe(Path.GetFileName(s.Pfad)) == art), bis);
                return Wert.O(("gesehen", alle.Liste.Count), ("alles", alle.Alles && r.Alles), ("ab", Dateiwerk.Klein), ("zahl", r.Liste.Count), ("gruppen", Wert.Liste(r.Liste.Take(200).Select(g => Wert.O(("groesse", g[0].Bytes), ("dateien", Wert.Liste(g.Select(Zeile))))))));
            });
        });
        h.Biete("datei.grosse", async a =>
        {
            var orte = await Orte1(a);
            var art = Ordnen.Art(a["art"].Wort);
            DateTime? vor = a["monate"].Zahl is > 0 and < 600 and var m ? DateTime.Now.AddMonths(-(int)m) : null;
            return await Task.Run(() =>
            {
                var alle = Dateiwerk.Durchsuche(orte, DateTime.UtcNow.AddSeconds(30), true);
                return Wert.O(("gesehen", alle.Liste.Count), ("alles", alle.Alles), ("ganz", alle.Liste.Sum(s => s.Bytes)), ("dateien", Wert.Liste(Dateiwerk.Grosse(alle.Liste.Where(s => art is null || Ordnen.Gruppe(Path.GetFileName(s.Pfad)) == art), vor).Select(Zeile))));
            });
        });
    }

    private static Wert Zeile(Dateiwerk.Stueck s) => Wert.O(("name", Path.GetFileName(s.Pfad)), ("pfad", s.Pfad), ("ordner", Path.GetFileName(Path.GetDirectoryName(s.Pfad)) ?? ""), ("groesse", s.Bytes), ("geaendert", Zeit.Text(s.Geaendert)));
    private static long Frei(string ordner) => new DriveInfo(Path.GetPathRoot(ordner)!).AvailableFreeSpace;
    /// <summary>Ein genauer Pfad auf diesem PC. Netzpfade verrieten beim Anfassen die Anmeldung an fremde Rechner.</summary>
    private static string Genau(string p)
    {
        if (!Path.IsPathFullyQualified(p) || p.StartsWith(@"\\", StringComparison.Ordinal) || p.StartsWith("//", StringComparison.Ordinal) || p.Contains('"')) throw LeoFehler.NichtErlaubt("Solche Pfade fasse ich nicht an.");
        p = Path.GetFullPath(p);
        return Ordnungswerk.Da(p) ? p : throw LeoFehler.NichtDa($"„{Path.GetFileName(p)}“ gibt es nicht mehr.");
    }
    /// <summary>Welche Ordner er durchsieht: der genannte oder alle eigenen.</summary>
    private static async Task<string[]> Orte1(Wert a)
    {
        var wo = Dateidienst.Eigene();
        return a["ordner"].Wort is { } o ? [await Dateidienst.Ziel(o, wo)] : wo;
    }
    /// <summary>Was kopiert oder gepackt wird: genaue Pfade oder ein Ordner beim Namen.</summary>
    private static async Task<string[]> Quellen(Wert a, string[] wo)
    {
        string[] l = a["ordner"].Wort is { } o ? [await Dateidienst.Ort(o, wo)] : [.. (a["pfade"].Elemente ?? []).Take(1000).Select(w => w.Text).OfType<string>().Select(Genau)];
        if (l.Length == 0) throw LeoFehler.Fehler("Es fehlt: welche Datei.");
        if (l.Any(p => !Dateiwerk.Erlaubt(p, Orte.Zuhause, wo))) throw LeoFehler.NichtErlaubt("Das mache ich nur mit Dateien aus Ihren eigenen Ordnern.");
        return l;
    }
    private Wert Hingelegt(Dateiwerk.Ergebnis e)
    {
        hingelegt = [.. e.Neu.Select(p => (p, Dateiwerk.Abdruck(p)))];
        return Wert.O(("neu", Wert.Liste(e.Neu.Select(p => Wert.O(("name", Path.GetFileName(p)), ("pfad", p))))), ("wo", Path.GetFileName(Path.GetDirectoryName(e.Neu[0])) ?? ""), ("dateien", e.Dateien), ("groesse", e.Bytes), ("verweise", e.Verweise));
    }

    // ---- Auswahl im Explorer

    /// <summary>Das vorderste Fenster des Explorers mit einer Auswahl, sonst der Schreibtisch. Liegt der Schreibtisch vorn, kommt er zuerst.</summary>
    private static (string Ort, List<string> Pfade, int Zahl) Auswahl(IntPtr vorn)
    {
        object fenster;
        try { fenster = ((dynamic)Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application")!)!).Windows(); }
        catch (Exception e) when (e is COMException or RuntimeBinderException or ArgumentNullException) { throw LeoFehler.NichtDa("Der Explorer antwortet gerade nicht."); }
        List<(IntPtr F, object Sicht)> offen = [];
        foreach (var f in (dynamic)fenster) try { offen.Add(((IntPtr)(long)f.HWND, f)); } catch (Exception e) when (e is COMException or RuntimeBinderException) { }
        List<IntPtr> reihe = [];
        Win32.EnumWindows((f, _) => { if (Win32.Klasse(f) == "CabinetWClass" && Win32.IsWindowVisible(f) && !Win32.IsIconic(f)) reihe.Add(f); return 1; }, 0);
        var tischVorn = Win32.Klasse(vorn) is "Progman" or "WorkerW";
        string ort = "";
        if (tischVorn && Gewaehlt(Tisch(fenster), ref ort) is { Pfade.Count: > 0 } t) return (ort, t.Pfade, t.Zahl);
        foreach (var f in reihe)
            // Ein Fenster kann mehrere Tabs haben. Gemeint ist der, der zu sehen ist.
            foreach (var s in offen.Where(o => o.F == f).OrderByDescending(o => Sichtbar(f, o.Sicht)))
            {
                if (Gewaehlt(s.Sicht, ref ort) is { Pfade.Count: > 0 } g) return (ort, g.Pfade, g.Zahl);
                break;
            }
        return !tischVorn && Gewaehlt(Tisch(fenster), ref ort) is { Pfade.Count: > 0 } u ? (ort, u.Pfade, u.Zahl) : ("", [], 0);
    }
    private static (List<string> Pfade, int Zahl)? Gewaehlt(object? sicht, ref string ort)
    {
        if (sicht is null) return null;
        try
        {
            dynamic d = ((dynamic)sicht).Document;
            List<string> l = [];
            var zahl = 0;
            foreach (var i in d.SelectedItems())
            {
                zahl++;
                // Was in einem Zip oder auf einem Handy liegt, hat keinen Pfad auf der Platte.
                if (l.Count < 500 && (string?)i.Path is { } p && Path.IsPathFullyQualified(p) && !p.StartsWith(@"\\", StringComparison.Ordinal) && Ordnungswerk.Da(p)) l.Add(p);
            }
            if (l.Count > 0) ort = Path.GetDirectoryName(l[0]) ?? "";
            return (l, zahl);
        }
        catch (Exception e) when (e is COMException or RuntimeBinderException or InvalidCastException) { return null; }
    }
    /// <summary>Der Schreibtisch steht nicht in der Fensterliste, die Shell gibt ihn nur auf Nachfrage her.</summary>
    private static object? Tisch(object fenster)
    {
        try
        {
            object?[] a = [0, null, 8, 0, 1];
            var hinaus = new ParameterModifier(5);
            hinaus[3] = true;
            return fenster.GetType().InvokeMember("FindWindowSW", BindingFlags.InvokeMethod, null, fenster, a, [hinaus], null, null);
        }
        catch (Exception e) when (e is COMException or TargetInvocationException or MissingMethodException or ArgumentException) { return null; }
    }
    private static bool Sichtbar(IntPtr fenster, object sicht)
    {
        var tab = Win32.FindWindowEx(fenster, 0, "ShellTabWindowClass", null);
        if (tab == 0 || sicht is not IDienstgeber g) return true;
        return g.QueryService(new("4C96BE40-915C-11CF-99D3-00AA004AE837"), new("000214E2-0000-0000-C000-000000000046"), out var o) == 0 && o is IFensterteil t && t.GetWindow(out var f) == 0 && f == tab;
    }
    [ComImport, Guid("6d5140c1-7436-11ce-8034-00aa006009fa"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDienstgeber { [PreserveSig] int QueryService(in Guid dienst, in Guid art, [MarshalAs(UnmanagedType.IUnknown)] out object? o); }
    [ComImport, Guid("00000114-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFensterteil { [PreserveSig] int GetWindow(out IntPtr f); }
}
