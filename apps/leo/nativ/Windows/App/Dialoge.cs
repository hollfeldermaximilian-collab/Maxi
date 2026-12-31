namespace Leo;

/// <summary>Fenster des Systems, die über der Seite erscheinen.</summary>
internal static class Dialoge
{
    /// <summary>Ein schlichtes Blatt mit Überschrift und Text, scharf auf jedem Bildschirm und mit der Tastatur bedienbar.</summary>
    public static Form Blatt(string titel, string text, out FlowLayoutPanel platz)
    {
        var f = new Form
        {
            Text = "L.E.O.", Icon = Zeichen.App, FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false, ShowInTaskbar = false, TopMost = true, StartPosition = FormStartPosition.CenterScreen,
            AutoScaleMode = AutoScaleMode.Dpi, AutoScaleDimensions = new(96, 96), AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Font = new("Segoe UI", 10f), Padding = new(22, 18, 22, 16), BackColor = SystemColors.Window, ForeColor = SystemColors.WindowText
        };
        platz = new() { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Dock = DockStyle.Fill };
        platz.Controls.Add(new Label { Text = titel, AutoSize = true, Font = new("Segoe UI Semibold", 13f), Margin = new(0, 0, 0, 6), UseMnemonic = false });
        platz.Controls.Add(new Label { Text = text, AutoSize = true, MaximumSize = new(f.LogicalToDeviceUnits(440), 0), Margin = new(0, 0, 0, 6), UseMnemonic = false });
        f.Controls.Add(platz);
        f.Shown += (_, _) => { f.Activate(); Win32.SetForegroundWindow(f.Handle); };
        return f;
    }
    public static Button Knopf(string t, DialogResult r) => new() { Text = t, DialogResult = r, AutoSize = true, MinimumSize = new(110, 34), Margin = new(8, 0, 0, 0), UseVisualStyleBackColor = true };
    public static void Leiste(Form f, FlowLayoutPanel platz, Button ja, Button? nein = null)
    {
        var l = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, AutoSize = true, Anchor = AnchorStyles.Right, Margin = new(0, 10, 0, 0) };
        l.Controls.Add(ja);
        if (nein is not null) l.Controls.Add(nein);
        platz.Controls.Add(l);
        f.AcceptButton = ja;
        if (nein is { DialogResult: DialogResult.Cancel }) f.CancelButton = nein;
    }

    /// <summary>Nur im Selbsttest gesetzt: Dort klickt niemand, also kommt gar kein Fenster, und die Antwort ist Nein.</summary>
    public static Action<string>? ImTest;
    public static void Hinweis(string titel, string text)
    {
        if (ImTest is { } nur) { nur(titel); return; }
        using var f = Blatt(titel, text, out var p);
        Leiste(f, p, Knopf("OK", DialogResult.OK));
        f.ShowDialog();
    }
    public static bool Frage(string titel, string text, string ja, string nein)
    {
        if (ImTest is { } nur) { nur(titel); return false; }
        using var f = Blatt(titel, text, out var p);
        Leiste(f, p, Knopf(ja, DialogResult.OK), Knopf(nein, DialogResult.Cancel));
        return f.ShowDialog() == DialogResult.OK;
    }
    /// <summary>Fragt nach einem Geheimnis. Was getippt wird, bleibt verdeckt und kommt nie in die Seite.</summary>
    public static string? Geheim(string titel, string text, string muster = "sk-ant-…", int laenge = 400)
    {
        using var f = Blatt(titel, text, out var p);
        var e = new TextBox { UseSystemPasswordChar = true, Width = f.LogicalToDeviceUnits(440), PlaceholderText = muster, MaxLength = laenge };
        p.Controls.Add(e);
        Leiste(f, p, Knopf("Sichern", DialogResult.OK), Knopf("Abbrechen", DialogResult.Cancel));
        f.ActiveControl = e;
        var ok = f.ShowDialog() == DialogResult.OK;
        var t = e.Text.Trim();
        e.Clear();
        return ok && t.Length > 0 ? t : null;
    }
    /// <summary>Fragt nach dem Zugang zu einem Postfach. Das Kennwort bleibt verdeckt und kommt nie in die Seite.</summary>
    public static (string Adresse, string Kennwort, string Server)? Zugang(string titel, string text, string adresse, string server)
    {
        using var f = Blatt(titel, text, out var p);
        TextBox feld(string name, string inhalt, string muster, bool verdeckt = false)
        {
            p.Controls.Add(new Label { Text = name, AutoSize = true, Margin = new(0, 8, 0, 2), UseMnemonic = false });
            var e = new TextBox { Text = inhalt, UseSystemPasswordChar = verdeckt, Width = f.LogicalToDeviceUnits(440), PlaceholderText = muster, MaxLength = 400, AccessibleName = name };
            p.Controls.Add(e);
            return e;
        }
        var (a, k, s) = (feld("Mailadresse", adresse, "name@beispiel.de"), feld("Kennwort", "", "", true), feld("Mailserver, meist nicht nötig", server, "imap.beispiel.de"));
        Leiste(f, p, Knopf("Verbinden", DialogResult.OK), Knopf("Abbrechen", DialogResult.Cancel));
        f.ActiveControl = adresse.Length == 0 ? a : k;
        var ok = f.ShowDialog() == DialogResult.OK;
        var e = (a.Text.Trim(), k.Text, s.Text.Trim());
        k.Clear();
        return ok && e.Item1.Length > 0 && e.Text.Length > 0 ? e : null;
    }
    /// <summary>Speichert dort, wo der Nutzer es möchte.</summary>
    /// <param name="fremd">Kommt von außen. Windows und Office sind damit dann vorsichtig.</param>
    public static void Sichere(string name, byte[] daten, bool fremd = false)
    {
        using var t = new SaveFileDialog { FileName = name, OverwritePrompt = true, Filter = "Alle Dateien|*.*", AddExtension = false, RestoreDirectory = true };
        if (t.ShowDialog() != DialogResult.OK) throw LeoFehler.Abgebrochen;
        Dateien.Schreibe(t.FileName, daten);
        if (fremd) Dateien.VonFremden(t.FileName);
    }
    public static string Ordner(string satz)
    {
        using var t = new FolderBrowserDialog { Description = satz, UseDescriptionForTitle = true, ShowNewFolderButton = false, AddToRecent = false };
        return t.ShowDialog() == DialogResult.OK ? t.SelectedPath : throw LeoFehler.Abgebrochen;
    }
    /// <param name="filter">Etwa <c>Musik|*.mp3;*.wav</c>.</param>
    public static string Waehle(string filter, string satz)
    {
        using var t = new OpenFileDialog { Filter = filter, Title = satz, CheckFileExists = true, RestoreDirectory = true, DereferenceLinks = true };
        return t.ShowDialog() == DialogResult.OK ? t.FileName : throw LeoFehler.Abgebrochen;
    }
}
