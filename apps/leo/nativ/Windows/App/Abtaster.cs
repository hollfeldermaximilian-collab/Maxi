using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using Interop.UIAutomationClient;

namespace Leo;

/// <summary>
/// Liest ein Fenster über die Benutzeroberflächenautomatisierung von Windows ab: was dort steht und was man anfassen kann. Mit Zeitgrenze, denn manche Seite hat zehntausend Teile.
/// Alles hier gehört neben den Hauptfaden.
/// </summary>
internal static class Abtaster
{
    /// <param name="Zu">der wievielte gefundene Dialog, zu dem es gehört</param>
    internal sealed record Stueck(Steuern.Teil Teil, IUIAutomationElement E, Feld Sicht, int Zu = -1);
    /// <summary>Was auf keinem Bild stehen darf: ein Feld für Geheimes oder ein Text mit Schlüssel, Karten- oder Kontonummer.</summary>
    /// <param name="Stellen">nur die Stellen im Text, nicht das ganze Element</param>
    internal sealed record Versteck(IUIAutomationElement E, Feld Sicht, bool Stellen);
    internal sealed record Fund(string Titel = "", string Adresse = "", IUIAutomationElement? Netz = null)
    {
        public IReadOnlyList<Stueck> Teile { get; init; } = [];
        public IReadOnlyList<Versteck> Geheim { get; init; } = [];
        public Dialog? Dialog { get; init; }
        /// <summary>Falsch, wenn die Zeit nicht für alles reichte.</summary>
        public bool Ganz { get; init; } = true;
    }

    private const int rahmen = 30001, art = 30003, name = 30005, fokus = 30008, aktivierbar = 30009, an = 30010, klasse = 30012, hilfe = 30013, kennwort = 30019, verdeckt = 30022, schaltbar = 30041, textlich = 30040, wert = 30045, nurLesen = 30046, zahl = 30047, gewaehlt = 30079, geschaltet = 30086, webrolle = 30101, hatWert = 30043, modal = 30077, abfrage = 30174;
    private static readonly Lazy<(IUIAutomation A, IUIAutomationCacheRequest Alles)> werk = new(() =>
    {
        IUIAutomation a = new CUIAutomation8Class();
        if (a is IUIAutomation2 z) { z.ConnectionTimeout = 1000; z.TransactionTimeout = 1500; }
        var r = a.CreateCacheRequest();
        foreach (var p in new[] { rahmen, art, name, fokus, aktivierbar, an, klasse, hilfe, kennwort, verdeckt, schaltbar, textlich, wert, nurLesen, zahl, gewaehlt, geschaltet, webrolle, hatWert }) r.AddProperty(p);
        // Ältere Windows kennen diese beiden noch nicht.
        foreach (var p in new[] { modal, abfrage }) try { r.AddProperty(p); } catch (Exception e) when (e is COMException or ArgumentException) { }
        return (a, r);
    });
    private static T? Versuche<T>(Func<T?> f) where T : class { try { return f(); } catch (Exception e) when (e is COMException or InvalidOperationException or TimeoutException or UnauthorizedAccessException or ElementNichtDa) { return null; } }
    private sealed class ElementNichtDa : Exception;

    // Was fehlt, kommt als eigener Platzhalter und ist dann einfach nicht vom gefragten Typ.
    private static string Text(IUIAutomationElement e, int p) => e.GetCachedPropertyValue(p) as string ?? "";
    private static int Zahl(IUIAutomationElement e, int p, int sonst = 0) => e.GetCachedPropertyValue(p) is int i ? i : sonst;
    private static bool Ja(IUIAutomationElement e, int p) => e.GetCachedPropertyValue(p) is true;
    private static bool Jung(IUIAutomationElement e, int p) { try { return Ja(e, p); } catch (Exception x) when (x is COMException or InvalidOperationException or ArgumentException) { return false; } }
    private static Feld Lage(tagRECT r) => new(r.left, r.top, Math.Max(0, r.right - r.left), Math.Max(0, r.bottom - r.top));
    private static Feld Schnitt(Feld a, Feld b)
    {
        double x = Math.Max(a.X, b.X), y = Math.Max(a.Y, b.Y);
        return new(x, y, Math.Max(0, Math.Min(a.Rechts, b.Rechts) - x), Math.Max(0, Math.Min(a.Unten, b.Unten) - y));
    }

