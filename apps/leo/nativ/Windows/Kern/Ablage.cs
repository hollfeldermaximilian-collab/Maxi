using System.Text.RegularExpressions;

namespace Leo;

/// <summary>
/// Die Listen von Leo als Dateien auf diesem Gerät, eine je Liste. Jeder Eintrag trägt <c>geaendert</c> (Millisekunden),
/// Gelöschtes bleibt 90 Tage als Marke stehen. Derselbe Aufbau wie auf dem Mac.
/// </summary>
public sealed partial class Ablage : IDisposable
{
    public const double Haltbar = 90 * 86_400_000d;
    private readonly string? ordner;
    private readonly Func<double> jetzt;
    private readonly Lock sperre = new();
    private readonly Lock schreibsperre = new();
    private readonly Dictionary<string, Dictionary<string, Wert>> listen = [];
    private readonly HashSet<string> schmutzig = [];
    private readonly Timer schreiber;
    private bool geplant;
    /// <summary>Meldet jede Änderung mit dem Namen der Liste; <c>fremd</c>: kam nicht aus der Seite.</summary>
    public Action<string, bool> BeiAenderung { get; set; } = static (_, _) => { };

    /// <param name="ordner"><c>null</c> hält alles nur im Speicher (Prüfungen).</param>
    public Ablage(string? ordner, Func<double>? jetzt = null)
    {
        this.ordner = ordner;
        this.jetzt = jetzt ?? (() => Zeit.Ms());
        schreiber = new Timer(_ => Sichere());
        if (ordner is null) return;
        Directory.CreateDirectory(ordner);
        foreach (var f in Directory.EnumerateFiles(ordner, "*.json").ToList())
        {
            var name = Path.GetFileNameWithoutExtension(f);
            if (!Erlaubt(name)) continue;
            Wert? w = null;
            try { w = Wert.Versuche(File.ReadAllBytes(f)); } catch (IOException) { continue; }
            if (w is { IstObjekt: true } o)
            {
                var grenze = this.jetzt() - Haltbar;
                listen[name] = o.Felder.Where(p => p.Value.IstObjekt && !(p.Value["weg"].Ja == true && (p.Value["geaendert"].Zahl ?? 0) < grenze)).ToDictionary(p => p.Key, p => p.Value);
            }
            // Beschädigte Datei nicht überschreiben, sondern beiseitelegen.
            else try { File.Move(f, Path.Combine(ordner, $"{name}.beschaedigt-{(long)this.jetzt()}")); } catch (IOException) { }
        }
    }

    /// <summary>Namen kommen aus der Seite: nur Buchstaben, Ziffern, Strich. Windows reserviert einige Namen für Geräte.</summary>
    public static bool Erlaubt(string name) => Muster().IsMatch(name) && !Geraete().IsMatch(name);
    [GeneratedRegex("^[A-Za-z0-9_-]{1,64}$")] private static partial Regex Muster();
    [GeneratedRegex("^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$", RegexOptions.IgnoreCase)] private static partial Regex Geraete();
    private static bool KennungOk(string id) => id.Length > 0 && System.Text.Encoding.UTF8.GetByteCount(id) <= 200;

    public IReadOnlyList<string> Namen { get { lock (sperre) return [.. listen.Keys.Order(StringComparer.Ordinal)]; } }

    /// <summary>Alle lebenden Einträge einer Liste mit <c>id</c>.</summary>
    public IReadOnlyList<Wert> Lies(string liste)
    {
        lock (sperre) return listen.TryGetValue(liste, out var l) ? [.. l.Where(p => p.Value["weg"].Ja != true).OrderBy(p => p.Key, StringComparer.Ordinal).Select(p => p.Value.Mit("id", p.Key))] : [];
    }

    public void Setze(string liste, string id, Wert daten)
    {
        if (!Erlaubt(liste) || !KennungOk(id)) throw LeoFehler.Fehler("Dieser Eintrag hat keinen gültigen Namen.");
        lock (sperre)
        {
            if (!listen.TryGetValue(liste, out var l)) listen[liste] = l = [];
            // Auch bei nachgehender Uhr ist die neue Fassung jünger als die alte.
            var alt = l.TryGetValue(id, out var a) ? a["geaendert"].Zahl ?? 0 : 0;
            l[id] = daten.Mit("id", default).Mit("weg", default).Mit("geaendert", Math.Max(jetzt(), alt + 1));
            Merke(liste);
        }
        BeiAenderung(liste, false);
    }

