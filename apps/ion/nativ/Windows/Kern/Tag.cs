namespace Ion;

/// <summary>Wann der Tag für Ion beginnt: beim ersten Angehen des Rechners nach vier Uhr früh, einmal je Tag. Regeln wie in <c>Tag.swift</c>.</summary>
public sealed class Tagwaechter(string? gemeldet = null)
{
    public const string Liste = "tage";
    /// <summary>Wer um halb eins noch wach ist, bekommt den Bericht erst am Morgen.</summary>
    public static string Tag(DateTimeOffset? d = null) => Zeit.Tag((d ?? DateTimeOffset.Now).AddHours(-4));

    private string? gemeldet = gemeldet;
    /// <summary>Wahr genau beim ersten Mal am Tag, wenn auch die Ablage noch nichts weiß.</summary>
    public bool Beginnt(DateTimeOffset d, Func<string, bool> schonErledigt)
    {
        var t = Tag(d);
        if (gemeldet == t) return false;
        gemeldet = t;
        return !schonErledigt(t);
    }
    /// <summary>Warum der Bericht nicht vorgelesen wird, in fester Reihenfolge. Unbekanntes zählt nicht als Grund.</summary>
    public static string? Grund(bool? fokus, bool? tonAus, bool? mikrofonBelegt, bool? termin) =>
        fokus == true ? "fokus" : mikrofonBelegt == true ? "mikrofon" : termin == true ? "termin" : tonAus == true ? "ton" : null;
}

/// <summary>Mitteilungen, die auch ohne die Seite kommen sollen, aus ihren Listen.</summary>
public static class Planung
{
    public sealed record Eintrag(string Id, string Titel, string Text, DateTimeOffset Zeit);
    /// <summary>Tage Vorlauf je Art, wie <c>ARTEN</c> in der Seite.</summary>
    private static readonly Dictionary<string, int> vorlauf = new() { ["Vertrag"] = 14, ["Rechnung"] = 2, ["Geburtstag"] = 1, ["Termin"] = 0 };

    /// <summary>Die nächsten Mitteilungen, früheste zuerst.</summary>
    public static List<Eintrag> Aus(Ablage ablage, DateTimeOffset jetzt, int hoechstens = 50)
    {
        List<Eintrag> l = [];
        DateTimeOffset ort(DateTime t) => new(t, TimeZoneInfo.Local.GetUtcOffset(t));
        foreach (var e in ablage.Lies("erinnerungen"))
        {
            if (e["pausiert"].Ja == true || Zeit.Lies(e["faellig"]) is not { } d || d <= jetzt || e["id"].Text is not { } id) continue;
            // Dieselbe Kennung wie in der Seite, damit nichts doppelt kommt.
            l.Add(new("e" + id, e["art"].Text switch { "timer" => "Timer", "wecker" => "Wecker", _ => "Erinnerung" }, e["text"].Wort ?? "Es ist so weit.", d));
        }
        foreach (var e in ablage.Lies("fristen"))
        {
            if (e["id"].Text is not { } id || e["datum"].Wort is not { } roh || e["name"].Wort is not { } name || e["art"].Text is not { } art || Zeit.Lies(roh) is not { } d) continue;
            var nurTag = Zeit.IstNurTag(roh);
            if (art == "Geburtstag")
            {
                DateTimeOffset im(int jahr) => ort(new DateTime(jahr, d.Month, Math.Min(d.Day, DateTime.DaysInMonth(jahr, d.Month)), 9, 0, 0));
                var n = im(jetzt.Year);
                l.Add(new("fristen-" + id, "Geburtstag", $"Heute hat {name} Geburtstag.", n > jetzt ? n : im(jetzt.Year + 1)));
                continue;
            }
            d = nurTag ? ort(d.Date.AddDays(-vorlauf.GetValueOrDefault(art, 7)).AddHours(9)) : d.AddHours(-1);
            if (d > jetzt) l.Add(new("fristen-" + id, art, nurTag ? $"{name}, Frist am {int.Parse(roh[8..10])}.{int.Parse(roh[5..7])}." : $"{name} um {roh[11..16]} Uhr", d));
        }
        return [.. l.OrderBy(e => e.Zeit).Take(hoechstens)];
    }
}