    private static bool Schreibbar(IUIAutomationElement e) => Ja(e, aktivierbar) && (Ja(e, hatWert) ? !Ja(e, nurLesen) : Zahl(e, art) == 50030 && Ja(e, textlich) && Text(e, klasse) == "_WwG");
    private static Steuern.Rolle? Rolle(IUIAutomationElement e, Feld lage) => Steuern.RolleVon(Zahl(e, art), Text(e, webrolle), Ja(e, kennwort), Ja(e, schaltbar), Schreibbar(e), lage.H > 60);
    private static Steuern.Teil? Teil(IUIAutomationElement e, Feld lage)
    {
        if (Rolle(e, lage) is not { } r) return null;
        // Name, wie ihn ein Mensch läse: Aufschrift, sonst der Hilfetext.
        var n = Text(e, name) is { Length: > 0 } t ? t : Text(e, hilfe);
        var w = r switch
        {
            Steuern.Rolle.Kennwort or Steuern.Rolle.Text => "",
            Steuern.Rolle.Kaestchen or Steuern.Rolle.Schalter => Zahl(e, geschaltet, 9) switch { 1 => "an", 0 => "aus", 2 => "teils", _ => "" },
            Steuern.Rolle.Wahl => Ja(e, gewaehlt) ? "an" : "aus",
            Steuern.Rolle.Regler => e.GetCachedPropertyValue(zahl) is double d ? d.ToString("0.###", CultureInfo.InvariantCulture) : Text(e, wert),
            Steuern.Rolle.Link => "",
            _ => Text(e, wert)
        };
        return new(r, n, w, lage, aus: e.GetCachedPropertyValue(an) is false, fokus: Ja(e, fokus));
    }

    /// <summary>Der Name, den ein Fenster Vorleseprogrammen nennt. Dort steht „Inkognito“ auch dann, wenn es im Titel fehlt.</summary>
    public static string Name(IntPtr f) => Versuche(() => werk.Value.A.ElementFromHandle(f).CurrentName) ?? "";
    /// <summary>Das erste Lesen weckt bei Browsern erst die Auskunft über die Seite. Danach muss man einen Augenblick warten.</summary>
    public static void Wecke(IntPtr f) => Versuche(() => { var (a, r) = werk.Value; return a.ElementFromHandle(f).FindFirstBuildCache(TreeScope.TreeScope_Descendants, a.CreatePropertyCondition(art, 50030), r); });

