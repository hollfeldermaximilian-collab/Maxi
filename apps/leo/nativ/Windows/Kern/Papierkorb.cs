using System.Buffers.Binary;
using System.Text;

namespace Leo;

/// <summary>
/// Findet im Papierkorb von Windows wieder, was gerade hineingelegt wurde. Zu jeder Datei <c>$R…</c> liegt dort ein Zettel <c>$I…</c> mit altem Platz und Zeit.
/// </summary>
public static class Papierkorb
{
    /// <summary>Alter Platz und Zeit laut Zettel. Null, wenn er unleserlich ist.</summary>
    public static (string Pfad, DateTime Zeit)? Zettel(ReadOnlySpan<byte> d)
    {
        if (d.Length < 28) return null;
        var art = BinaryPrimitives.ReadInt64LittleEndian(d);
        var zeit = BinaryPrimitives.ReadInt64LittleEndian(d[16..]);
        ReadOnlySpan<byte> p;
        if (art == 1) p = d[24..];
        else if (art == 2 && BinaryPrimitives.ReadInt32LittleEndian(d[24..]) is > 0 and < 33_000 and var n && d.Length >= 28 + 2 * n) p = d.Slice(28, 2 * n);
        else return null;
        var t = Encoding.Unicode.GetString(p[..(p.Length & ~1)]);
        var ende = t.IndexOf('\0');
        if (ende >= 0) t = t[..ende];
        return t.Length > 0 && zeit is > 0 and < 2650467743999999999 ? (t, DateTime.FromFileTimeUtc(zeit)) : null;
    }
    /// <summary>Wo die Datei jetzt liegt. Gab es mehrere mit demselben Namen, die jüngste.</summary>
    public static string? Finde(string korb, string alterPlatz)
    {
        (string Ort, DateTime Zeit)? beste = null;
        foreach (var i in Directory.EnumerateFiles(korb, "$I*"))
        {
            byte[] d;
            try { if (new FileInfo(i).Length > 70_000) continue; d = File.ReadAllBytes(i); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { continue; }
            if (Zettel(d) is not { } z || !z.Pfad.Equals(alterPlatz, StringComparison.OrdinalIgnoreCase) || beste is { } b && b.Zeit >= z.Zeit) continue;
            var ort = Path.Combine(korb, "$R" + Path.GetFileName(i)[2..]);
            if (Ordnungswerk.Da(ort)) beste = (ort, z.Zeit);
        }
        return beste?.Ort;
    }
    /// <summary>Holt die Datei an ihren alten Platz zurück und nimmt den Zettel weg, sonst zeigte der Papierkorb einen leeren Eintrag.</summary>
    public static bool Hole(string ort, string alterPlatz)
    {
        var name = Path.GetFileName(ort);
        if (!name.StartsWith("$R", StringComparison.Ordinal) || !Ordnungswerk.Da(ort) || Ordnungswerk.Da(alterPlatz) || !Directory.Exists(Path.GetDirectoryName(alterPlatz))) return false;
        if (Directory.Exists(ort)) Directory.Move(ort, alterPlatz); else File.Move(ort, alterPlatz, false);
        try { File.Delete(Path.Combine(Path.GetDirectoryName(ort)!, "$I" + name[2..])); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return true;
    }
}
