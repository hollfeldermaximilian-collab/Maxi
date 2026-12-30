using System.Security;
using Microsoft.Win32;
using Windows.Data.Xml.Dom;
using Windows.UI.Notifications;

namespace Leo;

/// <summary>Mitteilungen von Windows. Geplante kommen auch, wenn Leo zu ist, denn Windows stellt sie zu.</summary>
internal sealed class Mitteiler
{
    public const string Kennung = "Leo.PC";
    private readonly ToastNotifier? amt;
    /// <summary>Ist die Seite gerade zu sehen, meldet sie sich selbst; ein Banner käme doppelt.</summary>
    public Func<bool> Sichtbar { get; set; } = static () => false;

    public Mitteiler(Huelle h)
    {
        try
        {
            using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Classes\AppUserModelId\" + Kennung))
            {
                var bild = Path.Combine(Orte.Eigene, "ion.png");
                if (!File.Exists(bild)) { Directory.CreateDirectory(Orte.Eigene); using var i = new Icon(Zeichen.App, 256, 256); using var b = i.ToBitmap(); b.Save(bild, System.Drawing.Imaging.ImageFormat.Png); }
                k.SetValue("DisplayName", "L.E.O.");
                k.SetValue("IconUri", bild);
            }
            amt = ToastNotificationManager.CreateToastNotifier(Kennung);
        }
        catch (Exception e) { Protokoll.Fehler("Mitteilungen", e); return; }
        h.Biete("mitteilung.planen", a =>
        {
            var id = a.Pflicht("id", "eine Kennung");
            Plane(id, a["titel"].Wort ?? "L.E.O.", a["text"].Wort ?? "", Zeit.Lies(a["zeit"]));
            return Wert.O(("id", id));
        });
        h.Biete("mitteilung.loeschen", a => { var id = a.Pflicht("id", "eine Kennung"); Loesche(id); return Wert.O(("id", id)); });
    }
    public string Stand()
    {
        try { return amt is null ? "fehlt" : amt.Setting == NotificationSetting.Enabled ? "erlaubt" : "abgelehnt"; }
        // Vor der allerersten Mitteilung kennt Windows den Absender noch nicht.
        catch (Exception) { return "erlaubt"; }
    }

    // Windows kürzt lange Kennungen, darum eine feste kurze.
    private static string Marke(string id) => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(id)))[..16];
    private static XmlDocument Blatt(string titel, string text)
    {
        var x = new XmlDocument();
        x.LoadXml($"<toast activationType=\"protocol\" launch=\"leo-pc:zeige\"><visual><binding template=\"ToastGeneric\"><text>{SecurityElement.Escape(titel)}</text><text>{SecurityElement.Escape(text)}</text></binding></visual></toast>");
        return x;
    }
    public void Plane(string id, string titel, string text, DateTimeOffset? zeit)
    {
        if (amt is null || Stand() == "abgelehnt") throw LeoFehler.NichtErlaubt("Mitteilungen sind für mich in Windows ausgeschaltet.");
        var m = Marke(id);
        if (zeit is { } z && z > DateTimeOffset.Now.AddSeconds(3))
        {
            Loesche(id);
            amt.AddToSchedule(new ScheduledToastNotification(Blatt(titel, text), z) { Tag = m, Group = "ion", Id = m });
            return;
        }
        if (!Sichtbar()) amt.Show(new ToastNotification(Blatt(titel, text)) { Tag = m, Group = "ion" });
    }
    public void Loesche(string id)
    {
        if (amt is null) return;
        var m = Marke(id);
        foreach (var t in amt.GetScheduledToastNotifications().Where(t => t.Tag == m).ToList()) amt.RemoveFromSchedule(t);
        try { ToastNotificationManager.History.Remove(m, "ion", Kennung); } catch (Exception) { }
    }
    /// <summary>Stellt die geplanten Mitteilungen auf den Stand der Listen, ohne die Seite.</summary>
    public void PlaneAus(Ablage a)
    {
        if (amt is null || Stand() == "abgelehnt") return;
        try
        {
            var soll = Planung.Aus(a, DateTimeOffset.Now);
            var alt = Orte.Merker.Text("geplant")?.Split(' ', StringSplitOptions.RemoveEmptyEntries).ToHashSet() ?? [];
            var neu = soll.Select(e => Marke(e.Id)).ToHashSet();
            foreach (var t in amt.GetScheduledToastNotifications().Where(t => alt.Contains(t.Tag) && !neu.Contains(t.Tag)).ToList()) amt.RemoveFromSchedule(t);
            foreach (var e in soll) Plane(e.Id, e.Titel, e.Text, e.Zeit);
            Orte.Merker.Setze("geplant", string.Join(' ', neu));
        }
        catch (Exception e) when (e is not LeoFehler) { Protokoll.Fehler("Planung", e); }
    }
}