    /// <summary>Was andere Teile enthält, heißt oft wie sein Inhalt. Dort werden nur die Teile geprüft, sonst würde gleich die ganze Seite schwarz.</summary>
    private static bool Behaelter(int was) => was is 50032 or 50033 or 50026 or 50008 or 50023 or 50028 or 50036 or 50009 or 50010 or 50021 or 50018 or 50030;
    /// <returns>null: unbedenklich. Falsch: das ganze Element. Wahr: nur die Stellen im Text.</returns>
    private static bool? Heikel(IUIAutomationElement e, int was, Feld lage)
    {
        if (Ja(e, kennwort) || Teil(e, lage)?.Geheim == true) return false;
        var w = Text(e, wert);
        // Große Textflächen: Editor, Word, Eingabeaufforderung. Eine Webseite nennt als Wert ihre Adresse, ihr Text kommt in Teilen.
        if (was == 50004 || was == 50030 && !w.Contains("://") || lage.H > 200 && !Behaelter(was) && Ja(e, textlich)) return Geheimtext.Drin(w) || Ja(e, textlich) && Sichtbar(e) is { } t && Geheimtext.Drin(t) ? true : null;
        return !Behaelter(was) && (Geheimtext.Drin(Text(e, name)) || was is 50007 or 50029 && Geheimtext.Drin(w)) ? false : null;
    }
    private static string? Sichtbar(IUIAutomationElement e) => Versuche(() =>
    {
        if (e.GetCurrentPattern(10014) is not IUIAutomationTextPattern m || m.GetVisibleRanges() is not { } l) return null;
        return string.Concat(Enumerable.Range(0, Math.Min(400, l.Length)).Select(i => l.GetElement(i).GetText(20_000)));
    });
    /// <summary>Die Flächen der geheimen Stellen in einem großen Text. Null, wenn das Programm sie nicht genau nennt: Dann wird alles schwarz.</summary>
    private static List<Feld>? Textstellen(IUIAutomationElement e) => Versuche(() =>
    {
        if (e.GetCurrentPattern(10014) is not IUIAutomationTextPattern m || m.GetVisibleRanges() is not { } l) return null;
        List<Feld> aus = [];
        var (alles, zahl) = ("", 0);
        for (var i = 0; i < Math.Min(400, l.Length); i++)
        {
            var b = l.GetElement(i);
            var t = b.GetText(20_000);
            alles += t;
            var stellen = Geheimtext.Stellen(t);
            zahl += stellen.Count;
            foreach (var wort in stellen.Select(s => t.Substring(s.Ab, s.Lang)).Distinct())
            {
                var (rest, da) = (b.Clone(), false);
                for (var k = 0; k < 50 && rest.FindText(wort, 0, 0) is { } x; k++)
                {
                    da = true;
                    if (x.GetBoundingRectangles() is double[] r) for (var j = 0; j + 3 < r.Length; j += 4) aus.Add(new(r[j], r[j + 1], r[j + 2], r[j + 3]));
                    rest.MoveEndpointByRange(TextPatternRangeEndpoint.TextPatternRangeEndpoint_Start, x, TextPatternRangeEndpoint.TextPatternRangeEndpoint_End);
                }
                if (!da) return null;
            }
        }
        // Steht eine Nummer über zwei Zeilen, findet sie sich nur im Ganzen.
        return Geheimtext.Stellen(alles).Count > zahl ? null : aus;
    });
    /// <summary>Wo das Geheime in diesem Augenblick liegt, in Bildschirmpunkten.</summary>
    public static List<Feld> Flecken(IEnumerable<Versteck> l)
    {
        List<Feld> aus = [];
        foreach (var v in l)
            try
            {
                var r = Schnitt(Lage(v.E.CurrentBoundingRectangle), v.Sicht);
                if (r.B <= 0 || r.H <= 0) continue;
                if (v.Stellen && Textstellen(v.E) is { } s) aus.AddRange(s.Select(x => Schnitt(x, r)).Where(x => x is { B: > 0, H: > 0 })); else aus.Add(r);
            }
            catch (Exception e) when (e is COMException or InvalidOperationException or TimeoutException or UnauthorizedAccessException) { }
        return aus;
    }

