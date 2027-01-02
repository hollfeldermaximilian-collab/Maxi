using System.Diagnostics;
using Microsoft.Win32;

namespace Leo;

/// <summary>
/// Erlaubnisse, jede für sich. Windows fragt bei gewöhnlichen Programmen nicht selbst, bevor sie das Mikrofon öffnen. Darum fragt Leo und hält sich daran;
/// was in den Windows-Einstellungen gesperrt ist, gilt zusätzlich.
/// </summary>
internal sealed class Freigaben
{
    private static readonly string[] alle = ["mikrofon", "mitteilungen", "kalender", "kontakte", "gesundheit", "bildschirm", "bedienung", "haus", "standort"];
    private readonly Dictionary<string, (Func<string> Stand, Func<Task<string>> Frage)> arten = [];

    public Freigaben(Huelle h)
    {
        h.Biete("freigabe.stand", _ => Wert.O([.. alle.Select(a => (a, (Wert)Stand(a)))]));
        h.Biete("freigabe.frage", async a => Wert.O(("stand", arten.TryGetValue(a.Pflicht("art", "welche Erlaubnis"), out var e) ? await e.Frage() : throw LeoFehler.NichtDa("Das gibt es auf diesem PC nicht."))));
        h.Biete("freigabe.oeffne", a => { Oeffne(a.Pflicht("art", "welche Erlaubnis")); return Wert.Leer; });
    }
    public void Nimm(string art, Func<string> stand, Func<Task<string>> frage) => arten[art] = (stand, frage);
    /// <summary>Etwas, wofür Windows keine Sperre kennt: Es zählt, was der Nutzer Leo gesagt hat.</summary>
    /// <param name="windows">Name in den Datenschutz-Einstellungen von Windows, falls es dort einen Schalter gibt.</param>
    public void Nimm(string art, string? windows = null, Action? danach = null) => Nimm(art,
        () => windows is not null && Gesperrt(windows) ? "abgelehnt" : Orte.Merker.Ja("darf." + art) ? "erlaubt" : "offen",
        () => { if (windows is null || !Gesperrt(windows)) { Orte.Merker.Setze("darf." + art, true); danach?.Invoke(); } return Task.FromResult(Stand(art)); });
    /// <summary>Fragt beim ersten Befehl, der es braucht. Ohne Ja geschieht nichts.</summary>
    public void Erbitte(string art, string titel, string text)
    {
        if (Stand(art) == "erlaubt") return;
        if (!Dialoge.Frage(titel, text, "Erlauben", "Nicht jetzt")) throw LeoFehler.NichtErlaubt("Gut, dann lasse ich es.");
        Orte.Merker.Setze("darf." + art, true);
    }
    public string Stand(string art) => arten.TryGetValue(art, out var e) ? e.Stand() : "fehlt";

    private const string speicher = @"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\";
    /// <summary>Steht der Schalter in den Windows-Einstellungen auf Aus, für alle oder für gewöhnliche Programme?</summary>
    private static bool Gesperrt(string was)
    {
        bool aus(RegistryKey r, string p) { using var k = r.OpenSubKey(speicher + p); return k?.GetValue("Value") as string == "Deny"; }
        return aus(Registry.LocalMachine, was) || aus(Registry.CurrentUser, was) || aus(Registry.CurrentUser, was + @"\NonPackaged");
    }
    /// <summary>Nimmt gerade ein anderes Programm auf, etwa eine Videokonferenz?</summary>
    public static bool FremdesMikrofon() => InBenutzung("microphone", []);
    /// <summary>Benutzt gerade ein anderes Programm die Kamera? Leos eigene Seite sieht durch den Browserkern von Windows, der zählt darum nicht.</summary>
    public static bool FremdeKamera() => InBenutzung("webcam", ["msedgewebview2.exe"]);
    /// <summary>Windows führt darüber Buch: Ohne Ende läuft es noch.</summary>
    private static bool InBenutzung(string was, string[] ohne)
    {
        var ich = Orte.Programm.Replace('\\', '#');
        bool laeuft(string p, bool eigene)
        {
            using var k = Registry.CurrentUser.OpenSubKey(speicher + p);
            foreach (var n in k?.GetSubKeyNames() ?? [])
            {
                if (n == "NonPackaged" || eigene && (n.Equals(ich, StringComparison.OrdinalIgnoreCase) || ohne.Any(o => n.EndsWith('#' + o, StringComparison.OrdinalIgnoreCase)))) continue;
                using var u = k!.OpenSubKey(n);
                if (u?.GetValue("LastUsedTimeStart") is long and > 0 && u.GetValue("LastUsedTimeStop") is 0L) return true;
            }
            return false;
        }
        return laeuft(was, false) || laeuft(was + @"\NonPackaged", true);
    }

    /// <summary>Öffnet die Windows-Einstellungen an der passenden Stelle.</summary>
    public static void Oeffne(string art)
    {
        var t = art switch { "mikrofon" => "privacy-microphone", "mitteilungen" => "notifications", "standort" => "privacy-location", "ton" => "sound", _ => "privacy" };
        Process.Start(new ProcessStartInfo("ms-settings:" + t) { UseShellExecute = true })?.Dispose();
    }
}
