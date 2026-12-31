namespace Leo;

/// <summary>Programmieren in einem Ordner, den der Nutzer selbst im Fenster von Windows wählt. Die Seite kann keinen Pfad nennen, nur Dateien darin.
/// Geschrieben wird allein, was als Vorschau vorlag; geprüft allein mit dem, was das Projekt selbst dafür vorsieht.</summary>
internal sealed class Projektdienst
{
    private static readonly string ablage = Path.Combine(Orte.Eigene, "projekt.json");
    private readonly Dictionary<string, (Projekt.Vorschlag V, DateTime Zeit)> vorschlaege = [];
    private Projektwerk? werk;
    private Prueflauf? lauf;

    public Projektdienst(Huelle h)
    {
        h.Biete("projekt.waehlen", async _ =>
        {
            var w = new Projektwerk(Dialoge.Ordner("Welches Projekt? Ich arbeite nur in diesem Ordner."), ablage, Prueflauf.Finde("git"));
            Zu();
            werk = w;
            Orte.Merker.Setze("projekt", w.Ordner);
            return await Task.Run(w.Uebersicht);
        });
        h.Biete("projekt.stand", async _ => { var w = Offenes(); return await Task.Run(w.Uebersicht); });
        h.Biete("projekt.zu", _ => { Zu(); Orte.Merker.Setze("projekt", Wert.Nichts); return Wert.Leer; });
        h.Biete("projekt.lies", async a => { var w = Offenes(); var d = a.Pflicht("datei", "welche Datei"); return await Task.Run(() => w.Lies(d, a["von"].Ganz ?? 1, a["bis"].Ganz ?? 0)); });
        h.Biete("projekt.suche", async a => { var w = Offenes(); var t = a.Pflicht("text", "wonach ich suchen soll"); return await Task.Run(() => w.Suche(t)); });
        h.Biete("projekt.vorschlag", async a =>
        {
            var w = Offenes();
            List<Projekt.Aenderung> l = [.. a["aenderungen"].Elemente.Select(e => new Projekt.Aenderung(e["datei"].Text ?? "", e["alt"].Text ?? "", e["neu"].Text ?? ""))];
            var (v, eigene) = await Task.Run(() => (w.SchlageVor(l), w.Offen() ?? []));
            foreach (var k in vorschlaege.Where(x => Alt(x.Value.Zeit)).Select(x => x.Key).ToList()) vorschlaege.Remove(k);
            var id = Guid.NewGuid().ToString();
            vorschlaege[id] = (v, DateTime.UtcNow);
            return Wert.O(("id", id), ("stellen", Wert.Liste(v.Stellen.Select(s => Wert.O(("datei", s.Datei), ("zeile", s.Zeile), ("weg", Texte(s.Weg.Take(400))), ("dazu", Texte(s.Dazu.Take(400))), ("neu", s.Angelegt))))), ("eigene", Texte(v.Texte.Select(t => t.Datei).Where(eigene.Contains))));
        });
        h.Biete("projekt.schreibe", async a =>
        {
            var w = Offenes();
            if (!vorschlaege.Remove(a.Pflicht("id", "die Vorschau"), out var v) || Alt(v.Zeit)) throw LeoFehler.NichtDa("Diese Vorschau gilt nicht mehr. Bitte noch einmal ansehen.");
            await Task.Run(() => w.Schreibe(v.V));
            return Wert.O(("dateien", Texte(v.V.Texte.Select(t => t.Datei))));
        });
        h.Biete("projekt.zurueck", async _ => { var w = Offenes(); var (zurueck, geblieben) = await Task.Run(w.NimmZurueck); return Wert.O(("zurueck", Texte(zurueck)), ("geblieben", Texte(geblieben))); });
        h.Biete("projekt.pruefe", async a =>
        {
            var w = Offenes();
            var b = a.Pflicht("befehl", "welche Prüfung");
            // Nur Befehle aus der eigenen Liste, nie freier Text.
            var p = w.Pruefungen().Find(x => string.Join(' ', x.Befehl) == b) ?? throw LeoFehler.NichtErlaubt("Diese Prüfung sieht das Projekt nicht vor.");
            if (lauf is not null) throw LeoFehler.Fehler("Es läuft schon eine Prüfung.");
            var l = lauf = new();
            var uhr = System.Diagnostics.Stopwatch.StartNew();
            try
            {
                var (code, aus) = await Task.Run(() => l.Laufe(p.Befehl, w.Ordner));
                return Wert.O(("code", code), ("aus", aus.Length > 24_000 ? aus[^24_000..] : aus), ("sekunden", Math.Round(uhr.Elapsed.TotalSeconds)));
            }
            finally { lauf = null; }
        });
        h.Biete("projekt.halt", _ => { var lief = lauf is not null; lauf?.Halt(); return Wert.O(("lief", lief)); });
    }

    private static bool Alt(DateTime z) => (DateTime.UtcNow - z).TotalMinutes > 30;
    private static Wert Texte(IEnumerable<string> l) => Wert.Liste(l.Select(t => (Wert)t));
    private void Zu() { lauf?.Halt(); vorschlaege.Clear(); werk = null; }
    /// <summary>Das offene Projekt, nach einem Neustart das zuletzt gewählte.</summary>
    private Projektwerk Offenes() => werk ??= new(Orte.Merker.Text("projekt") ?? throw LeoFehler.NichtDa("Es ist noch kein Projekt offen."), ablage, Prueflauf.Finde("git"));
}