    public void Loesche(string liste, string id)
    {
        lock (sperre)
        {
            if (!listen.TryGetValue(liste, out var l) || !l.TryGetValue(id, out var alt) || alt["weg"].Ja == true) return;
            l[id] = Wert.O(("weg", true), ("geaendert", Math.Max(jetzt(), (alt["geaendert"].Zahl ?? 0) + 1)));
            Merke(liste);
        }
        BeiAenderung(liste, false);
    }

    /// <summary>
    /// Liest eine Sicherung der Seite (<c>{ion:{liste:[…]}, …}</c>). Vorhandenes bleibt, wenn es dieselbe Kennung trägt und jünger ist.
    /// </summary>
    public (int Eintraege, int Listen) Uebernimm(Wert sicherung)
    {
        var quelle = sicherung["leo"].IstObjekt ? sicherung["leo"] : sicherung["ion"];
        if (!quelle.IstObjekt) throw LeoFehler.Fehler("Das ist keine Sicherung von L.E.O.");
        var n = 0;
        HashSet<string> betroffen = [];
        lock (sperre)
            foreach (var (l, w) in quelle.Felder)
            {
                if (!Erlaubt(l)) continue;
                foreach (var v in w.Elemente)
                {
                    if (!v.IstObjekt || v["id"].Wort is not { } id || !KennungOk(id)) continue;
                    var t = Math.Min(Math.Max(v["geaendert"].Zahl ?? v["zeit"].Zahl ?? jetzt(), 1), jetzt());
                    if (!listen.TryGetValue(l, out var ziel)) listen[l] = ziel = [];
                    if (v["weg"].Ja == true) continue;
                    if (ziel.TryGetValue(id, out var a))
                    {
                        // Wer eine Sicherung einspielt, will das Gelöschte wiederhaben. Es zählt dann als neu, sonst nähme es das andere Gerät gleich wieder weg.
                        if (a["weg"].Ja == true) t = Math.Max(jetzt(), (a["geaendert"].Zahl ?? 0) + 1);
                        else if (a["geaendert"].Zahl >= t) continue;
                    }
                    ziel[id] = v.Mit("id", default).Mit("geaendert", t);
                    betroffen.Add(l);
                    Merke(l);
                    n++;
                }
            }
        foreach (var l in betroffen) BeiAenderung(l, true);
        return (n, betroffen.Count);
    }

    /// <summary>Was nur für dieses Gerät gilt und darum nicht mitgeht: Kopplung und Protokoll, was gerade läuft, und was von selbst losgeht. Sonst täten es zwei Geräte doppelt.</summary>
    public static readonly IReadOnlySet<string> NurHier = new HashSet<string> { "kopplung", "fernauftraege", "ueberholt", "protokoll", "mitteilungen", "auftraege", "laeufe", "vorgaenge", "warteauf", "arbeitsstand", "routinen", "beobachtungen", "boersenalarme", "spaeher", "rat", "teststaende", "frueher", "postwachen", "arbeit" };
    /// <summary>In den Einstellungen: Freigaben erteilt man jedem Gerät selbst, und Standort und Aussehen gehören zum Gerät.</summary>
    public static readonly IReadOnlyList<string> JeGeraet = ["freigaben", "stufe", "hier", "felderweg", "auftakt"];
    private static bool IstLeer(Wert w) => w == default || w.Text == "" || (w.IstObjekt && !w.Felder.Any()) || w == new List<Wert>();

    /// <summary>
    /// Die Einstellungen sind EIN Eintrag mit vielen Feldern. Beim ersten Mal gilt, was im Ordner schon steht, und das eigene füllt nur die Lücken: Ein frisch eingerichtetes Gerät soll nichts überschreiben.
    /// </summary>
    private static Wert Einst(Wert fremd, Wert eigen, bool erstesMal, double nun)
    {
        var e = JeGeraet.Aggregate(fremd, (w, k) => w.Mit(k, eigen[k]));
        if (!erstesMal) return e;
        foreach (var (k, v) in eigen.Felder) if (IstLeer(e[k])) e = e.Mit(k, v);
        return e.Mit("stand", nun).Mit("geaendert", nun);
    }