    public static Fund Lies(IntPtr f, Feld schirm, int hoechstens = 1800)
    {
        var (a, alles) = werk.Value;
        var uhr = Stopwatch.StartNew();
        List<Stueck> roh = [];
        List<Versteck> geheim = [];
        List<(string Titel, List<string> Texte, List<string> Knoepfe, bool Sicher)> dialoge = [];
        List<(IUIAutomationElement E, Feld Sicht, int Zeile, int Zu)> reihe = [];
        // Offene Menüs und Auswahllisten sind eigene Fenster und liegen über allem.
        _ = Win32.GetWindowThreadProcessId(f, out var pid);
        Win32.EnumWindows((w, p) =>
        {
            _ = Win32.GetWindowThreadProcessId(w, out var q);
            if (q == pid && w != f && Win32.IsWindowVisible(w) && !Win32.Verhuellt(w) && Win32.Klasse(w) is "#32768" or "ComboLBox" or "Xaml_WindowedPopupClass" or "Microsoft.UI.Content.PopupWindowSiteBridge" or "Chrome_WidgetWin_2" && Versuche(() => a.ElementFromHandleBuildCache(w, alles)) is { } m) reihe.Add((m, schirm, -1, -1));
            return w == f ? 0 : 1;
        }, 0);
        if (Versuche(() => a.ElementFromHandleBuildCache(f, alles)) is { } fenster) reihe.Add((fenster, schirm, -1, -1));
        IUIAutomationElement? netz = null;
        var adresse = "";
        var n = 0;
        for (; n < reihe.Count && n < 3500 && uhr.ElapsedMilliseconds < hoechstens; n++)
        {
            var (e, sicht, zeile, zu) = reihe[n];
            try
            {
                var lage = Lage(e.CachedBoundingRectangle);
                var was = Zahl(e, art);
                var (innen, naechste) = (sicht, zeile);
                if (lage is { B: > 0, H: > 0 })
                {
                    var s = Schnitt(lage, sicht);
                    if (s.B <= 0 || s.H <= 0) continue;
                    // Fenster, Liste, Bereich, Menü, Dokument, Baum, Tabelle: Was darüber hinausragt, sieht niemand.
                    if (was is 50032 or 50008 or 50033 or 50009 or 50030 or 50023 or 50028 or 50036) innen = s;
                }
                // Windows kennzeichnet Abfragen selbst, eine Webseite nennt ihre Rolle. Ein Hinweis auf Cookies ist noch keine Meldung, das entscheidet der Kern am Wortlaut.
                if (zu < 0 && (Text(e, webrolle) is "dialog" or "alertdialog" || was == 50032 && (Text(e, klasse) == "#32770" || Jung(e, modal)) || Jung(e, abfrage)))
                {
                    zu = dialoge.Count;
                    dialoge.Add((Text(e, name), [], [], Text(e, webrolle) is not "dialog"));
                }
                if (lage is { B: > 0, H: > 0 } && Heikel(e, was, lage) is { } stellen) geheim.Add(new(e, sicht, stellen));
                if (was == 50030 && netz is null && Text(e, wert) is var u && u.Contains("://") && !u.Contains('\n')) (netz, adresse) = (e, u);
                if (!Ja(e, verdeckt) && Teil(e, lage) is { } t)
                {
                    var s = Schnitt(lage, sicht);
                    if (zu >= 0 && t.Name.Length > 0) { if (t.Rolle == Steuern.Rolle.Text) dialoge[zu].Texte.Add(t.Name); else if (t.Rolle == Steuern.Rolle.Knopf) dialoge[zu].Knoepfe.Add(t.Name); }
                    if (t.Rolle == Steuern.Rolle.Text && zeile >= 0 && roh[zeile].Teil is { Name.Length: < 70 } z && t.Name.Length > 0 && !z.Name.Contains(t.Name))
                        // Eine Zeile oder ein Knopf ohne eigene Aufschrift heißt wie der Text darin.
                        roh[zeile] = roh[zeile] with { Teil = z with { Name = Steuern.Kurz(z.Name.Length == 0 ? t.Name : z.Name + ", " + t.Name), Verdeckt = z.Verdeckt || t.Verdeckt } };
                    else if (s is { B: >= 4, H: >= 4 })
                    {
                        roh.Add(new(t with { Rahmen = s }, e, sicht, zu));
                        if (t.Name.Length == 0 && t.Rolle is Steuern.Rolle.Zeile or Steuern.Rolle.Knopf or Steuern.Rolle.Link or Steuern.Rolle.Menuepunkt or Steuern.Rolle.Reiter) naechste = roh.Count - 1; else if (t.Rolle != Steuern.Rolle.Text) naechste = -1;
                    }
                }
                var kinder = e.FindAllBuildCache(TreeScope.TreeScope_Children, a.ControlViewCondition, alles);
                for (var k = 0; k < Math.Min(600, kinder.Length); k++) reihe.Add((kinder.GetElement(k), innen, naechste, zu));
            }
            catch (Exception x) when (x is COMException or InvalidOperationException or TimeoutException or UnauthorizedAccessException) { }
        }
        // Zuerst zählt, was Windows selbst eine Abfrage nennt.
        var (dialog, welcher) = (default(Dialog), -1);
        foreach (var sicher in new[] { true, false })
            for (var i = 0; i < dialoge.Count && dialog is null; i++)
                if (dialoge[i] is var d && d.Sicher == sicher && Dialog.Aus(d.Titel, d.Texte, d.Knoepfe, sicher && d.Knoepfe.Count <= 5 && d.Texte.Count <= 12) is { } x) (dialog, welcher) = (x, i);
        if (dialog is not null) for (var i = 0; i < roh.Count; i++) if (roh[i].Zu == welcher) roh[i] = roh[i] with { Teil = roh[i].Teil with { Dialog = true } };
        // Geordnet wird im Kern. Der Rahmen verrät danach, welches Element zu welcher Nummer gehört.
        return new(Win32.Titel(f), adresse, netz) { Geheim = geheim, Dialog = dialog, Ganz = n >= reihe.Count, Teile = [.. Steuern.Ordne([.. roh.Select(r => r.Teil)]).Select(t => roh.First(r => r.Teil.Rolle == t.Rolle && r.Teil.Name == t.Name && r.Teil.Rahmen == t.Rahmen) with { Teil = t })] };
    }

