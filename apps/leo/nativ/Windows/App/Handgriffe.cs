using System.Drawing.Imaging;
using System.Globalization;
using Microsoft.Win32;

namespace Leo;

/// <summary>Kleine Handgriffe am PC selbst: hell oder dunkel, ein Bildschirmfoto als Datei, was erlaubt ist.</summary>
internal static class Handgriffe
{
    private const string aussehen = @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
    private static bool Dunkel => Registry.GetValue(aussehen, "AppsUseLightTheme", 1) is 0;

    public static void Biete(Huelle h, Bildschirm b, Freigaben f)
    {
        // Ohne Angabe nur nachsehen.
        h.Biete("system.aussehen", a =>
        {
            if (a["dunkel"].Ja is not { } d) return Wert.O(("dunkel", Dunkel));
            foreach (var n in new[] { "AppsUseLightTheme", "SystemUsesLightTheme" }) Registry.SetValue(aussehen, n, d ? 0 : 1, RegistryValueKind.DWord);
            // Erst die Nachricht an alle lässt Taskleiste und offene Programme nachziehen.
            Win32.Umgestellt("ImmersiveColorSet");
            return Dunkel == d ? Wert.O(("dunkel", d)) : throw LeoFehler.Fehler("Das Aussehen ließ sich nicht umstellen.");
        });
        // Wie Windows+Druck, nur ohne Leo darauf. Was er nicht ansehen darf, ist auch hier abgedeckt.
        h.Biete("bildschirm.foto", async _ =>
        {
            b.Erbitte();
            using var bild = await b.Foto(Bildschirm.Schirm(Fremdes.Vorn()?.F), 12_000);
            var p = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), $"Bildschirmfoto {DateTime.Now.ToString("yyyy-MM-dd 'um' HH.mm.ss", CultureInfo.InvariantCulture)}.png");
            await Task.Run(() => bild.Save(p, ImageFormat.Png));
            return Wert.O(("name", Path.GetFileName(p)), ("pfad", p));
        });
        // Auf dem PC gilt allein, was der Nutzer Leo gesagt hat; neu anfangen muss dafür nichts.
        h.Biete("recht.stand", _ => Wert.O(("bildschirm", f.Stand("bildschirm")), ("bedienung", f.Stand("bedienung"))));
    }
}
