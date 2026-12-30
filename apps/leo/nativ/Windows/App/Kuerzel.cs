using System.Globalization;

namespace Leo;

/// <summary>Tastenkürzel, die überall gelten. Windows meldet nur genau diese Tasten; mitlesen kann Leo damit nichts.</summary>
internal sealed class Kuerzel(Control ziel)
{
    public const string Sprich = "sprich", Stumm = "stumm";
    private static readonly string[] alle = [Sprich, Stumm];
    // Alt+Leertaste gehört Windows: Es öffnet das Menü jedes Fensters. Darum mit Strg dazu.
    public static readonly IReadOnlyDictionary<string, Keys> Vorgabe = new Dictionary<string, Keys> { [Sprich] = Keys.Control | Keys.Alt | Keys.Space, [Stumm] = Keys.Control | Keys.Alt | Keys.Shift | Keys.Space };

    private readonly Dictionary<string, Keys> tasten = alle.ToDictionary(w => w, w => int.TryParse(Orte.Merker.Text("kuerzel." + w), CultureInfo.InvariantCulture, out var n) ? (Keys)n : Vorgabe[w]);
    private readonly Dictionary<string, Action> tun = [];
    /// <summary>Kürzel, die ein anderes Programm schon benutzt.</summary>
    private readonly HashSet<string> belegt = [];

    public string Text(string w) => belegt.Contains(w) ? Lesbar(tasten[w]) + " (belegt)" : Lesbar(tasten[w]);
    public string? Gilt(string w) => belegt.Contains(w) ? null : Lesbar(tasten[w]);

    public static string Lesbar(Keys k)
    {
        List<string> t = [];
        if (k.HasFlag(Keys.Control)) t.Add("Strg");
        if (k.HasFlag(Keys.Alt)) t.Add("Alt");
        if (k.HasFlag(Keys.Shift)) t.Add("Umschalt");
        var n = k & Keys.KeyCode;
        t.Add(n switch { Keys.Space => "Leertaste", Keys.Return => "Eingabe", Keys.Back => "Rücktaste", Keys.Delete => "Entf", Keys.Insert => "Einfg", Keys.Home => "Pos1", Keys.End => "Ende", Keys.PageUp => "Bild auf", Keys.PageDown => "Bild ab", Keys.Left => "←", Keys.Right => "→", Keys.Up => "↑", Keys.Down => "↓", >= Keys.D0 and <= Keys.D9 => ((char)('0' + (n - Keys.D0))).ToString(), _ => n.ToString() });
        return string.Join("+", t);
    }
    /// <summary>Ein Kürzel braucht Strg oder Alt, sonst fehlte die Taste beim Schreiben. Strg oder Alt allein nähme anderen Programmen ihre Befehle, außer bei F-Tasten.</summary>
    public static bool Taugt(Keys k)
    {
        var n = k & Keys.KeyCode;
        var zahl = (k.HasFlag(Keys.Control) ? 1 : 0) + (k.HasFlag(Keys.Alt) ? 1 : 0) + (k.HasFlag(Keys.Shift) ? 1 : 0);
        return n is not (Keys.None or Keys.ControlKey or Keys.ShiftKey or Keys.Menu or Keys.LWin or Keys.RWin or Keys.Escape or Keys.Delete or Keys.Tab or Keys.F4) && (k.HasFlag(Keys.Control) || k.HasFlag(Keys.Alt)) && (zahl > 1 || n is >= Keys.F1 and <= Keys.F24);
    }

    public void Stelle(string w, Action f) { tun[w] = f; Melde(w); }
    public void Gedrueckt(int nr) { if (nr >= 0 && nr < alle.Length && tun.TryGetValue(alle[nr], out var f)) f(); }
    /// <summary>Falsch, wenn die Tasten schon vergeben sind. Dann bleibt das alte Kürzel.</summary>
    public bool Aendere(string w, Keys k)
    {
        if (tasten.Any(t => t.Key != w && t.Value == k)) return false;
        var alt = tasten[w];
        tasten[w] = k;
        if (Melde(w)) { Orte.Merker.Setze("kuerzel." + w, ((int)k).ToString(CultureInfo.InvariantCulture)); return true; }
        tasten[w] = alt;
        Melde(w);
        return false;
    }
    private bool Melde(string w)
    {
        int nr = Array.IndexOf(alle, w);
        var k = tasten[w];
        Win32.UnregisterHotKey(ziel.Handle, nr);
        var ok = Win32.RegisterHotKey(ziel.Handle, nr, 0x4000u | (k.HasFlag(Keys.Alt) ? 1u : 0) | (k.HasFlag(Keys.Control) ? 2u : 0) | (k.HasFlag(Keys.Shift) ? 4u : 0), (uint)(k & Keys.KeyCode));
        if (ok) belegt.Remove(w); else belegt.Add(w);
        return ok;
    }

    /// <summary>Kleines Fenster zum Ändern: Feld anklicken, Tasten drücken.</summary>
    public void Zeige()
    {
        using var f = Dialoge.Blatt("Tastenkürzel", "Feld anklicken und die neuen Tasten drücken. Sie gelten in jedem Programm.", out var platz);
        var tafel = new TableLayoutPanel { ColumnCount = 2, AutoSize = true, Margin = new(0, 8, 0, 8) };
        var felder = new Dictionary<string, TextBox>();
        foreach (var (w, name) in new[] { (Sprich, "Mit L.E.O. sprechen"), (Stumm, "Stumm schalten") })
        {
            var e = new TextBox { ReadOnly = true, Width = f.LogicalToDeviceUnits(230), Text = Text(w), ShortcutsEnabled = false, BackColor = SystemColors.Window, Cursor = Cursors.Hand };
            e.Enter += (_, _) => e.Text = "Tasten drücken";
            e.Leave += (_, _) => e.Text = Text(w);
            e.KeyDown += (_, a) =>
            {
                a.SuppressKeyPress = a.Handled = true;
                if (a.KeyCode is Keys.ControlKey or Keys.ShiftKey or Keys.Menu or Keys.LWin or Keys.RWin) return;
                if (!Taugt(a.KeyData)) { e.Text = "Bitte mit Strg und Alt oder Umschalt"; return; }
                e.Text = Aendere(w, a.KeyData) ? Text(w) : Lesbar(a.KeyData) + " ist belegt";
            };
            tafel.Controls.Add(new Label { Text = name, AutoSize = true, Anchor = AnchorStyles.Left, Margin = new(0, 6, 14, 6) });
            tafel.Controls.Add(e);
            felder[w] = e;
        }
        platz.Controls.Add(tafel);
        var zurueck = Dialoge.Knopf("Vorgabe", DialogResult.None);
        zurueck.Click += (_, _) => { foreach (var w in alle) { Aendere(w, Vorgabe[w]); felder[w].Text = Text(w); } };
        Dialoge.Leiste(f, platz, Dialoge.Knopf("Fertig", DialogResult.OK), zurueck);
        f.ShowDialog();
    }
}