    public static string Adresse(IUIAutomationElement? netz) => netz is null ? "" : Versuche(() => netz.GetCurrentPropertyValue(wert) as string) ?? "";
    /// <summary>Wo das Element jetzt liegt. Seit dem Foto kann es gewandert sein.</summary>
    public static Feld Rahmen(Stueck s) { try { return Schnitt(Lage(s.E.CurrentBoundingRectangle), s.Sicht); } catch (Exception e) when (e is COMException or InvalidOperationException) { return default; } }

    private static IUIAutomationElement? Aktiv => Versuche(() => werk.Value.A.GetFocusedElementBuildCache(werk.Value.Alles));
    public static Steuern.Teil? Fokus()
    {
        if (Aktiv is not { } e) return null;
        // Ein beschreibbarer Bereich einer Webseite ist oft nur eine Gruppe.
        return Teil(e, Lage(e.CachedBoundingRectangle)) is { } t && t.Rolle != Steuern.Rolle.Text ? t : Schreibbar(e) ? new(Steuern.Rolle.Textfeld, Text(e, name)) : null;
    }
    /// <summary>Die letzten Zeichen vor der Schreibmarke im aktiven Feld. Null, wenn das Programm das nicht verrät oder etwas markiert ist.</summary>
    public static string? VorMarke(int zahl) => Versuche(() =>
    {
        if (Aktiv?.GetCurrentPattern(10014) is not IUIAutomationTextPattern m || m.GetSelection() is not { Length: 1 } l) return null;
        const TextPatternRangeEndpoint ab = TextPatternRangeEndpoint.TextPatternRangeEndpoint_Start, bis = TextPatternRangeEndpoint.TextPatternRangeEndpoint_End;
        var r = l.GetElement(0).Clone();
        if (r.CompareEndpoints(ab, r, bis) != 0) return null;
        r.MoveEndpointByUnit(ab, TextUnit.TextUnit_Character, -zahl);
        return r.GetText(-1);
    });
    /// <summary>Was gerade im aktiven Feld steht.</summary>
    public static string? Feldtext() => Aktiv is { } e && Schreibbar(e) ? Text(e, wert) : null;
    /// <summary>Landet Getipptes in einem Textfeld? Null, wenn das Programm nicht sagt, was aktiv ist.</summary>
    public static bool? NimmtText() => Aktiv is { } e ? Rolle(e, default) is Steuern.Rolle.Feld or Steuern.Rolle.Textfeld or Steuern.Rolle.Suchfeld || Schreibbar(e) : null;