    /// <summary>Alles, was mitgeht, samt den Marken für Gelöschtes.</summary>
    public Wert Gesamt()
    {
        lock (sperre) return new Dictionary<string, Wert>(listen.Where(l => !NurHier.Contains(l.Key)).Select(l => KeyValuePair.Create(l.Key, (Wert)new Dictionary<string, Wert>(l.Value))));
    }

    /// <summary>
    /// Nimmt auf, was auf dem anderen Gerät neuer ist. Haben beide seit <paramref name="seit"/> denselben Eintrag geändert, gilt die jüngere Fassung,
    /// und die eigene ältere kommt in die Liste <c>ueberholt</c>, damit nichts verloren geht.
    /// </summary>
    public (int Neu, int Doppelt) Mische(Wert fremd, double seit = 0)
    {
        var (n, doppelt) = (0, 0);
        HashSet<string> betroffen = [];
        lock (sperre)
        {
            var nun = jetzt();
            foreach (var (l, w) in fremd.Felder.Where(f => Erlaubt(f.Key) && !NurHier.Contains(f.Key)))
                foreach (var (id, v) in w.Felder)
                {
                    if (!v.IstObjekt || !KennungOk(id)) continue;
                    // Eine vorgehende Uhr darf nicht auf Dauer gewinnen.
                    var t = Math.Min(Math.Max(v["geaendert"].Zahl ?? 1, 1), nun);
                    if (!listen.TryGetValue(l, out var ziel)) listen[l] = ziel = [];
                    var da = ziel.TryGetValue(id, out var alt);
                    var a = da ? alt["geaendert"].Zahl ?? 0 : 0;
                    var (e, marke, erstesMal) = (v.Mit("id", default).Mit("geaendert", t), v["weg"].Ja == true, l == "einst" && seit == 0 && da);
                    if (t <= a && !erstesMal) continue;
                    if (l == "einst" && da && !marke && alt["weg"].Ja != true) e = Einst(e, alt, erstesMal, nun);
                    if (marke && (!da || t < nun - Haltbar)) continue;
                    if (da && alt.Mit("geaendert", t) == e) continue;
                    if (da && alt["weg"].Ja != true && a > seit && (seit > 0 || erstesMal))
                    {
                        if (!listen.TryGetValue("ueberholt", out var u)) listen["ueberholt"] = u = [];
                        var k = $"{l}~{id}";
                        u[KennungOk(k) ? k : k[..60]] = Wert.O(("liste", l), ("von", id), ("alt", alt), ("zeit", nun), ("geaendert", nun));
                        betroffen.Add("ueberholt");
                        doppelt++;
                    }
                    ziel[id] = e;
                    betroffen.Add(l);
                    n++;
                }
            if (listen.TryGetValue("ueberholt", out var alle) && alle.Count > 60)
                foreach (var k in alle.OrderByDescending(p => p.Value["zeit"].Zahl ?? 0).Skip(60).Select(p => p.Key).ToList()) alle.Remove(k);
            foreach (var l in betroffen) Merke(l);
        }
        foreach (var l in betroffen) BeiAenderung(l, true);
        return (n, doppelt);
    }

    private void Merke(string liste)
    {
        if (ordner is null) return;
        schmutzig.Add(liste);
        if (geplant) return;
        geplant = true;
        schreiber.Change(150, Timeout.Infinite);
    }

    /// <summary>Schreibt alles Offene. Beim Beenden der App sofort aufrufen.</summary>
    public void Sichere()
    {
        if (ordner is null) return;
        lock (schreibsperre)
        {
            List<(string, byte[])> stand;
            lock (sperre)
            {
                geplant = false;
                stand = [.. schmutzig.Select(l => (l, ((Wert)new Dictionary<string, Wert>(listen.GetValueOrDefault(l) ?? [])).Daten(true)))];
                schmutzig.Clear();
            }
            foreach (var (l, d) in stand)
                try { Dateien.Schreibe(Path.Combine(ordner, l + ".json"), d); }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Protokoll.Fehler("Ablage", e); lock (sperre) { schmutzig.Add(l); if (!geplant) { geplant = true; schreiber.Change(3000, Timeout.Infinite); } } }
        }
    }
    public void Dispose() { Sichere(); schreiber.Dispose(); }
}
