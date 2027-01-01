using System.Diagnostics;
using Windows.System;

namespace Leo;

/// <summary>
/// Anrufe und WhatsApp vom PC aus, nur auf Befehl. Angerufen wird über das Programm, das Windows dafür kennt, meist den Smartphone-Link; dort bestätigt der Mensch.
/// „Gesendet“ sagt Leo nur, wenn er es nachgesehen hat.
/// </summary>
internal static class Kontaktwege
{
    public static void Biete(Huelle h, Freigaben f)
    {
        h.Biete("telefon.anrufen", async a =>
        {
            var weg = a["weg"].Wort ?? "telefon";
            if (weg == "facetime") throw LeoFehler.NichtDa("FaceTime gibt es nur auf Geräten von Apple.");
            var n = Adressen.Nummer(a.Pflicht("nummer", "die Nummer"));
            // Einen Anruf kann WhatsApp von außen nicht beginnen, nur das Gespräch öffnen.
            if (weg == "whatsapp") await Oeffne(Adressen.WhatsApp(n, ""), "WhatsApp ist auf diesem PC nicht installiert.");
            else await Oeffne(Adressen.Telefon(n), "Dieser PC kann noch nicht telefonieren. Verbinden Sie dafür Ihr Telefon mit dem Programm „Smartphone-Link“ von Windows.");
            return Wert.O(("stand", "tippen"));
        });
        h.Biete("nachricht.senden", async a =>
        {
            var n = Adressen.Nummer(a.Pflicht("nummer", "die Nummer"));
            var text = a.Pflicht("text", "der Text");
            if (n.Art != Rufnummer.Sorte.Normal) throw LeoFehler.NichtErlaubt("An diese Nummer schreibe ich nicht.");
            if (a["weg"].Wort != "whatsapp") throw LeoFehler.NichtDa("SMS kann dieser PC nicht verschicken. Über WhatsApp geht es.");
            await Oeffne(Adressen.WhatsApp(n, text), "WhatsApp ist auf diesem PC nicht installiert.");
            return Wert.O(("stand", f.Stand("bedienung") == "erlaubt" ? await SchickeAb(text) : "tippen"));
        });
    }

    /// <summary>Übergibt eine Adresse an das Programm, das dafür zuständig ist.</summary>
    public static async Task Oeffne(string adresse, string sonst)
    {
        // Windows reicht lange Adressen gekürzt weiter. Ein Mailentwurf mit halbem Text wäre schlimmer als einer zum Einsetzen.
        if (Adressen.Zulang(adresse) is { } z)
        {
            Clipboard.SetDataObject(z.Text, true, 8, 60);
            adresse = z.Adresse;
            Dialoge.Hinweis("Der Text liegt in der Zwischenablage", "Für die Übergabe an das Mailprogramm ist er zu lang. Der Entwurf öffnet sich gleich ohne Text, dort setzen Sie ihn mit Strg+V ein.");
        }
        var u = new Uri(adresse);
        if (Win32.Zustaendig(u.Scheme) is null && await Launcher.QueryUriSupportAsync(u, LaunchQuerySupportType.Uri) != LaunchQuerySupportStatus.Available) throw LeoFehler.NichtDa(sonst);
        try { Process.Start(new ProcessStartInfo(adresse) { UseShellExecute = true })?.Dispose(); } catch (System.ComponentModel.Win32Exception) { throw LeoFehler.NichtDa(sonst); }
    }

    /// <summary>Drückt die Eingabetaste erst, wenn der eigene Text wirklich im Eingabefeld von WhatsApp steht, und sieht nach, ob er danach im Verlauf steht. Greift der Nutzer dabei selbst ein, bleibt der letzte Druck ihm.</summary>
    private static async Task<string> SchickeAb(string text)
    {
        var soll = Abtaster.Schlicht(text);
        if (soll.Length < 2) return "tippen";
        using var w = new Waechter(static _ => { });
        var hand = new Hand(() => { if (!w.Ruhig) throw new LeoFehler("abgebrochen", "Ich habe angehalten."); });
        async Task<string?> feld() => Fremdes.Vorn() is { } v && v.F == Win32.GetForegroundWindow() && v.Kennung.StartsWith("whatsapp", StringComparison.Ordinal) ? Abtaster.Schlicht(await Task.Run(Abtaster.Feldtext) ?? "") : null;
        try
        {
            for (var i = 0; i < 20 && w.Ruhig; i++)
            {
                await Task.Delay(450);
                if (await feld() != soll) continue;
                await hand.Druecke(new(Tastendruck.Eingabe));
                for (var j = 0; j < 8; j++)
                {
                    await Task.Delay(400);
                    if (await feld() is not { } rest || rest == soll) continue;
                    var f = Win32.GetForegroundWindow();
                    return await Task.Run(() => Abtaster.Steht(f, soll)) ? "gesendet" : "uebergeben";
                }
                return "tippen";
            }
        }
        catch (LeoFehler e) when (e.Code == "abgebrochen") { }
        return "tippen";
    }
}