    /// <summary>Aufschrift des Knopfs, den in einem Abfragefenster die Eingabetaste drückt.</summary>
    public static string Standardknopf(IntPtr f)
    {
        if (Win32.Klasse(f) != "#32770" || Win32.SendMessageTimeout(f, 0x400, 0, 0, 2, 400, out var r) == 0 || (r >> 16 & 0xFFFF) != 0x534B) return "";
        return Win32.GetDlgItem(f, (int)(r & 0xFFFF)) is var k and not 0 ? Win32.Titel(k).Replace("&", "") : "";
    }
    /// <summary>Überschrift der Seite in den Einstellungen; das Fenster selbst heißt immer gleich. Lässt sie sich nicht lesen, gilt die Seite als geschützt.</summary>
    public static string Ueberschrift(IntPtr f)
    {
        var (a, alles) = werk.Value;
        var l = Versuche(() => a.ElementFromHandle(f).FindAllBuildCache(TreeScope.TreeScope_Descendants, a.CreatePropertyCondition(art, 50020), alles));
        if (Win32.Rahmen(f) is not { } r || l is null) return "Datenschutz";
        var bis = r.O + 175 * Math.Max(1, f.Schaerfe());
        List<string> aus = [];
        for (var i = 0; i < l.Length; i++) { var e = l.GetElement(i); if (e.CachedBoundingRectangle is var g && g.top < bis && g.bottom > g.top && !Ja(e, verdeckt)) aus.Add(Text(e, name)); }
        return aus.Any(t => t.Length > 2 && t != "Einstellungen") ? string.Join(' ', aus) : "Datenschutz";
    }
    private static double Schaerfe(this IntPtr f) => Win32.GetDpiForMonitor(Win32.MonitorFromPoint(new() { X = Win32.Rahmen(f)?.L ?? 0, Y = Win32.Rahmen(f)?.O ?? 0 }, 2), 0, out var x, out _) == 0 ? x / 96.0 : 1;

    /// <summary>Was an dieser Stelle zuoberst liegt. Meist trifft man das Symbol oder den Text im Knopf, gemeint ist der Knopf.</summary>
    public static Steuern.Teil? Unter(Point p)
    {
        var (a, alles) = werk.Value;
        var hier = Versuche(() => a.ElementFromPointBuildCache(new tagPOINT { x = p.X, y = p.Y }, alles));
        Steuern.Teil? bester = null;
        for (var i = 0; i < 7 && hier is { } q; i++)
        {
            if (Teil(q, Lage(q.CachedBoundingRectangle)) is { } t)
            {
                if (t.Rolle is not (Steuern.Rolle.Text or Steuern.Rolle.Bild)) return new(t.Rolle, t.Name.Length == 0 ? bester?.Name ?? "" : t.Name, geheim: t.Geheim, aus: t.Aus);
                if (bester is null || bester.Name.Length == 0) bester = t;
            }
            hier = Versuche(() => a.ControlViewWalker.GetParentElementBuildCache(q, alles));
        }
        return bester;
    }
    /// <summary>Steht dieser Text irgendwo im Fenster? Verglichen werden nur Buchstaben und Ziffern.</summary>
    public static bool Steht(IntPtr f, string schlicht)
    {
        var (a, alles) = werk.Value;
        var l = Versuche(() => a.ElementFromHandle(f).FindAllBuildCache(TreeScope.TreeScope_Descendants, a.ControlViewCondition, alles));
        for (var i = 0; i < (l?.Length ?? 0); i++) if (l!.GetElement(i) is var e && !Schreibbar(e) && Schlicht(Text(e, name)).Contains(schlicht)) return true;
        return false;
    }
    public static string Schlicht(string t) => new([.. t.Where(char.IsLetterOrDigit)]);
}
